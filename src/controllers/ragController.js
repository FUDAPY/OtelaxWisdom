const { query: pgQuery } = require('../config/postgres');
const ragService = require('../services/ragService');
const ingestionWorker = require('../services/ingestionWorker');
const graphService = require('../services/graphService');
const knowledgeSyncService = require('../services/knowledgeSyncService');
const pdfIngestService = require('../services/pdfIngestService');

class RagController {
  /**
   * Búsqueda híbrida estilo NVIDIA RAG + enriquecimiento en grafo + síntesis IA
   * POST /api/v1/search
   */
  async search(req, res) {
    try {
      const { query, limit = 5, fuero = '', includeSynthesis = true } = req.body || {};

      if (!query || typeof query !== 'string' || query.trim().length === 0) {
        return res.status(400).json({
          error: 'Bad Request',
          message: 'El campo "query" es obligatorio y debe ser una cadena no vacía.'
        });
      }

      const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 5, 1), 20);
      const data = await ragService.searchLegalContext(query.trim(), parsedLimit, {
        fuero,
        includeSynthesis: includeSynthesis !== false
      });

      return res.status(200).json(data);
    } catch (error) {
      return res.status(500).json({
        error: 'Internal Server Error',
        message: error.message
      });
    }
  }

  /**
   * Ingesta directa de documentos normativos
   * POST /api/v1/ingest
   */
  async ingest(req, res) {
    try {
      const { tipo, numero, anio, titulo, fuente, rawText } = req.body || {};

      if (!tipo || !numero || !anio || !titulo || !fuente || !rawText) {
        return res.status(400).json({
          error: 'Bad Request',
          message: 'Campos requeridos faltantes: tipo, numero, anio, titulo, fuente, rawText.'
        });
      }

      const result = await ingestionWorker.ingestDocument(req.body);
      return res.status(201).json(result);
    } catch (error) {
      return res.status(500).json({
        error: 'Internal Server Error',
        message: error.message
      });
    }
  }

  /**
   * Obtiene topología jurídica real desde Neo4j (fallback PostgreSQL)
   * GET /api/v1/graph
   */
  async getGraph(req, res) {
    try {
      const { fuero = '', limit = 250 } = req.query || {};
      const data = await graphService.getGraphData({ fuero, limit });
      return res.status(200).json(data);
    } catch (error) {
      return res.status(500).json({
        error: 'Internal Server Error',
        message: error.message
      });
    }
  }

  /**
   * Estado actual de sincronización e inventario de fuentes
   * GET /api/v1/sync/status
   */
  async getSyncStatus(req, res) {
    try {
      const status = await knowledgeSyncService.getSyncStatus();
      return res.status(200).json(status);
    } catch (error) {
      return res.status(500).json({
        error: 'Internal Server Error',
        message: error.message
      });
    }
  }

  /**
   * Dispara sincronización asíncrona (zetti | official | fuente específica)
   * POST /api/v1/sync/run
   */
  async runSync(req, res) {
    try {
      const { target = 'zetti', sources = null } = req.body || {};

      if (knowledgeSyncService.isRunning) {
        return res.status(409).json({
          accepted: false,
          message: `Ya hay una sincronización en curso (${knowledgeSyncService.activeSource}).`
        });
      }

      const normalizedTarget = String(target || 'zetti').toLowerCase().trim();
      if (normalizedTarget === 'all') {
        setImmediate(() => {
          knowledgeSyncService.syncAll().catch((err) => {
            console.error('[RagController] Error en sync all:', err.message);
          });
        });
      } else if (normalizedTarget === 'zetti') {
        setImmediate(() => {
          knowledgeSyncService.syncZettiRepository().catch((err) => {
            console.error('[RagController] Error en sync zetti:', err.message);
          });
        });
      } else if (normalizedTarget === 'enrich_articles') {
        setImmediate(() => {
          knowledgeSyncService.enrichSummaryNormativas({ maxDocs: 40 }).catch((err) => {
            console.error('[RagController] Error en enrich_articles:', err.message);
          });
        });
      } else if (normalizedTarget === 'doctrine_pdfs') {
        setImmediate(() => {
          knowledgeSyncService.syncDoctrinePdfs().catch((err) => {
            console.error('[RagController] Error en doctrine_pdfs:', err.message);
          });
        });
      } else if (normalizedTarget === 'official') {
        setImmediate(() => {
          knowledgeSyncService.syncOfficialPortals(sources).catch((err) => {
            console.error('[RagController] Error en sync official:', err.message);
          });
        });
      } else {
        const singleSource = normalizedTarget.toUpperCase();
        setImmediate(() => {
          knowledgeSyncService.syncOfficialPortals([singleSource]).catch((err) => {
            console.error(`[RagController] Error en sync ${singleSource}:`, err.message);
          });
        });
      }

      return res.status(202).json({
        accepted: true,
        target: normalizedTarget,
        message: 'Sincronización iniciada en segundo plano.'
      });
    } catch (error) {
      return res.status(500).json({
        error: 'Internal Server Error',
        message: error.message
      });
    }
  }

  /**
   * Lista las normativas almacenadas con conteo de chunks y artículos formales
   * GET /api/v1/normativas
   */
  async listNormativas(req, res) {
    try {
      const { fuero = '', q = '', limit = 100 } = req.query || {};
      const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 300);
      const conditions = [];
      const params = [];

      if (fuero && String(fuero).trim()) {
        params.push(String(fuero).trim().toUpperCase());
        conditions.push(`UPPER(COALESCE(n.fuero, 'GENERAL')) = $${params.length}`);
      }
      if (q && String(q).trim()) {
        params.push(`%${String(q).trim()}%`);
        conditions.push(`(n.titulo ILIKE $${params.length} OR n.identificador ILIKE $${params.length} OR n.numero ILIKE $${params.length})`);
      }

      params.push(safeLimit);
      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const sql = `
        SELECT
          n.identificador, n.tipo, n.numero, n.anio, n.titulo, n.fuente,
          COALESCE(n.fuero, 'GENERAL') AS fuero, n.url_fuente, n.vigencia_detalle, n.estado,
          COUNT(c.id)::int AS chunks_count,
          COUNT(c.id) FILTER (WHERE c.articulo_numero ILIKE 'Art.%')::int AS articulos_count
        FROM normativas n
        LEFT JOIN chunks c ON c.normativa_id = n.id
        ${whereClause}
        GROUP BY n.id
        ORDER BY articulos_count DESC, n.titulo ASC
        LIMIT $${params.length};
      `;
      const result = await pgQuery(sql, params);
      return res.status(200).json({ total: result.rows.length, normativas: result.rows });
    } catch (error) {
      return res.status(500).json({ error: 'Internal Server Error', message: error.message });
    }
  }

  /**
   * Devuelve todos los artículos/fragmentos almacenados de una normativa en orden secuencial
   * GET /api/v1/normativas/:identificador/articulos
   */
  async getNormativaArticulos(req, res) {
    try {
      const identificador = String(req.params.identificador || '').trim();
      const filterQ = String(req.query?.q || '').trim();

      const normRes = await pgQuery(
        `
        SELECT id, identificador, tipo, numero, anio, titulo, fuente,
               COALESCE(fuero, 'GENERAL') AS fuero, url_fuente, vigencia_detalle, estado, fecha_promulgacion
        FROM normativas
        WHERE identificador = $1
        LIMIT 1;
        `,
        [identificador]
      );

      if (normRes.rows.length === 0) {
        return res.status(404).json({
          error: 'Not Found',
          message: `Normativa "${identificador}" no encontrada en la base de datos.`
        });
      }

      const norm = normRes.rows[0];
      const chunksSql = filterQ
        ? `
          SELECT id, articulo_numero, chunk_index, texto
          FROM chunks
          WHERE normativa_id = $1 AND (articulo_numero ILIKE $2 OR texto ILIKE $2)
          ORDER BY chunk_index ASC;
        `
        : `
          SELECT id, articulo_numero, chunk_index, texto
          FROM chunks
          WHERE normativa_id = $1
          ORDER BY chunk_index ASC;
        `;
      const chunksParams = filterQ ? [norm.id, `%${filterQ}%`] : [norm.id];
      const chunksRes = await pgQuery(chunksSql, chunksParams);

      return res.status(200).json({
        normativa: {
          identificador: norm.identificador,
          tipo: norm.tipo,
          numero: norm.numero,
          anio: norm.anio,
          titulo: norm.titulo,
          fuente: norm.fuente,
          fuero: norm.fuero,
          urlFuente: norm.url_fuente || '',
          vigenciaDetalle: norm.vigencia_detalle || '',
          estado: norm.estado,
          fechaPromulgacion: norm.fecha_promulgacion
        },
        totalArticulos: chunksRes.rows.length,
        articulos: chunksRes.rows.map(r => ({
          id: r.id,
          articuloNumero: r.articulo_numero,
          chunkIndex: r.chunk_index,
          texto: r.texto
        }))
      });
    } catch (error) {
      return res.status(500).json({ error: 'Internal Server Error', message: error.message });
    }
  }

  /**
   * Ingesta un PDF o HTML público oficial por URL
   * POST /api/v1/ingest/url
   */
  async ingestUrl(req, res) {
    try {
      const { url, titulo, tipo, numero, anio, fuente, fuero, estado, identificador } = req.body || {};
      if (!url || !/^https?:\/\//i.test(url)) {
        return res.status(400).json({
          error: 'Bad Request',
          message: 'El campo "url" es obligatorio y debe iniciar con http:// o https://.'
        });
      }
      const result = await pdfIngestService.ingestFromUrl({
        url,
        identificador,
        titulo,
        tipo,
        numero,
        anio,
        fuente,
        fuero,
        estado
      });
      return res.status(201).json(result);
    } catch (error) {
      return res.status(500).json({ error: 'Internal Server Error', message: error.message });
    }
  }
}

module.exports = new RagController();
