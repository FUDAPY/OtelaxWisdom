const crypto = require('node:crypto');
let pdfParse;
try {
  pdfParse = require('pdf-parse');
} catch {
  pdfParse = null;
}
let cheerio;
try {
  cheerio = require('cheerio');
} catch {
  cheerio = null;
}
const { query } = require('../config/postgres');
const ingestionWorker = require('./ingestionWorker');

// Biblioteca oficial de dominio público (Constitucional y Administrativo paraguayo)
const OFFICIAL_DOCTRINE_CATALOG = [
  {
    identificador: 'OAS_CONSTITUCION_PY_1992',
    tipo: 'CONSTITUCION',
    numero: '1992',
    anio: 1992,
    titulo: 'Derecho Constitucional Paraguayo / Constitución Nacional (OAS MESICIC)',
    fuente: 'OAS / Derecho Constitucional PY',
    fuero: 'SALA CONSTITUCIONAL',
    estado: 'VIGENTE',
    url: 'https://www.oas.org/juridico/spanish/mesicic2_pry_anexo3.pdf'
  },
  {
    identificador: 'DOCTRINA_COMENTARIO_CONSTITUCION_T1',
    tipo: 'DOCTRINA',
    numero: 'T1',
    anio: 2019,
    titulo: 'Comentario a la Constitución — Tomo I (Emilio Camacho y Luis Lezcano Claude)',
    fuente: 'Biblioteca Virtual PJ',
    fuero: 'SALA CONSTITUCIONAL',
    estado: 'VIGENTE',
    url: 'https://www.pj.gov.py/ebook/libros_files/Comentario_a_la%20Constitucion_%20Tomo_I.pdf'
  },
  {
    identificador: 'DOCTRINA_COMENTARIO_CONSTITUCION_T2',
    tipo: 'DOCTRINA',
    numero: 'T2',
    anio: 2019,
    titulo: 'Comentario a la Constitución — Tomo II (Emilio Camacho y Luis Lezcano Claude)',
    fuente: 'Biblioteca Virtual PJ',
    fuero: 'SALA CONSTITUCIONAL',
    estado: 'VIGENTE',
    url: 'https://www.pj.gov.py/ebook/libros_files/Comentario_a_la%20Constitucion_%20Tomo_II.pdf'
  },
  {
    identificador: 'DOCTRINA_DERECHO_PROCESAL_CONSTITUCIONAL',
    tipo: 'DOCTRINA',
    numero: 'DPC',
    anio: 2011,
    titulo: 'Derecho Procesal Constitucional (Garantías: Amparo, Hábeas Corpus, Inconstitucionalidad)',
    fuente: 'Doctrina Procesal Constitucional',
    fuero: 'SALA CONSTITUCIONAL',
    estado: 'VIGENTE',
    url: 'https://borisbarriosgonzalez.files.wordpress.com/2011/08/derecho-procesal-constitucional-boris-barrios-gonzalez.pdf'
  },
  {
    identificador: 'DOCTRINA_CONTROL_CONSTITUCIONALIDAD_STF',
    tipo: 'DOCTRINA',
    numero: 'STF',
    anio: 2020,
    titulo: 'La Praxis del Control de Constitucionalidad en el Paraguay (Torres Kirmser y Fossati López)',
    fuente: 'STF / Doctrina Constitucional',
    fuero: 'SALA CONSTITUCIONAL',
    estado: 'VIGENTE',
    url: 'https://www.stf.jus.br/repositorio/cms/portalStfInternacional/portalStfSobreCorte_pt_br/anexo/La_praxis_del_control_de_constitucionalidad_en_el_Paraguay.pdf'
  },
  {
    identificador: 'DOCTRINA_ACCESO_INFO_PUBLICA_5282',
    tipo: 'DOCTRINA',
    numero: '5282',
    anio: 2014,
    titulo: 'El Acceso a la Información Pública en el Paraguay — Ley N° 5282/2014 (José María Costa)',
    fuente: 'Biblioteca Virtual PJ',
    fuero: 'CONTENCIOSO ADMINISTRATIVO',
    estado: 'VIGENTE',
    url: 'https://www.pj.gov.py/ebook/libros_files/EL-Acceso-a-la-Informaci%C3%B3n-P%C3%BAblica-en-el-Paraguay.pdf'
  },
  {
    identificador: 'LEY_6715_2021_PROCEDIMIENTOS_ADMIN',
    tipo: 'LEY',
    numero: '6715',
    anio: 2021,
    titulo: 'Ley N° 6715/2021 — De Procedimientos Administrativos',
    fuente: 'BACN',
    fuero: 'CONTENCIOSO ADMINISTRATIVO',
    estado: 'VIGENTE',
    url: 'https://www.bacn.gov.py/leyes-paraguayas/10974/ley-n-6715-procedimientos-administrativos'
  },
  {
    identificador: 'DOCTRINA_DIGESTO_DERECHO_ADMIN_PJ',
    tipo: 'DOCTRINA',
    numero: 'DIGESTO_ADM',
    anio: 2022,
    titulo: 'Digesto de Derecho Administrativo — Biblioteca Virtual del Poder Judicial',
    fuente: 'Biblioteca Virtual PJ',
    fuero: 'CONTENCIOSO ADMINISTRATIVO',
    estado: 'VIGENTE',
    url: 'https://www.pj.gov.py/ebook/dig-der-admin-2.php'
  }
];

