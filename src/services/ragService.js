const { query } = require('../config/postgres');
const { getSession } = require('../config/neo4j');
const embeddingService = require('./embeddingService');
const freeLlmService = require('./freeLlmService');

class RagService {
  /**
   * Fusión de rankings por Reciprocal Rank Fusion (RRF) — patrón estándar NVIDIA Hybrid RAG
   * @param {Array<Array<Object>>} rankedLists Listas ordenadas de candidatos con `chunk_id`
   * @param {number} [k=60] Constante de suavizado RRF
   * @returns {Array<Object>} Candidatos fusionados ordenados por `rrf_score` descendente
   */
  computeRrfScores(rankedLists, k = 60) {
    const scoreMap = new Map();

    for (const list of rankedLists) {
      if (!Array.isArray(list)) continue;
      list.forEach((item, rankIdx) => {
        const id = item.chunk_id || item.chunkId;
        if (!id) return;
        const rrfDelta = 1 / (k + rankIdx + 1);
        const existing = scoreMap.get(id);
        if (existing) {
          existing.rrf_score += rrfDelta;
          existing.best_raw = Math.max(existing.best_raw, Number(item.raw_score) || 0);
        } else {
          scoreMap.set(id, {
            ...item,
            rrf_score: rrfDelta,
            best_raw: Number(item.raw_score) || 0
          });
        }
      });
    }

    return Array.from(scoreMap.values()).sort((a, b) => b.rrf_score - a.rrf_score);
  }

