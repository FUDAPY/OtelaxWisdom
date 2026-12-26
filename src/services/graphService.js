const { query } = require('../config/postgres');
const { getSession } = require('../config/neo4j');

class GraphService {
  /**
   * Obtiene el subgrafo jurídico real desde Neo4j (con fallback a PostgreSQL si Neo4j está vacío o caído)
   * @param {Object} params
   * @param {string} [params.fuero] Filtro opcional por fuero jurídico
   * @param {number} [params.limit=250] Límite máximo de nodos
   * @returns {Promise<Object>}
   */
  async getGraphData({ fuero = '', limit = 250 } = {}) {
    const cleanFuero = String(fuero || '').trim().toUpperCase();
    const maxNodes = Math.min(Math.max(parseInt(limit, 10) || 250, 10), 600);

    let nodes = [];
    let links = [];
    let fueros = [];
    let source = 'neo4j';

    try {
      const fueroRes = await query(`SELECT DISTINCT COALESCE(fuero, 'GENERAL') AS fuero FROM normativas ORDER BY fuero ASC;`);
      fueros = fueroRes.rows.map(r => r.fuero).filter(Boolean);
    } catch {}

    const session = getSession();
    try {
      const cypherNodes = cleanFuero
        ? `
          MATCH (n:Normativa)
          WHERE toUpper(coalesce(n.fuero, 'GENERAL')) = $fuero
          RETURN n
          ORDER BY coalesce(n.chunks_count, 0) DESC, n.anio DESC
          LIMIT toInteger($limit)
        `
        : `
          MATCH (n:Normativa)
          RETURN n
          ORDER BY coalesce(n.chunks_count, 0) DESC, n.anio DESC
          LIMIT toInteger($limit)
        `;

      const nodesRes = await session.run(cypherNodes, { fuero: cleanFuero, limit: maxNodes });
      const nodeMap = new Map();

      for (const record of nodesRes.records) {
        const props = record.get('n').properties || {};
        const id = props.identificador;
        if (!id) continue;
        const tipo = props.tipo || 'NORMATIVA';
        const numero = props.numero || '';
        const anio = props.anio?.toNumber ? props.anio.toNumber() : (props.anio || '');
        const label = numero && anio ? `${tipo} ${numero}/${String(anio).slice(-2)}` : (props.titulo || id).slice(0, 22);

        nodeMap.set(id, {
          id,
          label,
          tipo,
          numero: String(numero),
          anio: anio ? Number(anio) : null,
          titulo: props.titulo || id,
          fuente: props.fuente || '',
          fuero: props.fuero || 'GENERAL',
          urlFuente: props.url_fuente || '',
          vigenciaDetalle: props.vigencia_detalle || '',
          estado: props.estado || 'VIGENTE',
          chunksCount: props.chunks_count?.toNumber ? props.chunks_count.toNumber() : (Number(props.chunks_count) || 0)
        });
      }

      nodes = Array.from(nodeMap.values());

      if (nodes.length > 0) {
        const ids = nodes.map(n => n.id);
        const relRes = await session.run(
          `
          MATCH (a:Normativa)-[r:DEROGA|MODIFICA|REGLAMENTA|CITA]->(b:Normativa)
          WHERE a.identificador IN $ids AND b.identificador IN $ids
          RETURN a.identificador AS source, b.identificador AS target, type(r) AS label
          LIMIT 1000
          `,
          { ids }
        );

        links = relRes.records.map(rec => ({
          source: rec.get('source'),
          target: rec.get('target'),
          label: rec.get('label')
        }));

        if (fueros.length === 0) {
          fueros = [...new Set(nodes.map(n => n.fuero).filter(Boolean))].sort();
        }
      }
    } catch (neoErr) {
      console.warn('[GraphService] Fallback a PostgreSQL por aviso en Neo4j:', neoErr.message);
      source = 'postgres';
    } finally {
      await session.close();
    }

    // Fallback: si Neo4j no devolvió nodos pero PostgreSQL sí tiene normativas
    if (nodes.length === 0) {
      try {
        const sql = cleanFuero
          ? `SELECT identificador, tipo, numero, anio, titulo, fuente, COALESCE(fuero, 'GENERAL') AS fuero, url_fuente, vigencia_detalle, estado FROM normativas WHERE UPPER(COALESCE(fuero, 'GENERAL')) = $1 ORDER BY updated_at DESC LIMIT $2;`
          : `SELECT identificador, tipo, numero, anio, titulo, fuente, COALESCE(fuero, 'GENERAL') AS fuero, url_fuente, vigencia_detalle, estado FROM normativas ORDER BY updated_at DESC LIMIT $1;`;
        const params = cleanFuero ? [cleanFuero, maxNodes] : [maxNodes];
        const pgRes = await query(sql, params);

        if (pgRes.rows.length > 0) {
          source = 'postgres';
          nodes = pgRes.rows.map(r => ({
            id: r.identificador,
            label: `${r.tipo} ${r.numero}/${String(r.anio).slice(-2)}`,
            tipo: r.tipo,
            numero: r.numero,
            anio: r.anio,
            titulo: r.titulo,
            fuente: r.fuente,
            fuero: r.fuero,
            urlFuente: r.url_fuente || '',
            vigenciaDetalle: r.vigencia_detalle || '',
            estado: r.estado || 'VIGENTE'
          }));
        }
      } catch {}
    }

    return {
      source,
      fueros,
      stats: {
        totalNodes: nodes.length,
        totalLinks: links.length,
        fueroFilter: cleanFuero || 'TODOS'
      },
      nodes,
      links
    };
  }
}

module.exports = new GraphService();
