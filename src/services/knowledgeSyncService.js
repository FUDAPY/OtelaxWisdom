const { query } = require('../config/postgres');
const config = require('../config/env');
const legalNormalizer = require('./legalNormalizer');
const ingestionWorker = require('./ingestionWorker');
const BacnScraper = require('../scrapers/bacnScraper');
const CsjScraper = require('../scrapers/csjScraper');
const OfficialPortalsScraper = require('../scrapers/officialPortalsScraper');
const pdfIngestService = require('./pdfIngestService');
const RateLimiter = require('../scrapers/utils/rateLimiter');
let cheerio;
try {
  cheerio = require('cheerio');
} catch {
  cheerio = null;
}

const ALL_OFFICIAL_SOURCES = ['BACN', 'CSJ', ...OfficialPortalsScraper.PORTAL_KEYS];
const ALLOWED_OFFICIAL_HOSTS = [
  'bacn.gov.py',
  'pj.gov.py',
  'csj.gov.py',
  'gacetaoficial.gov.py',
  'mtess.gov.py',
  'tsje.gov.py',
  'bcp.gov.py',
  'seprelad.gov.py'
];

class KnowledgeSyncService {
  constructor() {
    this.isRunning = false;
    this.activeSource = null;
    this.lastSummary = null;
    this._startupTimer = null;
    this._intervalHandle = null;
  }

  async _createSyncRun(source) {
    try {
      const res = await query(
        `INSERT INTO sync_runs (source, status, started_at) VALUES ($1, 'RUNNING', NOW()) RETURNING id;`,
        [source]
      );
      return res.rows[0]?.id || null;
    } catch {
      return null;
    }
  }

  async _finishSyncRun(runId, { status, processed = 0, ingested = 0, skipped = 0, errorMessage = null }) {
    if (!runId) return;
    try {
      await query(
        `
        UPDATE sync_runs
        SET status = $2,
            items_processed = $3,
            items_ingested = $4,
            items_skipped = $5,
            error_message = $6,
            finished_at = NOW()
        WHERE id = $1;
        `,
        [runId, status, processed, ingested, skipped, errorMessage ? String(errorMessage).slice(0, 1000) : null]
      );
    } catch {}
  }

  _buildGithubHeaders() {
    const headers = {
      'Accept': 'application/vnd.github+json',
      'User-Agent': 'OtelaxWisdom-Core-Sync/1.0'
    };
    if (config.sync.githubToken) {
      headers['Authorization'] = `Bearer ${config.sync.githubToken}`;
    }
    return headers;
  }