  /**
   * Etapa 1 (NVIDIA RAG): Query Rewrite / expansión jurídica vía FreeLLMAPI (auto:fast, timeout 4s)
   */
  async rewriteQuery(queryText) {
    try {
      const res = await freeLlmService.chatCompletion({
        model: 'auto:fast',
        temperature: 0.1,
        maxTokens: 120,
        timeoutMs: 4000,
        messages: [
          {
            role: 'system',
            content: 'Eres un experto en derecho paraguayo. Reescribe la consulta del usuario en una cadena breve de términos jurídicos clave, sinónimos legales y números de ley/artículo relevantes en español (máximo 18 palabras, sin explicaciones, sin comillas).'
          },
          { role: 'user', content: queryText }
        ]
      });
      const rewritten = String(res.content || '').replace(/[\r\n"']+/g, ' ').trim();
      return rewritten.length >= 3 && rewritten.length <= 220 ? rewritten : queryText;
    } catch {
      return queryText;
    }
  }

  /**
   * Etapa 2 (NVIDIA RAG): Recuperación híbrida (FTS español + Trigramas/Exacto + Vector opcional) + RRF
   */
  async hybridRetrieve({ originalQuery, rewrittenQuery, fuero = '', poolSize = 15 }) {
    const cleanFuero = String(fuero || '').trim().toUpperCase();
    const fueroFilterSql = cleanFuero ? `AND UPPER(COALESCE(n.fuero, 'GENERAL')) = $3` : '';
    const expandedSearch = `${originalQuery} ${rewrittenQuery}`.trim();

    // 2A. Sparse Full-Text Search (BM25-like ts_rank_cd en español)
    let ftsRows = [];
    try {
      const ftsSql = `
        SELECT
          c.id AS chunk_id,
          c.articulo_numero,
          c.texto,
          ts_rank_cd(c.search_tsv, websearch_to_tsquery('spanish', $1)) AS raw_score,
          n.id AS normativa_id,
          n.identificador,
          n.tipo,
          n.numero,
          n.anio,
          n.titulo,
          n.fuente,
          COALESCE(n.fuero, 'GENERAL') AS fuero,
          n.url_fuente,
          n.vigencia_detalle,
          n.estado AS estado_registro
        FROM chunks c
        JOIN normativas n ON c.normativa_id = n.id
        WHERE c.search_tsv @@ websearch_to_tsquery('spanish', $1)
        ${fueroFilterSql}
        ORDER BY raw_score DESC
        LIMIT $2;
      `;
      const ftsParams = cleanFuero ? [expandedSearch, poolSize, cleanFuero] : [expandedSearch, poolSize];
      const ftsRes = await query(ftsSql, ftsParams);
      ftsRows = ftsRes.rows;

      // Si el AND estricto de websearch no trajo nada, probar con plain OR
      if (ftsRows.length === 0) {
        const terms = expandedSearch
          .replace(/[^\p{L}\p{N}\s]/gu, ' ')
          .split(/\s+/)
          .filter(t => t.length >= 3)
          .slice(0, 10)
          .join(' | ');
        if (terms) {
          const orSql = `
            SELECT
              c.id AS chunk_id,
              c.articulo_numero,
              c.texto,
              ts_rank_cd(c.search_tsv, to_tsquery('spanish', $1)) AS raw_score,
              n.id AS normativa_id,
              n.identificador,
              n.tipo,
              n.numero,
              n.anio,
              n.titulo,
              n.fuente,
              COALESCE(n.fuero, 'GENERAL') AS fuero,
              n.url_fuente,
              n.vigencia_detalle,
              n.estado AS estado_registro
            FROM chunks c
            JOIN normativas n ON c.normativa_id = n.id
            WHERE c.search_tsv @@ to_tsquery('spanish', $1)
            ${fueroFilterSql}
            ORDER BY raw_score DESC
            LIMIT $2;
          `;
          const orParams = cleanFuero ? [terms, poolSize, cleanFuero] : [terms, poolSize];
          const orRes = await query(orSql, orParams);
          ftsRows = orRes.rows;
        }
      }
    } catch (ftsErr) {
      console.warn('[RagService] Aviso en FTS:', ftsErr.message);
    }

    // 2B. Búsqueda por trigramas + coincidencias exactas de número de ley/artículo
    let trgmRows = [];
    try {
      const trgmSql = `
        SELECT
          c.id AS chunk_id,
          c.articulo_numero,
          c.texto,
          GREATEST(similarity(c.texto, $1), similarity(n.titulo, $1)) AS raw_score,
          n.id AS normativa_id,
          n.identificador,
          n.tipo,
          n.numero,
          n.anio,
          n.titulo,
          n.fuente,
          COALESCE(n.fuero, 'GENERAL') AS fuero,
          n.url_fuente,
          n.vigencia_detalle,
          n.estado AS estado_registro
        FROM chunks c
        JOIN normativas n ON c.normativa_id = n.id
        WHERE (c.texto % $1 OR n.titulo % $1 OR n.titulo ILIKE '%' || $1 || '%' OR c.texto ILIKE '%' || $1 || '%')
        ${fueroFilterSql}
        ORDER BY raw_score DESC
        LIMIT $2;
      `;
      const trgmParams = cleanFuero ? [originalQuery, poolSize, cleanFuero] : [originalQuery, poolSize];
      const trgmRes = await query(trgmSql, trgmParams);
      trgmRows = trgmRes.rows;
    } catch (trgmErr) {
      console.warn('[RagService] Aviso en trigramas:', trgmErr.message);
    }

    // 2C. Dense Vector Search (opcional si embeddingService y c.embedding están disponibles)
    let vectorRows = [];
    let usedDense = false;
    try {
      const queryVector = await embeddingService.generateEmbedding(originalQuery);
      if (Array.isArray(queryVector) && queryVector.length > 0) {
        const vectorString = `[${queryVector.join(',')}]`;
        const vectorSql = `
          SELECT
            c.id AS chunk_id,
            c.articulo_numero,
            c.texto,
            ROUND((1 - (c.embedding <=> $1::vector))::numeric, 4) AS raw_score,
            n.id AS normativa_id,
            n.identificador,
            n.tipo,
            n.numero,
            n.anio,
            n.titulo,
            n.fuente,
            COALESCE(n.fuero, 'GENERAL') AS fuero,
            n.url_fuente,
            n.vigencia_detalle,
            n.estado AS estado_registro
          FROM chunks c
          JOIN normativas n ON c.normativa_id = n.id
          WHERE c.embedding IS NOT NULL
          ${fueroFilterSql}
          ORDER BY c.embedding <=> $1::vector ASC
          LIMIT $2;
        `;
        const vParams = cleanFuero ? [vectorString, poolSize, cleanFuero] : [vectorString, poolSize];
        const vRes = await query(vectorSql, vParams);
        vectorRows = vRes.rows;
        usedDense = vectorRows.length > 0;
      }
    } catch {}

    const fused = this.computeRrfScores([ftsRows, trgmRows, vectorRows], 60).slice(0, poolSize);

    return {
      candidates: fused,
      channelsUsed: {
        fts: ftsRows.length,
        trigram: trgmRows.length,
        vector: vectorRows.length,
        denseActive: usedDense
      }
    };
  }

  /**
   * Etapa 3: Enriquecimiento de vigencia y relaciones normativas en Neo4j
   */
  async enrichWithGraph(identifiers) {
    const graphMap = new Map();
    if (!identifiers || identifiers.length === 0) return graphMap;

    const neoSession = getSession();
    try {
      const cypherQuery = `
        MATCH (n:Normativa)
        WHERE n.identificador IN $identifiers
        OPTIONAL MATCH (derogante:Normativa)-[:DEROGA]->(n)
        OPTIONAL MATCH (n)-[:DEROGA]->(derogada:Normativa)
        OPTIONAL MATCH (modificante:Normativa)-[:MODIFICA]->(n)
        OPTIONAL MATCH (n)-[:MODIFICA]->(modificada:Normativa)
        OPTIONAL MATCH (n)-[:REGLAMENTA]->(reglamentada:Normativa)
        OPTIONAL MATCH (n)-[:CITA]->(citada:Normativa)
        RETURN
          n.identificador AS id,
          n.estado AS estadoGrafo,
          collect(DISTINCT derogante.identificador) AS derogadaPor,
          collect(DISTINCT derogada.identificador) AS derogaA,
          collect(DISTINCT modificante.identificador) AS modificadaPor,
          collect(DISTINCT modificada.identificador) AS modificaA,
          collect(DISTINCT reglamentada.identificador) AS reglamentaA,
          collect(DISTINCT citada.identificador)[0..8] AS citaA
      `;

      const neoResult = await neoSession.run(cypherQuery, { identifiers });
      for (const record of neoResult.records) {
        graphMap.set(record.get('id'), {
          estadoGrafo: record.get('estadoGrafo'),
          derogadaPor: (record.get('derogadaPor') || []).filter(Boolean),
          derogaA: (record.get('derogaA') || []).filter(Boolean),
          modificadaPor: (record.get('modificadaPor') || []).filter(Boolean),
          modificaA: (record.get('modificaA') || []).filter(Boolean),
          reglamentaA: (record.get('reglamentaA') || []).filter(Boolean),
          citaA: (record.get('citaA') || []).filter(Boolean)
        });
      }
    } catch (neoErr) {
      console.warn('[RagService] Aviso enriqueciendo con Neo4j:', neoErr.message);
    } finally {
      await neoSession.close();
    }

    return graphMap;
  }

  /**
   * Etapa 4 (NVIDIA RAG): Reranking contextual vía FreeLLMAPI (auto:fast, timeout 5s)
   */
  async rerankCandidates(queryText, candidates, limit) {
    if (candidates.length <= 1) return { ranked: candidates.slice(0, limit), reranked: false };

    const compactList = candidates.map((c, idx) =>
      `[${idx}] ${c.titulo} | ${c.articulo_numero}: ${String(c.texto || '').replace(/\s+/g, ' ').slice(0, 260)}`
    ).join('\n');

    try {
      const res = await freeLlmService.chatCompletion({
        model: 'auto:fast',
        temperature: 0,
        maxTokens: 120,
        timeoutMs: 5000,
        messages: [
          {
            role: 'system',
            content: `Eres un reranker jurídico. Dada una consulta y una lista de fragmentos numerados, devuelve EXCLUSIVAMENTE un array JSON de índices ordenados de mayor a menor relevancia jurídica (máximo ${limit} elementos). Ejemplo: [2,0,4,1]. Sin texto adicional.`
          },
          {
            role: 'user',
            content: `Consulta: ${queryText}\n\nFragmentos:\n${compactList}`
          }
        ]
      });

      const match = String(res.content || '').match(/\[[\d,\s]+\]/);
      if (!match) return { ranked: candidates.slice(0, limit), reranked: false };

      const indices = JSON.parse(match[0]);
      if (!Array.isArray(indices) || indices.length === 0) {
        return { ranked: candidates.slice(0, limit), reranked: false };
      }

      const ordered = [];
      const used = new Set();
      for (const idx of indices) {
        if (Number.isInteger(idx) && idx >= 0 && idx < candidates.length && !used.has(idx)) {
          used.add(idx);
          ordered.push(candidates[idx]);
          if (ordered.length >= limit) break;
        }
      }
      for (let i = 0; i < candidates.length && ordered.length < limit; i++) {
        if (!used.has(i)) ordered.push(candidates[i]);
      }
      return { ranked: ordered, reranked: true };
    } catch {
      return { ranked: candidates.slice(0, limit), reranked: false };
    }
  }

  /**
   * Etapa 5 (NVIDIA RAG): Síntesis forense fundamentada con citas [1], [2]... vía FreeLLMAPI (timeout 18s)
   */
  async synthesizeAnswer(queryText, structuredResults) {
    if (structuredResults.length === 0) {
      return { answer: null, modelUsed: null };
    }

    const contextBlock = structuredResults.map((item, idx) => {
      const alerta = item.redJuridica?.alertaDerogacion
        ? ` [ALERTA: NORMA DEROGADA${item.redJuridica.derogadaPor?.length ? ' por ' + item.redJuridica.derogadaPor.join(', ') : ''}]`
        : '';
      return `[${idx + 1}] ${item.normativa.titulo} (${item.normativa.identificador}, Fuero: ${item.normativa.fuero}, Estado: ${item.normativa.estadoVigencia})${alerta} — ${item.articulo}\n${String(item.texto || '').slice(0, 900)}`;
    }).join('\n\n');

    try {
      const res = await freeLlmService.chatCompletion({
        model: 'auto',
        temperature: 0.2,
        maxTokens: 700,
        timeoutMs: 18000,
        messages: [
          {
            role: 'system',
            content: 'Eres un asistente jurídico forense especializado en legislación de la República del Paraguay. Responde de forma clara, precisa y concisa basándote EXCLUSIVAMENTE en los fragmentos provistos. Cita las fuentes con [1], [2], etc. Si algún fragmento corresponde a una norma DEROGADA o MODIFICADA, adviértelo explícitamente. No inventes artículos ni leyes que no figuren en el contexto.'
          },
          {
            role: 'user',
            content: `Consulta jurídica: ${queryText}\n\nContexto oficial recuperado:\n${contextBlock}`
          }
        ]
      });

      return {
        answer: String(res.content || '').trim() || null,
        modelUsed: res.model || 'auto'
      };
    } catch (err) {
      console.warn('[RagService] Aviso en síntesis FreeLLMAPI:', err.message);
      return { answer: null, modelUsed: null };
    }
  }

  /**
   * Pipeline completo estilo NVIDIA RAG:
   * Query Rewrite -> Hybrid Retrieval (FTS + Trigram + Vector) + RRF -> Graph Enrichment -> Rerank -> Synthesis
   */
  async searchLegalContext(queryText, limit = 5, { fuero = '', includeSynthesis = true } = {}) {
    if (!queryText || typeof queryText !== 'string') {
      throw new Error('El parámetro queryText es obligatorio.');
    }

    const cleanQuery = queryText.trim();
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 5, 1), 20);

    // 1. Query Rewrite
    const rewrittenQuery = await this.rewriteQuery(cleanQuery);

    // 2. Hybrid Retrieval + RRF
    const { candidates, channelsUsed } = await this.hybridRetrieve({
      originalQuery: cleanQuery,
      rewrittenQuery,
      fuero,
      poolSize: Math.max(15, safeLimit * 3)
    });

    if (candidates.length === 0) {
      return {
        query: cleanQuery,
        rewrittenQuery,
        totalResultados: 0,
        respuestaForense: 'No se encontraron concordancias en la base jurídica indexada. Verifica que la sincronización de fuentes haya concluido.',
        modelUsed: null,
        resultados: [],
        pipeline: { channelsUsed, reranked: false }
      };
    }

    // 3. Reranking contextual
    const { ranked, reranked } = await this.rerankCandidates(cleanQuery, candidates, safeLimit);

    // 4. Enriquecimiento con grafo de vigencia Neo4j
    const uniqueIdentifiers = [...new Set(ranked.map(m => m.identificador))];
    const graphMap = await this.enrichWithGraph(uniqueIdentifiers);

    const maxRrf = Math.max(...ranked.map(r => r.rrf_score || 0.0001), 0.0001);
    const structuredResults = ranked.map(match => {
      const graphData = graphMap.get(match.identificador) || {
        estadoGrafo: match.estado_registro,
        derogadaPor: [],
        derogaA: [],
        modificadaPor: [],
        modificaA: [],
        reglamentaA: [],
        citaA: []
      };

      const estaDerogada = graphData.derogadaPor.length > 0 || graphData.estadoGrafo === 'DEROGADA' || match.estado_registro === 'DEROGADA';
      const normalizedScore = Math.min(0.99, Math.max(0.25, (match.rrf_score / maxRrf) * 0.95));

      return {
        chunkId: match.chunk_id,
        normativa: {
          identificador: match.identificador,
          tipo: match.tipo,
          numero: match.numero,
          anio: match.anio,
          titulo: match.titulo,
          fuente: match.fuente,
          fuero: match.fuero || 'GENERAL',
          urlFuente: match.url_fuente || '',
          vigenciaDetalle: match.vigencia_detalle || '',
          estadoVigencia: estaDerogada ? 'DEROGADA' : match.estado_registro
        },
        articulo: match.articulo_numero,
        texto: match.texto,
        scoreSimilitud: Number(normalizedScore.toFixed(4)),
        redJuridica: {
          alertaDerogacion: estaDerogada,
          derogadaPor: graphData.derogadaPor,
          modificadaPor: graphData.modificadaPor,
          derogaA: graphData.derogaA,
          modificaA: graphData.modificaA,
          reglamentaA: graphData.reglamentaA,
          citaA: graphData.citaA
        }
      };
    });

    // 5. Síntesis forense con citas vía FreeLLMAPI
    let respuestaForense = null;
    let modelUsed = null;
    if (includeSynthesis) {
      const synthesis = await this.synthesizeAnswer(cleanQuery, structuredResults);
      respuestaForense = synthesis.answer;
      modelUsed = synthesis.modelUsed;
    }

    return {
      query: cleanQuery,
      rewrittenQuery,
      totalResultados: structuredResults.length,
      respuestaForense,
      modelUsed,
      resultados: structuredResults,
      pipeline: { channelsUsed, reranked }
    };
  }
}

module.exports = new RagService();
