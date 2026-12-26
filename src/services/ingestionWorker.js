const { query, getClient } = require('../config/postgres');
const { getSession } = require('../config/neo4j');
const embeddingService = require('./embeddingService');
const legalNormalizer = require('./legalNormalizer');

const ALLOWED_REL_TYPES = new Set(['DEROGA', 'MODIFICA', 'REGLAMENTA', 'CITA']);

class IngestionWorker {
  /**
   * Ejecuta la ingesta dual en PostgreSQL (FTS + trigramas + pgvector opcional) y Neo4j (grafo)
   * @param {Object} documentData
   * @returns {Promise<Object>}
   */
  async ingestDocument(documentData) {
    const {
      identificador: customIdentificador = null,
      tipo,
      numero,
      anio,
      titulo,
      fuente,
      fuero = 'GENERAL',
      urlFuente = null,
      vigenciaDetalle = null,
      contentHash = null,
      fechaPromulgacion = null,
      estado = 'VIGENTE',
      rawText,
      metadata = {}
    } = documentData;

    const normalizedTipo = String(tipo || 'NORMATIVA').toUpperCase().trim().slice(0, 50);
    const cleanNumero = String(numero || 'SN').trim().slice(0, 50);
    const parsedAnio = parseInt(anio, 10) || new Date().getFullYear();
    const normalizedFuero = String(fuero || 'GENERAL').toUpperCase().trim().slice(0, 120);
    const normalizedFuente = String(fuente || 'OFICIAL').trim().slice(0, 50);
    const identificador = String(customIdentificador || `${normalizedTipo}_${cleanNumero}_${parsedAnio}`).slice(0, 100);

    // 0. Salto rápido si el hash de contenido no cambió
    if (contentHash) {
      const existing = await query('SELECT id, content_hash FROM normativas WHERE identificador = $1;', [identificador]);
      if (existing.rows.length > 0 && existing.rows[0].content_hash === contentHash) {
        return {
          success: true,
          skipped: true,
          identificador,
          normativaId: existing.rows[0].id
        };
      }
    }

    // 1. Procesamiento sintáctico y segmentación
    const chunks = legalNormalizer.extractArticles(rawText);
    const relations = legalNormalizer.extractLegalRelations(rawText, identificador);

    // 2. Generación opcional de embeddings (retorna null si no hay proveedor denso activo)
    const vectorizedChunks = [];
    for (const chunk of chunks) {
      const embedding = await embeddingService.generateEmbedding(chunk.text);
      vectorizedChunks.push({ ...chunk, embedding });
    }

    // 3. Transacción en PostgreSQL
    const pgClient = await getClient();
    let normativaId;

    try {
      await pgClient.query('BEGIN');

      const normativaUpsertSql = `
        INSERT INTO normativas (
          tipo, numero, anio, identificador, titulo, fuente, fuero, url_fuente,
          vigencia_detalle, content_hash, fecha_promulgacion, estado, texto_completo, metadata, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW())
        ON CONFLICT (identificador) DO UPDATE SET
          tipo = EXCLUDED.tipo,
          numero = EXCLUDED.numero,
          anio = EXCLUDED.anio,
          titulo = EXCLUDED.titulo,
          fuente = EXCLUDED.fuente,
          fuero = EXCLUDED.fuero,
          url_fuente = EXCLUDED.url_fuente,
          vigencia_detalle = EXCLUDED.vigencia_detalle,
          content_hash = EXCLUDED.content_hash,
          fecha_promulgacion = COALESCE(EXCLUDED.fecha_promulgacion, normativas.fecha_promulgacion),
          estado = EXCLUDED.estado,
          texto_completo = EXCLUDED.texto_completo,
          metadata = EXCLUDED.metadata,
          updated_at = NOW()
        RETURNING id;
      `;

      const normativaRes = await pgClient.query(normativaUpsertSql, [
        normalizedTipo,
        cleanNumero,
        parsedAnio,
        identificador,
        titulo,
        normalizedFuente,
        normalizedFuero,
        urlFuente,
        vigenciaDetalle,
        contentHash,
        fechaPromulgacion,
        estado,
        rawText,
        JSON.stringify(metadata)
      ]);

      normativaId = normativaRes.rows[0].id;

      await pgClient.query('DELETE FROM chunks WHERE normativa_id = $1;', [normativaId]);

      for (const item of vectorizedChunks) {
        const vectorString = Array.isArray(item.embedding) ? `[${item.embedding.join(',')}]` : null;
        const articuloNum = String(item.articleNumber || '').slice(0, 50);
        const tsvInput = `${titulo || ''} ${articuloNum} ${item.text || ''}`;
        const chunkInsertSql = `
          INSERT INTO chunks (
            normativa_id, articulo_numero, chunk_index, texto, embedding, search_tsv, metadata
          ) VALUES (
            $1, $2, $3, $4, $5::vector,
            to_tsvector('spanish', $7::text),
            $6
          );
        `;
        await pgClient.query(chunkInsertSql, [
          normativaId,
          articuloNum,
          item.index,
          item.text,
          vectorString,
          JSON.stringify({ ...metadata, source: normalizedFuente, fuero: normalizedFuero }),
          tsvInput
        ]);
      }

      await pgClient.query('COMMIT');
    } catch (pgError) {
      await pgClient.query('ROLLBACK');
      throw new Error(`Error en persistencia PostgreSQL: ${pgError.message}`);
    } finally {
      pgClient.release();
    }

    // 4. Sincronización en Neo4j (aislada para no corromper Postgres si Neo4j tiene un reinicio transitorio)
    const neoSession = getSession();
    try {
      await neoSession.run(
        `
        MERGE (n:Normativa { identificador: $identificador })
        SET n.tipo = $tipo,
            n.numero = $numero,
            n.anio = $anio,
            n.titulo = $titulo,
            n.fuente = $fuente,
            n.fuero = $fuero,
            n.url_fuente = $urlFuente,
            n.vigencia_detalle = $vigenciaDetalle,
            n.estado = $estado,
            n.chunks_count = $chunksCount,
            n.updated_at = datetime()
        WITH n
        MERGE (f:Fuero { nombre: $fuero })
        MERGE (n)-[:PERTENECE_A]->(f)
        `,
        {
          identificador,
          tipo: normalizedTipo,
          numero: cleanNumero,
          anio: parsedAnio,
          titulo,
          fuente: normalizedFuente,
          fuero: normalizedFuero,
          urlFuente: urlFuente || '',
          vigenciaDetalle: vigenciaDetalle || '',
          estado,
          chunksCount: chunks.length
        }
      );

      for (const rel of relations) {
        if (!ALLOWED_REL_TYPES.has(rel.type)) continue;
        const cypherRel = `
          MATCH (origen:Normativa { identificador: $origenId })
          MERGE (destino:Normativa { identificador: $targetId })
          ON CREATE SET destino.tipo = $targetTipo,
                        destino.numero = $targetNumero,
                        destino.titulo = $targetTipo + ' N° ' + $targetNumero,
                        destino.estado = CASE WHEN $relType = 'DEROGA' THEN 'DEROGADA' ELSE 'DESCONOCIDO' END
          MERGE (origen)-[r:${rel.type}]->(destino)
          SET r.created_at = datetime()
          FOREACH (_ IN CASE WHEN $relType = 'DEROGA' THEN [1] ELSE [] END |
            SET destino.estado = 'DEROGADA'
          )
        `;

        await neoSession.run(cypherRel, {
          origenId: identificador,
          targetId: rel.targetIdentifier,
          targetTipo: rel.targetTipo,
          targetNumero: rel.targetNumero,
          relType: rel.type
        });
      }
    } catch (neoError) {
      console.warn(`[IngestionWorker] Aviso sincronizando Neo4j para ${identificador}: ${neoError.message}`);
    } finally {
      await neoSession.close();
    }

    return {
      success: true,
      skipped: false,
      identificador,
      normativaId,
      totalChunks: chunks.length,
      relacionesDetectadas: relations.length
    };
  }
}

module.exports = new IngestionWorker();
