const test = require('node:test');
const assert = require('node:assert/strict');
const legalNormalizer = require('../src/services/legalNormalizer');
const ragService = require('../src/services/ragService');

test('LegalNormalizer: parseMarkdownDocument extrae frontmatter YAML, fuero, vigencia y comillas escapadas', () => {
  const sampleMd = `---
titulo: "Acuerdo y Sentencia N° 31/2026 — Sala Civil"
tipo: "Ficha de jurisprudencia"
fuero: "CIVIL Y COMERCIAL"
numero_norma: "Acuerdo y Sentencia N° 31/2026"
fuente: "Base de Jurisprudencia del Poder Judicial"
url_fuente: \\"https://www.csj.gov.py/jurisprudencia/home/detalle?codigo=119856\\"
vigencia: "Resolución judicial de caso concreto."
actualizado: "2026-11-27"
---

# Acuerdo y Sentencia N° 31/2026

## Sumarios oficiales
Regla del 25% conforme a la Ley N° 1183/1985.

## Lectura práctica
${'Análisis detallado de la regla del 25% en compraventa a plazos. '.repeat(40)}
`;

  const { parsed } = legalNormalizer.parseMarkdownDocument(
    sampleMd,
    'CIVIL Y COMERCIAL/Jurisprudencia CSJ/acuerdo-sentencia-31-2026.md'
  );

  assert.equal(parsed.tipo, 'SENTENCIA');
  assert.equal(parsed.fuero, 'CIVIL Y COMERCIAL');
  assert.equal(parsed.numero, '31');
  assert.equal(parsed.anio, 2026);
  assert.equal(parsed.identificador, 'SENTENCIA_31_2026');
  assert.equal(parsed.urlFuente, 'https://www.csj.gov.py/jurisprudencia/home/detalle?codigo=119856');
  assert.equal(parsed.estado, 'FIRME');
  assert.equal(parsed.fechaPromulgacion, '2026-11-27');

  const chunks = legalNormalizer.extractArticles(parsed.rawText);
  assert.ok(chunks.length >= 2, `Debe dividir documentos largos por secciones Markdown (${chunks.length})`);

  const rels = legalNormalizer.extractLegalRelations(parsed.rawText, parsed.identificador);
  assert.ok(rels.some(r => r.type === 'CITA' && r.targetIdentifier === 'LEY_1183_1985'));
});

test('LegalNormalizer: parseMarkdownDocument detecta estado MODIFICADA y DEROGADA', () => {
  const modMd = `---
titulo: "Ley N° 1334/1998 — Defensa del Consumidor"
tipo: "LEY"
fuero: "CIVIL Y COMERCIAL"
numero_norma: "Ley N° 1334/1998"
vigencia: "Vigente, con modificaciones (Ley N° 5427/2015)"
---
Contenido de ley.`;
  assert.equal(legalNormalizer.parseMarkdownDocument(modMd, 'CIVIL Y COMERCIAL/ley-1334.md').parsed.estado, 'MODIFICADA');

  const derMd = `---
titulo: "Ley N° 99/1970"
tipo: "LEY"
vigencia: "Derogada por Ley N° 500/2020"
---
Contenido histórico.`;
  assert.equal(legalNormalizer.parseMarkdownDocument(derMd, 'PENAL/ley-99.md').parsed.estado, 'DEROGADA');
});

test('RagService: computeRrfScores fusiona rankings híbridos priorizando concordancia múltiple', () => {
  const fts = [
    { chunk_id: 'c1', raw_score: 0.9 },
    { chunk_id: 'c2', raw_score: 0.8 },
    { chunk_id: 'c3', raw_score: 0.4 }
  ];
  const trigram = [
    { chunk_id: 'c2', raw_score: 0.7 },
    { chunk_id: 'c4', raw_score: 0.65 },
    { chunk_id: 'c1', raw_score: 0.5 }
  ];
  const vector = [
    { chunk_id: 'c2', raw_score: 0.88 }
  ];

  const fused = ragService.computeRrfScores([fts, trigram, vector], 60);
  assert.equal(fused[0].chunk_id, 'c2', 'c2 aparece en los 3 canales y debe liderar el ranking RRF');
  assert.equal(fused[1].chunk_id, 'c1', 'c1 aparece en 2 canales y debe quedar segundo');
  assert.ok(fused[0].rrf_score > fused[1].rrf_score);
  assert.equal(fused.length, 4);
});