class PdfIngestService {
  getCatalog() {
    return OFFICIAL_DOCTRINE_CATALOG;
  }

  /**
   * Descarga un PDF o HTML público, extrae el texto completo y lo ingesta
   * en PostgreSQL + Neo4j usando el chunker jerárquico estilo RAGFlow "Laws".
   */
  async ingestFromUrl({
    url,
    identificador,
    tipo = 'DOCTRINA',
    numero = 'SN',
    anio = new Date().getFullYear(),
    titulo,
    fuente = 'PORTAL_OFICIAL',
    fuero = 'SALA CONSTITUCIONAL',
    estado = 'VIGENTE',
    timeoutMs = 25000
  }) {
    if (!url || !/^https?:\/\//i.test(url)) {
      throw new Error('URL inválida; se requiere http:// o https://');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let buffer;
    let contentType = '';

    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'OtelaxWisdom-Bot/1.0 (+https://github.com/FUDAPY/OtelaxWisdom)',
          'Accept': 'application/pdf,text/html,application/xhtml+xml,*/*;q=0.8',
          'Accept-Language': 'es-PY,es;q=0.9'
        },
        signal: controller.signal
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} descargando ${url}`);
      }
      contentType = (res.headers.get('content-type') || '').toLowerCase();
      const arrBuf = await res.arrayBuffer();
      buffer = Buffer.from(arrBuf);
    } finally {
      clearTimeout(timer);
    }

    const isPdf = contentType.includes('application/pdf') || /\.pdf(\?|$)/i.test(url);
    let rawText = '';

    if (isPdf) {
      if (!pdfParse) {
        throw new Error('pdf-parse no está instalado en este entorno.');
      }
      const parsedPdf = await pdfParse(buffer);
      rawText = String(parsedPdf.text || '').replace(/\r\n/g, '\n').replace(/[ \t\u00a0]+/g, ' ').trim();
    } else {
      if (!cheerio) {
        throw new Error('cheerio no está instalado para parsear HTML.');
      }
      const html = buffer.toString('utf8');
      const $ = cheerio.load(html);
      $('script, style, nav, footer, header, aside, .no-print, .sidebar, .menu').remove();
      const container = $('.cuerpo-ley, .document-content, #contenido-ley, .panel-body, main, article, #content, body').first();
      rawText = container.text().replace(/\r\n/g, '\n').replace(/[ \t\u00a0]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    }

    if (!rawText || rawText.length < 150) {
      throw new Error(`Texto extraído insuficiente (${rawText.length} chars) desde ${url}`);
    }

    // Limita tamaño extremo de PDFs de cientos de páginas para proteger memoria en VPS
    const cappedText = rawText.length > 450000 ? rawText.slice(0, 450000) : rawText;
    const contentHash = `pdf_v1_${crypto.createHash('sha256').update(cappedText).digest('hex').slice(0, 40)}`;
    const safeTitle = (titulo || url.split('/').pop() || 'Documento Oficial').slice(0, 240);

    return ingestionWorker.ingestDocument({
      identificador: identificador || undefined,
      tipo,
      numero,
      anio,
      titulo: safeTitle,
      fuente,
      fuero,
      urlFuente: url,
      vigenciaDetalle: `Texto extraído de ${isPdf ? 'PDF' : 'HTML'} oficial`,
      contentHash,
      estado,
      rawText: cappedText,
      metadata: {
        sourceUrl: url,
        format: isPdf ? 'pdf' : 'html',
        charLength: rawText.length,
        truncated: rawText.length > cappedText.length,
        ingestedAt: new Date().toISOString()
      }
    });
  }

  /**
   * Sincroniza la biblioteca oficial de doctrina constitucional y administrativa paraguaya.
   */
  async syncDoctrineLibrary({ onProgress } = {}) {
    let runId = null;
    try {
      const r = await query(`INSERT INTO sync_runs (source, status, started_at) VALUES ('DOCTRINE_PDFS', 'RUNNING', NOW()) RETURNING id;`);
      runId = r.rows[0]?.id || null;
    } catch {}

    let processed = 0;
    let ingested = 0;
    let skipped = 0;
    const errors = [];

    for (const entry of OFFICIAL_DOCTRINE_CATALOG) {
      processed++;
      try {
        const res = await this.ingestFromUrl(entry);
        if (res.skipped) skipped++;
        else ingested++;
        console.log(`[PdfIngest] ${entry.identificador}: ${res.skipped ? 'sin cambios' : `${res.totalChunks} chunks`}`);
        if (onProgress) onProgress({ entry: entry.identificador, res });
      } catch (err) {
        skipped++;
        errors.push(`${entry.identificador}: ${err.message}`);
        console.warn(`[PdfIngest] Error en ${entry.identificador}: ${err.message}`);
      }
    }

    const status = ingested === 0 && errors.length > 0 ? 'PARTIAL' : 'COMPLETED';
    const errorMessage = errors.length > 0 ? errors.slice(0, 4).join(' | ').slice(0, 1000) : null;

    if (runId) {
      try {
        await query(
          `UPDATE sync_runs SET status=$2, items_processed=$3, items_ingested=$4, items_skipped=$5, error_message=$6, finished_at=NOW() WHERE id=$1;`,
          [runId, status, processed, ingested, skipped, errorMessage]
        );
      } catch {}
    }

    return { source: 'DOCTRINE_PDFS', status, processed, ingested, skipped, errorMessage };
  }
}

module.exports = new PdfIngestService();