  async syncZettiRepository() {
    if (this.isRunning) {
      return { started: false, reason: 'already_running', activeSource: this.activeSource };
    }
    this.isRunning = true;
    this.activeSource = 'ZETTI_REPO';
    const runId = await this._createSyncRun('ZETTI_REPO');

    const { zettiRepoOwner: owner, zettiRepoName: repo, zettiRepoBranch: branch } = config.sync;
    let processed = 0;
    let ingested = 0;
    let skipped = 0;
    const sampleErrors = [];

    try {
      const treeUrl = `https://api.github.com/repos/${owner}/${repo}/git/trees/${branch}?recursive=1`;
      const treeRes = await fetch(treeUrl, { headers: this._buildGithubHeaders() });
      if (!treeRes.ok) {
        throw new Error(`GitHub tree API respondió HTTP ${treeRes.status} para ${owner}/${repo}`);
      }
      const treeData = await treeRes.json();
      const mdFiles = (treeData.tree || []).filter(
        (entry) => entry.type === 'blob' && entry.path.endsWith('.md') && !/^readme\.md$/i.test(entry.path)
      );

      // Precarga de hashes existentes para saltar archivos sin cambios en 0ms
      const existingRes = await query(`SELECT content_hash, metadata->>'repoPath' AS repo_path FROM normativas WHERE content_hash IS NOT NULL;`);
      const existingHashByPath = new Map();
      for (const row of existingRes.rows) {
        if (row.repo_path) existingHashByPath.set(row.repo_path, row.content_hash);
      }

      const concurrency = 4;
      let cursor = 0;

      const worker = async () => {
        while (cursor < mdFiles.length) {
          const item = mdFiles[cursor++];
          processed++;
          const versionedHash = `v2_${item.sha}`;

          if (existingHashByPath.get(item.path) === versionedHash) {
            skipped++;
            continue;
          }

          try {
            const encodedPath = item.path.split('/').map(encodeURIComponent).join('/');
            const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${encodedPath}`;
            const rawRes = await fetch(rawUrl, { headers: { 'User-Agent': 'OtelaxWisdom-Core-Sync/1.0' } });
            if (!rawRes.ok) {
              skipped++;
              continue;
            }
            const rawMd = await rawRes.text();
            const { parsed } = legalNormalizer.parseMarkdownDocument(rawMd, item.path);
            if (!parsed.rawText || parsed.rawText.length < 30) {
              skipped++;
              continue;
            }

            const result = await ingestionWorker.ingestDocument({
              ...parsed,
              contentHash: versionedHash
            });

            if (result.skipped) skipped++;
            else ingested++;
          } catch (fileErr) {
            skipped++;
            if (sampleErrors.length < 3) {
              sampleErrors.push(`${item.path}: ${fileErr.message}`);
            }
            console.warn(`[KnowledgeSync] Error ingestando ${item.path}: ${fileErr.message}`);
          }
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      const hasFatalFailure = ingested === 0 && sampleErrors.length > 0;
      const summary = {
        source: 'ZETTI_REPO',
        status: hasFatalFailure ? 'FAILED' : 'COMPLETED',
        processed,
        ingested,
        skipped,
        errorMessage: sampleErrors.length > 0 ? sampleErrors.join(' | ') : null,
        finishedAt: new Date().toISOString()
      };
      this.lastSummary = summary;
      await this._finishSyncRun(runId, summary);
      console.log(`[KnowledgeSync] ZETTI_REPO finalizado: procesados=${processed}, ingestados=${ingested}, omitidos=${skipped}`);
      return summary;
    } catch (err) {
      const summary = {
        source: 'ZETTI_REPO',
        status: 'FAILED',
        processed,
        ingested,
        skipped,
        errorMessage: err.message
      };
      this.lastSummary = summary;
      await this._finishSyncRun(runId, summary);
      console.error(`[KnowledgeSync] Error sincronizando ZETTI_REPO: ${err.message}`);
      return summary;
    } finally {
      this.isRunning = false;
      this.activeSource = null;
    }
  }

  async syncOfficialPortals(requestedSources = ALL_OFFICIAL_SOURCES) {
    if (this.isRunning) {
      return { started: false, reason: 'already_running', activeSource: this.activeSource };
    }
    const sources = (Array.isArray(requestedSources) && requestedSources.length > 0 ? requestedSources : ALL_OFFICIAL_SOURCES)
      .map(s => String(s).toUpperCase().trim())
      .filter(s => ALL_OFFICIAL_SOURCES.includes(s));

    this.isRunning = true;
    this.activeSource = 'OFFICIAL_PORTALS';
    const results = [];
    const portalScraper = new OfficialPortalsScraper();

    try {
      for (const source of sources) {
        const runId = await this._createSyncRun(source);
        try {
          let res;
          if (source === 'BACN') {
            const bacn = new BacnScraper();
            const r = await bacn.run({ startPage: 1, maxPages: 2 });
            res = { processed: r.totalIngestados, ingested: r.totalIngestados, skipped: 0, error: null };
          } else if (source === 'CSJ') {
            const csj = new CsjScraper();
            const r = await csj.run({ startPage: 1, maxPages: 2 });
            res = { processed: r.totalIngestados, ingested: r.totalIngestados, skipped: 0, error: null };
          } else {
            res = await portalScraper.runPortal(source, { maxDocsPerUrl: 5 });
          }

          await this._finishSyncRun(runId, {
            status: res.error && res.ingested === 0 ? 'PARTIAL' : 'COMPLETED',
            processed: res.processed,
            ingested: res.ingested,
            skipped: res.skipped,
            errorMessage: res.error
          });
          results.push({ source, ...res });
        } catch (srcErr) {
          await this._finishSyncRun(runId, { status: 'FAILED', errorMessage: srcErr.message });
          results.push({ source, processed: 0, ingested: 0, skipped: 0, error: srcErr.message });
        }
      }

      this.lastSummary = { source: 'OFFICIAL_PORTALS', status: 'COMPLETED', results, finishedAt: new Date().toISOString() };
      return this.lastSummary;
    } finally {
      this.isRunning = false;
      this.activeSource = null;
    }
  }

  _isAllowedOfficialUrl(urlStr) {
    try {
      const u = new URL(urlStr);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
      const host = u.hostname.toLowerCase();
      return ALLOWED_OFFICIAL_HOSTS.some(allowed => host === allowed || host.endsWith(`.${allowed}`));
    } catch {
      return false;
    }
  }

  /**
   * Enriquece normativas que solo tienen resumen (< 3 chunks "Art.%") descargando
   * su texto íntegro artículo por artículo desde su `url_fuente` oficial.
   */
  async enrichSummaryNormativas({ maxDocs = 30 } = {}) {
    if (this.isRunning) {
      return { started: false, reason: 'already_running', activeSource: this.activeSource };
    }
    this.isRunning = true;
    this.activeSource = 'ENRICH_ARTICLES';
    const runId = await this._createSyncRun('ENRICH_ARTICLES');
    const limiter = new RateLimiter({ minDelayMs: 1200, maxRetries: 2 });

    let processed = 0;
    let ingested = 0;
    let skipped = 0;
    const sampleErrors = [];

    try {
      if (!cheerio) {
        throw new Error('cheerio no está disponible para extraer texto HTML oficial.');
      }

      const candidatesRes = await query(
        `
        SELECT n.id, n.identificador, n.tipo, n.numero, n.anio, n.titulo, n.fuente,
               COALESCE(n.fuero, 'GENERAL') AS fuero, n.url_fuente, n.vigencia_detalle,
               n.fecha_promulgacion, n.estado, n.texto_completo, n.metadata
        FROM normativas n
        WHERE n.url_fuente IS NOT NULL AND n.url_fuente <> ''
          AND n.tipo IN ('LEY', 'CODIGO', 'DECRETO', 'ACORDADA', 'RESOLUCION')
          AND (
            SELECT COUNT(*) FROM chunks c
            WHERE c.normativa_id = n.id AND c.articulo_numero ILIKE 'Art.%'
          ) < 3
        ORDER BY n.updated_at ASC
        LIMIT $1;
        `,
        [Math.min(Math.max(parseInt(maxDocs, 10) || 30, 1), 100)]
      );

      for (const row of candidatesRes.rows) {
        processed++;
        if (!this._isAllowedOfficialUrl(row.url_fuente)) {
          skipped++;
          continue;
        }

        try {
          const html = await limiter.execute(async () => {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 12000);
            try {
              const res = await fetch(row.url_fuente, {
                headers: {
                  'User-Agent': 'OtelaxWisdom-Bot/1.0 (+https://github.com/FUDAPY/OtelaxWisdom)',
                  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                  'Accept-Language': 'es-PY,es;q=0.9'
                },
                signal: controller.signal
              });
              if (!res.ok) throw new Error(`HTTP ${res.status}`);
              return await res.text();
            } finally {
              clearTimeout(timer);
            }
          });

          const $ = cheerio.load(html);
          $('script, style, nav, footer, header, aside, .no-print, .sidebar, .menu').remove();
          const container = $('.cuerpo-ley, .document-content, #contenido-ley, .panel-body, main, article, #content, body').first();
          const fetchedText = container.text().replace(/\r\n/g, '\n').replace(/[ \t\u00a0]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

          const extracted = legalNormalizer.extractArticles(fetchedText);
          const formalArticles = extracted.filter(c => /^Art\./i.test(c.articleNumber));

          if (formalArticles.length < 3) {
            skipped++;
            continue;
          }

          const baseText = (row.texto_completo || '').split('\n\n## Texto Íntegro Oficial\n\n')[0].trim();
          const mergedText = baseText
            ? `${baseText}\n\n## Texto Íntegro Oficial\n\n${fetchedText}`
            : fetchedText;

          const newHash = `enriched_${formalArticles.length}_${mergedText.length}`;
          const existingMeta = typeof row.metadata === 'object' && row.metadata ? row.metadata : {};

          await ingestionWorker.ingestDocument({
            identificador: row.identificador,
            tipo: row.tipo,
            numero: row.numero,
            anio: row.anio,
            titulo: row.titulo,
            fuente: row.fuente,
            fuero: row.fuero,
            urlFuente: row.url_fuente,
            vigenciaDetalle: row.vigencia_detalle,
            contentHash: newHash,
            fechaPromulgacion: row.fecha_promulgacion,
            estado: row.estado,
            rawText: mergedText,
            metadata: {
              ...existingMeta,
              enrichedFromOfficial: true,
              enrichedArticlesCount: formalArticles.length,
              enrichedAt: new Date().toISOString()
            }
          });

          ingested++;
          console.log(`[KnowledgeSync] Enriquecida ${row.identificador} con ${formalArticles.length} artículos oficiales.`);
        } catch (docErr) {
          skipped++;
          if (sampleErrors.length < 3) {
            sampleErrors.push(`${row.identificador}: ${docErr.message}`);
          }
          console.warn(`[KnowledgeSync] No se pudo enriquecer ${row.identificador}: ${docErr.message}`);
        }
      }

      const summary = {
        source: 'ENRICH_ARTICLES',
        status: ingested === 0 && sampleErrors.length > 0 ? 'PARTIAL' : 'COMPLETED',
        processed,
        ingested,
        skipped,
        errorMessage: sampleErrors.length > 0 ? sampleErrors.join(' | ') : null,
        finishedAt: new Date().toISOString()
      };
      this.lastSummary = summary;
      await this._finishSyncRun(runId, summary);
      return summary;
    } catch (err) {
      const summary = {
        source: 'ENRICH_ARTICLES',
        status: 'FAILED',
        processed,
        ingested,
        skipped,
        errorMessage: err.message
      };
      this.lastSummary = summary;
      await this._finishSyncRun(runId, summary);
      return summary;
    } finally {
      this.isRunning = false;
      this.activeSource = null;
    }
  }

  async syncDoctrinePdfs() {
    if (this.isRunning) {
      return { started: false, reason: 'already_running', activeSource: this.activeSource };
    }
    this.isRunning = true;
    this.activeSource = 'DOCTRINE_PDFS';
    try {
      const summary = await pdfIngestService.syncDoctrineLibrary();
      this.lastSummary = summary;
      return summary;
    } finally {
      this.isRunning = false;
      this.activeSource = null;
    }
  }

  async getSyncStatus() {
    const [totalsRes, byFueroRes, byFuenteRes, runsRes] = await Promise.all([
      query(`
        SELECT
          (SELECT COUNT(*)::int FROM normativas) AS total_normativas,
          (SELECT COUNT(*)::int FROM chunks) AS total_chunks
      `),
      query(`SELECT COALESCE(fuero, 'GENERAL') AS fuero, COUNT(*)::int AS count FROM normativas GROUP BY fuero ORDER BY count DESC;`),
      query(`SELECT fuente, COUNT(*)::int AS count FROM normativas GROUP BY fuente ORDER BY count DESC LIMIT 12;`),
      query(`SELECT id, source, status, items_processed, items_ingested, items_skipped, error_message, started_at, finished_at FROM sync_runs ORDER BY started_at DESC LIMIT 15;`)
    ]);

    return {
      isRunning: this.isRunning,
      activeSource: this.activeSource,
      autoSyncOnStart: config.sync.autoSyncOnStart,
      syncIntervalHours: config.sync.syncIntervalHours,
      zettiRepo: `${config.sync.zettiRepoOwner}/${config.sync.zettiRepoName}@${config.sync.zettiRepoBranch}`,
      officialSources: ALL_OFFICIAL_SOURCES,
      totals: {
        normativas: totalsRes.rows[0]?.total_normativas || 0,
        chunks: totalsRes.rows[0]?.total_chunks || 0
      },
      byFuero: byFueroRes.rows,
      byFuente: byFuenteRes.rows,
      recentRuns: runsRes.rows,
      lastSummary: this.lastSummary
    };
  }

  async syncAll() {
    if (this.isRunning) {
      return { started: false, reason: 'already_running', activeSource: this.activeSource };
    }
    const results = [];
    results.push(await this.syncZettiRepository());
    results.push(await this.syncDoctrinePdfs());
    results.push(await this.enrichSummaryNormativas({ maxDocs: 60 }));
    results.push(await this.syncOfficialPortals());
    this.lastSummary = { source: 'SYNC_ALL', status: 'COMPLETED', results, finishedAt: new Date().toISOString() };
    return this.lastSummary;
  }

  startScheduler() {
    if (!config.sync.autoSyncOnStart || config.env === 'test') {
      return;
    }

    // Ejecución inicial completa no bloqueante 5s tras levantar el servidor
    this._startupTimer = setTimeout(async () => {
      try {
        await this.syncZettiRepository();
        await this.syncDoctrinePdfs();
        await this.enrichSummaryNormativas({ maxDocs: 60 });
      } catch (err) {
        console.error('[KnowledgeSync] Fallo en sincronización inicial:', err.message);
      }
    }, 5000);

    const intervalMs = Math.max(1, config.sync.syncIntervalHours) * 3600 * 1000;
    this._intervalHandle = setInterval(() => {
      this.syncAll().catch((err) => {
        console.error('[KnowledgeSync] Fallo en ciclo programado syncAll:', err.message);
      });
    }, intervalMs);

    console.log(`[KnowledgeSync] Scheduler activo: sync inicial completa en 5s y ciclo cada ${config.sync.syncIntervalHours}h.`);
  }

  stopScheduler() {
    if (this._startupTimer) {
      clearTimeout(this._startupTimer);
      this._startupTimer = null;
    }
    if (this._intervalHandle) {
      clearInterval(this._intervalHandle);
      this._intervalHandle = null;
    }
  }
}

module.exports = new KnowledgeSyncService();