test('LegalNormalizer: libros/partes de un mismo código generan identificadores únicos', () => {
  const md1 = `---
titulo: "Código Civil — Libro I"
tipo: "CODIGO"
numero_norma: "Ley N° 1183/1985"
---
Libro primero personas y familia.`;
  const md2 = `---
titulo: "Código Civil — Libro II"
tipo: "CODIGO"
numero_norma: "Ley N° 1183/1985"
---
Libro segundo obligaciones.`;

  const id1 = legalNormalizer.parseMarkdownDocument(md1, 'CIVIL Y COMERCIAL/Codigos/codigo-civil-libro-1-personas-y-familia.md').parsed.identificador;
  const id2 = legalNormalizer.parseMarkdownDocument(md2, 'CIVIL Y COMERCIAL/Codigos/codigo-civil-libro-2-hechos-actos-juridicos-y-obligaciones.md').parsed.identificador;

  assert.notEqual(id1, id2);
  assert.match(id1, /LIBRO_1$/);
  assert.match(id2, /LIBRO_2$/);
});

test('RagService: verifyGroundedResponse valida citas reales y detecta alucinaciones', () => {
  const context = [
    {
      normativa: { identificador: 'CODIGO_1183_1985', tipo: 'CODIGO', numero: '1183', anio: 1985, titulo: 'Código Civil Ley N° 1183/1985', vigenciaDetalle: '' },
      articulo: 'Art. 782',
      texto: 'En la compraventa a plazos, abonado el 25% del precio no procede la resolución.'
    }
  ];

  const cleanAnswer = 'Conforme al Art. 782 de la Ley N° 1183/1985 [1], abonado el 25% no procede la resolución.';
  const okCheck = ragService.verifyGroundedResponse(cleanAnswer, context);
  assert.equal(okCheck.verificado, true);
  assert.equal(okCheck.estado, 'VERIFICADO');

  const hallucinatedAnswer = 'Según el Art. 999 de la Ley N° 9999/2025 [1] y [9], se duplica el plazo.';
  const badCheck = ragService.verifyGroundedResponse(hallucinatedAnswer, context);
  assert.equal(badCheck.verificado, false);
  assert.equal(badCheck.estado, 'CON_OBSERVACIONES');
  assert.deepEqual(badCheck.citasInvalidas, [9]);
  assert.ok(badCheck.normasNoVerificadas.some(n => n.includes('9999')));
  assert.ok(badCheck.articulosNoVerificados.some(a => a.includes('999')));
});

test('LegalNormalizer: derogación parcial de artículo se clasifica como MODIFICA y no DEROGA', () => {
  const rels = legalNormalizer.extractLegalRelations(
    'Derógase el Artículo 580 de la Ley N° 1337/1988 y modifícase el Artículo 582.',
    'LEY_600_1995'
  );
  assert.ok(!rels.some(r => r.type === 'DEROGA' && r.targetIdentifier.startsWith('LEY_1337')), 'No debe marcar como DEROGA total una derogación parcial de artículo');
  assert.ok(rels.some(r => r.type === 'MODIFICA' && r.targetIdentifier === 'LEY_1337_1988'));
});

test('LegalNormalizer: Constitución Nacional siempre VIGENTE y con breadcrumbs jerárquicos RAGFlow', () => {
  const cnMd = `---
titulo: "Constitución de la República del Paraguay (1992)"
tipo: "CONSTITUCION NACIONAL"
fuero: "SALA CONSTITUCIONAL"
vigencia: "Vigente"
estado_vigencia: "vigente"
---

TÍTULO II: DE LOS DERECHOS, DE LOS DEBERES Y DE LAS GARANTÍAS
CAPÍTULO XII: DE LAS GARANTÍAS CONSTITUCIONALES

Artículo 134.- Del amparo. Toda persona que por un acto u omisión...
`;
  const { parsed } = legalNormalizer.parseMarkdownDocument(cnMd, 'SALA CONSTITUCIONAL/Codigos/constitucion-nacional-1992-texto-integro.md');
  assert.equal(parsed.tipo, 'CONSTITUCION');
  assert.equal(parsed.estado, 'VIGENTE');

  const chunks = legalNormalizer.extractArticles(parsed.rawText);
  const art134 = chunks.find(c => c.articleNumber === 'Art. 134');
  assert.ok(art134);
  assert.match(art134.text, /TÍTULO II.*CAPÍTULO XII/i);
});

test('LegalNormalizer: vigencia con mención a artículo derogado NO marca la ley completa como DEROGADA', () => {
  const md = `---
titulo: "Ley N° 1337/1988"
tipo: "CODIGO"
vigencia: "Vigente (art. 580 derogado por Ley 600/1995)"
---
Texto.`;
  const { parsed } = legalNormalizer.parseMarkdownDocument(md, 'CIVIL Y COMERCIAL/Codigos/ley-1337.md');
  assert.notEqual(parsed.estado, 'DEROGADA');
  assert.equal(parsed.estado, 'MODIFICADA');
});
