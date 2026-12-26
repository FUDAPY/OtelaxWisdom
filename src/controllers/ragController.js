const ragService = require('../services/ragService');
const ingestionWorker = require('../services/ingestionWorker');
const graphService = require('../services/graphService');
const knowledgeSyncService = require('../services/knowledgeSyncService');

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
      if (normalizedTarget === 'zetti') {
        setImmediate(() => {
          knowledgeSyncService.syncZettiRepository().catch((err) => {
            console.error('[RagController] Error en sync zetti:', err.message);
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
}

module.exports = new RagController();
