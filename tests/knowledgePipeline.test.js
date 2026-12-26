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
