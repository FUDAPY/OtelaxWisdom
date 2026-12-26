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
   * Auditor determinista anti-alucinaciones: verifica que todas las citas [k],
   * números de leyes/decretos/acordadas y números de artículos mencionados en la respuesta
   * existan literalmente en los fragmentos recuperados.
   * @param {string} answerText
   * @param {Array<Object>} structuredResults
   * @returns {{ verificado: boolean, estado: string, citasInvalidas: number[], normasNoVerificadas: string[], articulosNoVerificados: string[] }}
   */
  verifyGroundedResponse(answerText, structuredResults = []) {
    const text = String(answerText || '');
    const results = Array.isArray(structuredResults) ? structuredResults : [];

    // Construye el corpus verificable a partir de los fragmentos recuperados
    const corpus = results.map(r => [
      r.normativa?.identificador || '',
      r.normativa?.tipo || '',
      r.normativa?.numero || '',
      r.normativa?.anio || '',
      r.normativa?.titulo || '',
      r.normativa?.vigenciaDetalle || '',
      r.articulo || '',
      r.texto || ''
    ].join(' ')).join(' \n ');

    // 1. Verificar índices de citas entre corchetes [1], [2]...
    const citasInvalidasSet = new Set();
    const bracketRegex = /\[(\d+)\]/g;
    let m;
    while ((m = bracketRegex.exec(text)) !== null) {
      const idx = parseInt(m[1], 10);
      if (idx < 1 || idx > results.length) {
        citasInvalidasSet.add(idx);
      }
    }

    // 2. Extraer números de normas/leyes/decretos/acordadas/sentencias presentes en el corpus
    const corpusNormNumbers = new Set();
    const normNumInCorpusRegex = /(?:Ley|Decreto|Acordada|Resoluci[oó]n|Acuerdo(?:\s+y\s+Sentencia)?|A\.?\s*I\.?|S\.?\s*D\.?)\s*(?:N[°º.]?\s*)?(\d+(?:\.\d+)?)/gi;
    while ((m = normNumInCorpusRegex.exec(corpus)) !== null) {
      corpusNormNumbers.add(m[1].replace(/\./g, ''));
    }
    for (const r of results) {
      if (r.normativa?.numero) {
        corpusNormNumbers.add(String(r.normativa.numero).replace(/\./g, ''));
      }
    }

    const normasNoVerificadasSet = new Set();
    const normMentionRegex = /\b(Ley|Decreto|Acordada|Resoluci[oó]n|Acuerdo\s+y\s+Sentencia)\s*(?:N[°º.]?\s*)?(\d+(?:\.\d+)?)/gi;
    while ((m = normMentionRegex.exec(text)) !== null) {
      const rawNum = m[2].replace(/\./g, '');
      // Ignorar años sueltos de 4 dígitos si por regex coincidiera
      if (!corpusNormNumbers.has(rawNum)) {
        normasNoVerificadasSet.add(`${m[1]} N° ${m[2]}`);
      }
    }

    // 3. Extraer números de artículos presentes en el corpus
    const corpusArtNumbers = new Set();
    const artInCorpusRegex = /(?:Art[ií]culos?|Arts?\.?)\s*(\d+[a-zA-Z]?)/gi;
    while ((m = artInCorpusRegex.exec(corpus)) !== null) {
      corpusArtNumbers.add(m[1].toLowerCase());
    }
    // Capturar rangos simples en corpus (ej: "1–5" o "1-5" o "arts. 715, 725 y 782")
    const artListRegex = /arts?\.?\s*(\d+)(?:\s*,\s*(\d+))*(?:\s+y\s+(\d+))?/gi;
    while ((m = artListRegex.exec(corpus)) !== null) {
      const fullSlice = m[0];
      const innerNums = fullSlice.match(/\d+/g) || [];
      for (const n of innerNums) corpusArtNumbers.add(n.toLowerCase());
    }

    const articulosNoVerificadosSet = new Set();
    const artMentionRegex = /\b(?:Art[ií]culo|Art\.)\s*(\d+[a-zA-Z]?)\b/gi;
    while ((m = artMentionRegex.exec(text)) !== null) {
      const artNum = m[1].toLowerCase();
      if (!corpusArtNumbers.has(artNum)) {
        articulosNoVerificadosSet.add(`Art. ${m[1]}`);
      }
    }

    const citasInvalidas = Array.from(citasInvalidasSet).sort((a, b) => a - b);
    const normasNoVerificadas = Array.from(normasNoVerificadasSet);
    const articulosNoVerificados = Array.from(articulosNoVerificadosSet);
    const verificado =
      citasInvalidas.length === 0 &&
      normasNoVerificadas.length === 0 &&
      articulosNoVerificados.length === 0;

    return {
      verificado,
      estado: verificado ? 'VERIFICADO' : 'CON_OBSERVACIONES',
      citasInvalidas,
      normasNoVerificadas,
      articulosNoVerificados
    };
  }

  /**
   * Limita la cantidad de fragmentos de una misma normativa cuando hay otras relevantes
   */
  _applyDiversityCap(candidates, limit, maxPerNorm = 2) {
    const selected = [];
    const overflow = [];
    const counts = new Map();

    for (const item of candidates) {
      if (selected.length >= limit) break;
      const normKey = item.identificador || item.normativa_id;
      const count = counts.get(normKey) || 0;
      if (count < maxPerNorm) {
        selected.push(item);
        counts.set(normKey, count + 1);
      } else {
        overflow.push(item);
      }
    }

    for (const item of overflow) {
      if (selected.length >= limit) break;
      selected.push(item);
    }
    return selected;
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
            content: 'Eres un experto en derecho paraguayo. Reescribe la consulta del usuario en una cadena breve de términos jurídicos clave, sinónimos legales y números de ley/artículo relevantes mencionados en la consulta (máximo 18 palabras, sin explicaciones, sin comillas).'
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
   * Etapa 2 (NVIDIA RAG): Recuperación híbrida (Exacto Art/Ley + FTS español + Trigramas + Vector opcional) + RRF
   */
  async hybridRetrieve({ originalQuery, rewrittenQuery, fuero = '', poolSize = 20 }) {
    const cleanFuero = String(fuero || '').trim().toUpperCase();
    const fueroFilterSql = cleanFuero ? `AND UPPER(COALESCE(n.fuero, 'GENERAL')) = $3` : '';
    const expandedSearch = `${originalQuery} ${rewrittenQuery}`.trim();

    // 2.0 Canal de coincidencia exacta para números explícitos de artículo o ley
    let exactRows = [];
    try {
      const artMatch = originalQuery.match(/\b(?:art[ií]culo|art\.?)\s*(\d+[a-zA-Z]?)\b/i);
      const lawMatch = originalQuery.match(/\b(?:ley|decreto|acordada)\s*(?:n[°º.]?\s*)?(\d+)\b/i);
      const conditions = [];
      const params = [];
      if (artMatch) {
        params.push(`%${artMatch[1]}%`);
        conditions.push(`(c.articulo_numero ILIKE $${params.length} OR c.texto ILIKE $${params.length})`);
      }
      if (lawMatch) {
        params.push(lawMatch[1]);
        conditions.push(`n.numero = $${params.length}`);
      }
      if (conditions.length > 0) {
        params.push(poolSize);
        let fueroCond = '';
        if (cleanFuero) {
          params.push(cleanFuero);
          fueroCond = `AND UPPER(COALESCE(n.fuero, 'GENERAL')) = $${params.length}`;
        }
        const exactSql = `
          SELECT
            c.id AS chunk_id,
            c.articulo_numero,
            c.texto,
            1.0 AS raw_score,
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
          WHERE (${conditions.join(' AND ')})
          ${fueroCond}
          ORDER BY CASE WHEN c.articulo_numero ILIKE 'Art.%' THEN 0 ELSE 1 END, c.chunk_index ASC
          LIMIT $${cleanFuero ? params.length - 1 : params.length};
        `;
        const exactRes = await query(exactSql, params);
        exactRows = exactRes.rows;
      }
    } catch (exactErr) {
      console.warn('[RagService] Aviso en exact-match:', exactErr.message);
    }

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

    // 2B. Búsqueda por trigramas + coincidencias exactas de texto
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

    const fused = this.computeRrfScores([exactRows, ftsRows, trgmRows, vectorRows], 60);

    // Impulso jerárquico: cuando la consulta menciona Constitución o constitucional, priorizar Constitución Nacional
    if (/constituc/i.test(originalQuery)) {
      for (const item of fused) {
        if (item.tipo === 'CONSTITUCION' || /constituci[oó]n/i.test(item.titulo || '')) {
          item.rrf_score *= 1.35;
        }
      }
      fused.sort((a, b) => b.rrf_score - a.rrf_score);
    }

    return {
      candidates: fused.slice(0, poolSize),
      channelsUsed: {
        exact: exactRows.length,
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
            content: `Eres un reranker jurídico. Dada una consulta y una lista de fragmentos numerados, devuelve EXCLUSIVAMENTE un array JSON de índices ordenados de mayor a menor relevancia jurídica (máximo ${candidates.length} elementos). Ejemplo: [2,0,4,1]. Sin texto adicional.`
          },
          {
            role: 'user',
            content: `Consulta: ${queryText}\n\nFragmentos:\n${compactList}`
          }
        ]
      });

      const match = String(res.content || '').match(/\[[\d,\s]+\]/);
      if (!match) return { ranked: candidates, reranked: false };

      const indices = JSON.parse(match[0]);
      if (!Array.isArray(indices) || indices.length === 0) {
        return { ranked: candidates, reranked: false };
      }

      const ordered = [];
      const used = new Set();
      for (const idx of indices) {
        if (Number.isInteger(idx) && idx >= 0 && idx < candidates.length && !used.has(idx)) {
          used.add(idx);
          ordered.push(candidates[idx]);
        }
      }
      for (let i = 0; i < candidates.length; i++) {
        if (!used.has(i)) ordered.push(candidates[i]);
      }
      return { ranked: ordered, reranked: true };
    } catch {
      return { ranked: candidates, reranked: false };
    }
  }

  /**
   * Etapa 5 (NVIDIA RAG): Síntesis forense estrictamente fundamentada (temperature: 0)
   */
  async synthesizeAnswer(queryText, structuredResults) {
    if (structuredResults.length === 0) {
      return { answer: null, modelUsed: null };
    }

    const contextBlock = structuredResults.map((item, idx) => {
      const alerta = item.redJuridica?.alertaDerogacion
        ? ` [ALERTA: NORMA DEROGADA${item.redJuridica.derogadaPor?.length ? ' por ' + item.redJuridica.derogadaPor.join(', ') : ''}]`
        : '';
      return `[${idx + 1}] ${item.normativa.titulo} (${item.normativa.identificador}, Fuero: ${item.normativa.fuero}, Estado: ${item.normativa.estadoVigencia})${alerta} — ${item.articulo}\n${String(item.texto || '').slice(0, 1400)}`;
    }).join('\n\n');

    try {
      const res = await freeLlmService.chatCompletion({
        model: 'auto',
        temperature: 0,
        maxTokens: 750,
        timeoutMs: 18000,
        messages: [
          {
            role: 'system',
            content:
              'Eres un auditor jurídico forense especializado en legislación de la República del Paraguay. ' +
              'REGLAS ESTRICTAS CONTRA ALUCINACIONES:\n' +
              '1. Usa ÚNICAMENTE los hechos, artículos, leyes, decretos, acordadas y sentencias que aparecen literalmente en el contexto [1]..[N].\n' +
              '2. PROHIBIDO citar números de artículos, leyes, decretos, fechas o montos que no figuren de forma literal en los fragmentos.\n' +
              '3. Respalda cada afirmación jurídica con su cita exacta entre corchetes ([1], [2], etc.).\n' +
              '4. Si el contexto NO contiene la información o el artículo solicitado, responde explícitamente: "No consta en los fragmentos oficiales recuperados en la base de datos".\n' +
              '5. Si una norma figura como DEROGADA o MODIFICADA, adviértelo de forma expresa.\n' +
              '6. Responde en español, de forma concisa, precisa y verificable.'
          },
          {
            role: 'user',
            content: `Consulta jurídica: ${queryText}\n\nFragmentos oficiales verificables:\n${contextBlock}`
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
   * Pipeline completo estilo NVIDIA RAG + Auditor Determinista de Citas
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
      poolSize: Math.max(20, safeLimit * 4)
    });

    if (candidates.length === 0) {
      return {
        query: cleanQuery,
        rewrittenQuery,
        totalResultados: 0,
        respuestaForense: 'No se encontraron concordancias en la base jurídica indexada. Verifica que la sincronización de fuentes haya concluido.',
        modelUsed: null,
        verificacionForense: null,
        resultados: [],
        pipeline: { channelsUsed, reranked: false }
      };
    }

    // 3. Reranking contextual + diversidad por normativa (máx 2 fragmentos por norma si hay variedad)
    const { ranked: rerankedPool, reranked } = await this.rerankCandidates(cleanQuery, candidates, safeLimit);
    const selected = this._applyDiversityCap(rerankedPool, safeLimit, 2);

    // 4. Enriquecimiento con grafo de vigencia Neo4j
    const uniqueIdentifiers = [...new Set(selected.map(m => m.identificador))];
    const graphMap = await this.enrichWithGraph(uniqueIdentifiers);

    const maxRrf = Math.max(...selected.map(r => r.rrf_score || 0.0001), 0.0001);
    const structuredResults = selected.map(match => {
      const graphData = graphMap.get(match.identificador) || {
        estadoGrafo: match.estado_registro,
        derogadaPor: [],
        derogaA: [],
        modificadaPor: [],
        modificaA: [],
        reglamentaA: [],
        citaA: []
      };

      // La fuente autoritativa de vigencia es PostgreSQL (frontmatter oficial); el grafo solo aporta contexto
      const estaDerogada = match.tipo !== 'CONSTITUCION' && match.estado_registro === 'DEROGADA';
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

    // 5. Síntesis forense con temperatura 0 + auditoría determinista de citas
    let respuestaForense = null;
    let modelUsed = null;
    let verificacionForense = null;
    if (includeSynthesis) {
      const synthesis = await this.synthesizeAnswer(cleanQuery, structuredResults);
      respuestaForense = synthesis.answer;
      modelUsed = synthesis.modelUsed;
      if (respuestaForense) {
        verificacionForense = this.verifyGroundedResponse(respuestaForense, structuredResults);
      }
    }

    return {
      query: cleanQuery,
      rewrittenQuery,
      totalResultados: structuredResults.length,
      respuestaForense,
      modelUsed,
      verificacionForense,
      resultados: structuredResults,
      pipeline: { channelsUsed, reranked }
    };
  }
}

module.exports = new RagService();
