const crypto = require('node:crypto');
let cheerio;
try {
  cheerio = require('cheerio');
} catch {
  cheerio = null;
}
const RateLimiter = require('./utils/rateLimiter');
const ingestionWorker = require('../services/ingestionWorker');

const PORTAL_DEFS = {
  GACETA_OFICIAL: {
    fuente: 'GACETA_OFICIAL',
    fuero: 'GENERAL',
    tipoDefault: 'DECRETO',
    urls: ['https://www.gacetaoficial.gov.py/']
  },
  MTESS: {
    fuente: 'MTESS',
    fuero: 'LABORAL',
    tipoDefault: 'RESOLUCION',
    urls: ['https://www.mtess.gov.py/']
  },
  TSJE: {
    fuente: 'TSJE',
    fuero: 'ELECTORAL',
    tipoDefault: 'RESOLUCION',
    urls: ['https://www.tsje.gov.py/']
  },
  BCP_SEPRELAD: {
    fuente: 'BCP_SEPRELAD',
    fuero: 'FINANCIERO Y PLA/FT',
    tipoDefault: 'RESOLUCION',
    urls: ['https://www.bcp.gov.py/', 'https://www.seprelad.gov.py/']
  }
};

class OfficialPortalsScraper {
  constructor({ rateLimitMs = 1500, timeoutMs = 10000 } = {}) {
    this.rateLimiter = new RateLimiter({ minDelayMs: rateLimitMs, maxRetries: 2 });
    this.timeoutMs = timeoutMs;
    this.headers = {
      'User-Agent': 'OtelaxWisdom-Bot/1.0 (+https://github.com/FUDAPY/OtelaxWisdom)',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'es-PY,es;q=0.9'
    };
  }

  async fetchHtml(url) {
    return this.rateLimiter.execute(async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await fetch(url, { headers: this.headers, signal: controller.signal });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} en ${url}`);
        }
        return await res.text();
      } finally {
        clearTimeout(timer);
      }
    });
  }

  _extractNormLinks(html, baseUrl, maxLinks = 8) {
    if (!cheerio) return [];
    const $ = cheerio.load(html);
    const seen = new Set();
    const results = [];
    const keywordRegex = /(ley|decreto|resoluci[oó]n|acordada|reglamento|circular|normativa|disposici[oó]n|protocolo)/i;

    $('a[href]').each((_, el) => {
      if (results.length >= maxLinks) return false;
      const label = $(el).text().replace(/\s+/g, ' ').trim();
      const href = ($(el).attr('href') || '').trim();
      if (!label || label.length < 12 || !href || href.startsWith('#') || href.startsWith('javascript:')) return;
      if (!keywordRegex.test(label) && !keywordRegex.test(href)) return;
      if (/\.(jpg|jpeg|png|gif|svg|css|js|zip|mp4)$/i.test(href)) return;
      if (/\.pdf$/i.test(href)) return;

      let absUrl;
      try {
        absUrl = href.startsWith('http') ? href : new URL(href, baseUrl).toString();
      } catch {
        return;
      }
      if (seen.has(absUrl)) return;
      seen.add(absUrl);
      results.push({ title: label.slice(0, 240), url: absUrl });
    });

    return results;
  }

  async runPortal(portalKey, { maxDocsPerUrl = 6 } = {}) {
    const def = PORTAL_DEFS[portalKey];
    if (!def) {
      throw new Error(`Portal oficial no soportado: ${portalKey}`);
    }

    let processed = 0;
    let ingested = 0;
    let skipped = 0;
    const errors = [];

    for (const startUrl of def.urls) {
      try {
        const indexHtml = await this.fetchHtml(startUrl);
        const links = this._extractNormLinks(indexHtml, startUrl, maxDocsPerUrl);

        for (const link of links) {
          processed++;
          try {
            const detailHtml = await this.fetchHtml(link.url);
            if (!cheerio) continue;
            const $ = cheerio.load(detailHtml);
            $('script, style, nav, footer, header, .no-print, aside').remove();
            const rawText = $('main, article, .content, .entry-content, #content, body').first().text().replace(/\s+/g, ' ').trim();
            if (!rawText || rawText.length < 120) {
              skipped++;
              continue;
            }

            const hash = crypto.createHash('sha256').update(rawText).digest('hex');
            const numMatch = link.title.match(/(?:Ley|Decreto|Resoluci[oó]n|Acordada|Circular)\s*(?:N[°º.]?\s*)?(\d+)(?:\/(\d{2,4}))?/i);
            const numero = numMatch ? numMatch[1] : hash.slice(0, 10).toUpperCase();
            let anio = numMatch && numMatch[2] ? parseInt(numMatch[2], 10) : new Date().getFullYear();
            if (anio < 100) anio = anio > 40 ? 1900 + anio : 2000 + anio;

            let tipo = def.tipoDefault;
            if (/ley\b/i.test(link.title)) tipo = 'LEY';
            else if (/decreto\b/i.test(link.title)) tipo = 'DECRETO';
            else if (/acordada\b/i.test(link.title)) tipo = 'ACORDADA';

            const res = await ingestionWorker.ingestDocument({
              identificador: `${def.fuente}_${tipo}_${numero}_${anio}`,
              tipo,
              numero,
              anio,
              titulo: link.title,
              fuente: def.fuente,
              fuero: def.fuero,
              urlFuente: link.url,
              vigenciaDetalle: `Extraído desde portal oficial ${def.fuente}`,
              contentHash: hash,
              estado: 'VIGENTE',
              rawText,
              metadata: {
                sourceUrl: link.url,
                portal: def.fuente,
                scrapedAt: new Date().toISOString()
              }
            });

            if (res.skipped) skipped++;
            else ingested++;
          } catch (docErr) {
            skipped++;
            errors.push(`${link.url}: ${docErr.message}`);
          }
        }
      } catch (portalErr) {
        errors.push(`${startUrl}: ${portalErr.message}`);
      }
    }

    return {
      source: portalKey,
      processed,
      ingested,
      skipped,
      error: errors.length > 0 ? errors.slice(0, 3).join(' | ') : null
    };
  }
}

OfficialPortalsScraper.PORTAL_KEYS = Object.keys(PORTAL_DEFS);
module.exports = OfficialPortalsScraper;
