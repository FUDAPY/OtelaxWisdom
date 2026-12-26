class LegalNormalizer {
  /**
   * Limpia y normaliza caracteres extraños del texto legal en bruto
   * @param {string} rawText
   * @returns {string}
   */
  sanitizeText(rawText) {
    return String(rawText || '')
      .replace(/\r\n/g, '\n')
      .replace(/\t/g, ' ')
      .replace(/[ \u00a0]+/g, ' ')
      .trim();
  }

  /**
   * Limpia comillas simples/dobles o escapadas en valores YAML simples
   * @param {string} rawVal
   * @returns {string}
   */
  _cleanYamlValue(rawVal) {
    let val = String(rawVal || '').trim();
    if (val.startsWith('\\"') && val.endsWith('\\"') && val.length >= 4) {
      val = val.slice(2, -2);
    } else if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1);
    }
    return val.replace(/\\"/g, '"').trim();
  }

  /**
   * Genera un identificador estable en mayúsculas sin tildes ni caracteres especiales
   * @param {string} value
   * @returns {string}
   */
  _slugifyId(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 95);
  }

  /**
   * Normaliza el tipo jurídico del frontmatter o ruta
   * @param {string} rawTipo
   * @param {string} filePath
   * @returns {string}
   */
  _normalizeTipo(rawTipo, filePath = '') {
    const src = `${rawTipo || ''} ${filePath || ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    if (src.includes('CONSTITUCION')) return 'CONSTITUCION';
    if (src.includes('ACUERDO Y SENTENCIA') || src.includes('SENTENCIA') || src.includes('JURISPRUDENCIA')) return 'SENTENCIA';
    if (src.includes('ACORDADA')) return 'ACORDADA';
    if (src.includes('CODIGO')) return 'CODIGO';
    if (src.includes('DECRETO')) return 'DECRETO';
    if (src.includes('RESOLUCION')) return 'RESOLUCION';
    if (src.includes('DOCTRINA')) return 'DOCTRINA';
    if (src.includes('LEY')) return 'LEY';
    return 'NORMATIVA';
  }

  /**
   * Parsea un documento Markdown con frontmatter YAML (formato LESGILACION_PARAGUAYA_ZETTI)
   * @param {string} rawMarkdown
   * @param {string} filePath
   * @returns {{ frontmatter: Object, body: string, metadata: Object, parsed: Object }}
   */
  parseMarkdownDocument(rawMarkdown, filePath = '') {
    const text = String(rawMarkdown || '').replace(/\r\n/g, '\n');
    const frontmatter = {};
    let body = text;

    const fmMatch = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    if (fmMatch) {
      const fmBlock = fmMatch[1];
      body = fmMatch[2].trim();
      for (const line of fmBlock.split('\n')) {
        const sepIdx = line.indexOf(':');
        if (sepIdx <= 0) continue;
        const key = line.slice(0, sepIdx).trim().toLowerCase();
        const val = this._cleanYamlValue(line.slice(sepIdx + 1));
        if (key) frontmatter[key] = val;
      }
    }

    const pathParts = String(filePath || '').split('/').filter(Boolean);
    const folderFuero = pathParts.length > 1 ? pathParts[0].trim().toUpperCase() : 'GENERAL';
    const fileName = pathParts.length > 0 ? pathParts[pathParts.length - 1].replace(/\.md$/i, '') : '';

    const titulo = frontmatter.titulo || (body.match(/^#\s+(.+)$/m)?.[1] || fileName || 'Documento Jurídico').trim();
    const fuero = (frontmatter.fuero || folderFuero || 'GENERAL').toUpperCase().trim();
    const tipo = this._normalizeTipo(frontmatter.tipo, filePath);
    const numeroNorma = frontmatter.numero_norma || titulo;

    const numMatch = numeroNorma.match(/(\d+(?:\.\d+)?)\s*(?:\/|-)\s*(\d{2,4})/);
    const singleNumMatch = !numMatch ? numeroNorma.match(/N[°º.]?\s*(\d+)/i) : null;
    const numero = numMatch
      ? numMatch[1].replace(/\./g, '')
      : singleNumMatch
        ? singleNumMatch[1]
        : this._slugifyId(fileName).slice(0, 40) || 'SN';

    let anioRaw = numMatch ? numMatch[2] : (frontmatter.actualizado || '').match(/\b(19\d{2}|20\d{2})\b/)?.[1];
    if (anioRaw && anioRaw.length === 2) {
      anioRaw = parseInt(anioRaw, 10) > 40 ? `19${anioRaw}` : `20${anioRaw}`;
    }
    const anio = anioRaw ? parseInt(anioRaw, 10) : new Date().getFullYear();

    const vigenciaDetalle = frontmatter.vigencia || '';
    const vigUpper = vigenciaDetalle.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
    const estadoFront = (frontmatter.estado_vigencia || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();

    let estado = tipo === 'SENTENCIA' ? 'FIRME' : 'VIGENTE';
    if (tipo === 'CONSTITUCION') {
      estado = 'VIGENTE';
    } else if (estadoFront === 'VIGENTE') {
      estado = 'VIGENTE';
    } else if (estadoFront === 'DEROGADA' || estadoFront === 'ABROGADA') {
      estado = 'DEROGADA';
    } else if (estadoFront === 'MODIFICADA') {
      estado = 'MODIFICADA';
    } else if (/^(?:DEROGAD[AO]|ABROGAD[AO])\b/.test(vigUpper)) {
      estado = 'DEROGADA';
    } else if (vigUpper.includes('MODIFICAD') || vigUpper.includes('MODIFICAC') || vigUpper.includes('REFORM') || vigUpper.includes('DEROGAD')) {
      estado = 'MODIFICADA';
    }

    let identificador = (numMatch || singleNumMatch)
      ? `${tipo}_${numero}_${anio}`
      : this._slugifyId(`${tipo}_${fileName || titulo}`);

    // Evita colisiones entre libros, partes, guías, índices o variantes de un mismo código/ley
    const variantMatch = fileName.match(/\b(libro[-_]\d+|parte[-_]\d+|tomo[-_]\d+|guia|indice|competencia|texto[-_]integro|anexo[-_]?\d*)\b/i);
    if (variantMatch && (numMatch || singleNumMatch)) {
      const suffix = this._slugifyId(variantMatch[1]);
      if (suffix && !identificador.endsWith(`_${suffix}`)) {
        identificador = `${identificador}_${suffix}`.slice(0, 100);
      }
    }

    const fechaMatch = (frontmatter.actualizado || '').match(/^(\d{4}-\d{2}-\d{2})$/);
    const fechaPromulgacion = fechaMatch ? fechaMatch[1] : null;
    const fuente = (frontmatter.fuente || 'ZETTI_OFICIAL').slice(0, 50);
    const urlFuente = frontmatter.url_fuente || '';

    const metadata = {
      repoPath: filePath,
      fuenteDetalle: frontmatter.fuente || '',
      numeroNorma: frontmatter.numero_norma || '',
      actualizado: frontmatter.actualizado || ''
    };

    const parsed = {
      identificador,
      tipo,
      numero,
      anio,
      titulo,
      fuente,
      fuero,
      urlFuente,
      vigenciaDetalle,
      fechaPromulgacion,
      estado,
      rawText: body,
      metadata
    };

    return { frontmatter, body, metadata, parsed };
  }

  /**
   * Construye el contexto jerárquico estilo RAGFlow "Laws" (Libro > Título > Capítulo > Sección)
   * que precede a cada posición del texto legal.
   */
  _buildHierarchyAtOffset(text, targetIndex) {
    const slice = text.slice(0, targetIndex);
    const lines = slice.split('\n');
    let libro = '';
    let titulo = '';
    let capitulo = '';
    let seccion = '';

    for (const rawLine of lines) {
      const line = rawLine.replace(/^#{1,4}\s+/, '').replace(/\*\*/g, '').trim();
      if (!line || line.length > 140) continue;
      if (/^LIBRO\s+(?:[IVXLC]+|\d+|PRIMERO|SEGUNDO|TERCERO|CUARTO|QUINTO)/i.test(line)) {
        libro = line;
        titulo = '';
        capitulo = '';
        seccion = '';
      } else if (/^T[IÍ]TULO\s+(?:[IVXLC]+|\d+|PRELIMINAR|PRIMERO|SEGUNDO|TERCERO|CUARTO|QUINTO)/i.test(line)) {
        titulo = line;
        capitulo = '';
        seccion = '';
      } else if (/^CAP[IÍ]TULO\s+(?:[IVXLC]+|\d+)/i.test(line)) {
        capitulo = line;
        seccion = '';
      } else if (/^SECCI[OÓ]N\s+(?:[IVXLC]+|\d+)/i.test(line)) {
        seccion = line;
      }
    }

    return [libro, titulo, capitulo, seccion].filter(Boolean).join(' > ');
  }

  /**
   * Divide el texto legal en fragmentos por artículos mediante Regex (plantilla jerárquica "Laws");
   * si no hay artículos y el texto es extenso, segmenta por encabezados Markdown y párrafos.
   * @param {string} rawText
   * @returns {Array<{ articleNumber: string, text: string, index: number }>}
   */
  extractArticles(rawText) {
    const text = this.sanitizeText(rawText);
    const articleRegex = /(?:^|\n)\s*(?:Art[ií]culo|Art\.|ART[IÍ]CULO|ART\.)\s*(\d+[a-zA-Zº°\.-]*)[.:\s-]?/g;

    const chunks = [];
    let match;
    const matches = [];

    while ((match = articleRegex.exec(text)) !== null) {
      matches.push({
        articleNumber: `Art. ${match[1].replace(/[.:-]+$/g, '').replace(/[.:]/g, '').trim()}`,
        startIndex: match.index
      });
    }

    if (matches.length === 0) {
      if (text.length <= 1600) {
        return [{ articleNumber: 'Cuerpo Principal', text, index: 0 }];
      }
      return this._splitBySections(text);
    }

    if (matches[0].startIndex > 0) {
      const preambleText = text.substring(0, matches[0].startIndex).trim();
      if (preambleText.length > 20) {
        chunks.push({
          articleNumber: 'Preámbulo / Vistos',
          text: preambleText,
          index: 0
        });
      }
    }

    for (let i = 0; i < matches.length; i++) {
      const current = matches[i];
      const next = matches[i + 1];
      const rawChunkText = next
        ? text.substring(current.startIndex, next.startIndex).trim()
        : text.substring(current.startIndex).trim();

      const hierarchy = this._buildHierarchyAtOffset(text, current.startIndex);
      const chunkText = hierarchy && !rawChunkText.startsWith(`[${hierarchy}]`)
        ? `[${hierarchy}]\n${rawChunkText}`
        : rawChunkText;

      if (chunkText.length <= 3200) {
        chunks.push({
          articleNumber: current.articleNumber,
          text: chunkText,
          index: chunks.length
        });
      } else {
        const subChunks = this._splitLongText(chunkText, 1800, 150);
        subChunks.forEach((sc, idx) => {
          chunks.push({
            articleNumber: idx === 0 ? current.articleNumber : `${current.articleNumber} (p.${idx + 1})`,
            text: sc,
            index: chunks.length
          });
        });
      }
    }

    return chunks;
  }

  _splitBySections(text) {
    const sections = text.split(/(?=\n#{2,3}\s+)/);
    const chunks = [];
    for (const section of sections) {
      const trimmed = section.trim();
      if (!trimmed || trimmed.length < 20) continue;
      const headingMatch = trimmed.match(/^#{2,3}\s+([^\n]+)/);
      const label = headingMatch ? headingMatch[1].trim().slice(0, 48) : `Sección ${chunks.length + 1}`;
      if (trimmed.length <= 1800) {
        chunks.push({ articleNumber: label, text: trimmed, index: chunks.length });
      } else {
        const sub = this._splitLongText(trimmed, 1500, 150);
        sub.forEach((part, idx) => {
          chunks.push({
            articleNumber: idx === 0 ? label : `${label} (${idx + 1})`.slice(0, 50),
            text: part,
            index: chunks.length
          });
        });
      }
    }
    return chunks.length > 0 ? chunks : [{ articleNumber: 'Cuerpo Principal', text, index: 0 }];
  }

  _splitLongText(text, maxLen = 1600, overlap = 150) {
    const parts = [];
    let start = 0;
    while (start < text.length) {
      let end = Math.min(start + maxLen, text.length);
      if (end < text.length) {
        const lastBreak = text.lastIndexOf('\n', end);
        const lastDot = text.lastIndexOf('. ', end);
        const splitAt = Math.max(lastBreak, lastDot);
        if (splitAt > start + maxLen * 0.5) {
          end = splitAt + 1;
        }
      }
      const slice = text.slice(start, end).trim();
      if (slice) parts.push(slice);
      if (end >= text.length) break;
      start = Math.max(end - overlap, start + 1);
    }
    return parts;
  }

  /**
   * Detecta vínculos jurídicos explícitos (derogaciones, modificaciones, reglamentaciones y citas)
   * @param {string} text
   * @param {string} [sourceIdentifier]
   * @returns {Array<{ type: string, targetIdentifier: string, targetTipo: string, targetNumero: string }>}
   */
  extractLegalRelations(text, sourceIdentifier = '') {
    const relations = [];
    const seen = new Set();
    const srcNorm = String(sourceIdentifier || '').toUpperCase();

    const addRel = (type, targetTipo, targetNumero, targetAnio = '') => {
      const cleanNum = String(targetNumero || '').replace(/\./g, '').trim();
      if (!cleanNum) return;
      let cleanYear = targetAnio ? String(targetAnio).trim() : '';
      if (cleanYear.length === 2) {
        cleanYear = parseInt(cleanYear, 10) > 40 ? `19${cleanYear}` : `20${cleanYear}`;
      }
      const targetIdentifier = cleanYear ? `${targetTipo}_${cleanNum}_${cleanYear}` : `${targetTipo}_${cleanNum}`;
      if (srcNorm && (targetIdentifier === srcNorm || srcNorm.startsWith(`${targetTipo}_${cleanNum}_`))) {
        return;
      }
      const key = `${type}:${targetIdentifier}`;
      if (seen.has(key)) return;
      seen.add(key);
      relations.push({ type, targetIdentifier, targetTipo, targetNumero: cleanNum });
    };

    const src = String(text || '');

    // Patrón: Derogación expresa (si afecta solo a un artículo/inciso/numeral, clasificar como MODIFICA)
    const derogaRegex = /(?:der[oó]g(?:ase|anse|a|an)?|queda[n]?\s+derogad[ao]s?)\s+((?:el|los|la|las)\s+(?:art[ií]culos?|arts?\.?|incisos?|numerales?)\s+[^.\n;]{0,60}?\bde\s+la\s+|la\s+)?(Ley|Decreto|Acuerdo|Constituci[oó]n)?\s*(?:N[°º.]?\s*)?(\d+)(?:\/(\d{2,4}))?/gi;
    let match;
    while ((match = derogaRegex.exec(src)) !== null) {
      const qualifier = (match[1] || '').toLowerCase();
      const targetTipo = (match[2] || 'LEY').toUpperCase();
      if (targetTipo.startsWith('CONSTITUCI')) continue;
      const isPartialRepeal = /(?:art[ií]culo|art\.|inciso|numeral)/i.test(qualifier);
      addRel(isPartialRepeal ? 'MODIFICA' : 'DEROGA', targetTipo, match[3], match[4]);
    }

    // Patrón: Modificación de normativas o artículos
    const modificaRegex = /(?:modif[ií]c(?:ase|anse|a|an)?)\s+(?:el\s+art[íi]culo\s+\d+\s+de\s+la\s+)?(?:la\s+|el\s+)?(Ley|Decreto)?\s*(?:N[°º.]?\s*)?(\d+)(?:\/(\d{2,4}))?/gi;
    while ((match = modificaRegex.exec(src)) !== null) {
      addRel('MODIFICA', (match[1] || 'LEY').toUpperCase(), match[2], match[3]);
    }

    // Patrón: Reglamentación de leyes
    const reglamentaRegex = /(?:reglament(?:ase|a|an)?)\s+(?:la\s+)?(Ley)?\s*(?:N[°º.]?\s*)?(\d+)(?:\/(\d{2,4}))?/gi;
    while ((match = reglamentaRegex.exec(src)) !== null) {
      addRel('REGLAMENTA', (match[1] || 'LEY').toUpperCase(), match[2], match[3]);
    }

    // Solo extrae citas explícitas cuando se procesa con sourceIdentifier (ingesta documental)
    if (sourceIdentifier) {
      const citaRegex = /\b(Ley|Decreto)\s*N[°º.]?\s*(\d{2,5})\s*\/\s*(\d{4})\b/gi;
      let citaCount = 0;
      while ((match = citaRegex.exec(src)) !== null && citaCount < 25) {
        addRel('CITA', match[1].toUpperCase(), match[2], match[3]);
        citaCount++;
      }
    }

    return relations;
  }
}

module.exports = new LegalNormalizer();
