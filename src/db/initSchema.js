const { query } = require('../config/postgres');
const { getSession } = require('../config/neo4j');
const config = require('../config/env');

const initPostgresSchema = async () => {
  // Asegura extensiones de vectores, trigramas e identificadores únicos
  await query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp";`);
  await query(`CREATE EXTENSION IF NOT EXISTS vector;`);
  await query(`CREATE EXTENSION IF NOT EXISTS pg_trgm;`);

  // Tabla de usuarios para autenticación y control de acceso
  await query(`
    CREATE TABLE IF NOT EXISTS usuarios (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      email VARCHAR(255) UNIQUE NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      name VARCHAR(255) NOT NULL,
      role VARCHAR(50) DEFAULT 'ADMIN',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
  `);
  await query(`CREATE INDEX IF NOT EXISTS idx_usuarios_email ON usuarios(email);`);

  // Tabla cabecera de normativas legales
  await query(`
    CREATE TABLE IF NOT EXISTS normativas (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      tipo VARCHAR(50) NOT NULL,
      numero VARCHAR(50) NOT NULL,
      anio INTEGER NOT NULL,
      identificador VARCHAR(100) UNIQUE NOT NULL,
      titulo TEXT NOT NULL,
      fuente VARCHAR(50) NOT NULL,
      fecha_promulgacion DATE,
      estado VARCHAR(50) DEFAULT 'VIGENTE',
      texto_completo TEXT,
      metadata JSONB DEFAULT '{}'::jsonb,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
  `);

  // Migraciones no destructivas para metadatos jurídicos y sincronización incremental
  await query(`ALTER TABLE normativas ADD COLUMN IF NOT EXISTS fuero VARCHAR(120) DEFAULT 'GENERAL';`);
  await query(`ALTER TABLE normativas ADD COLUMN IF NOT EXISTS url_fuente TEXT;`);
  await query(`ALTER TABLE normativas ADD COLUMN IF NOT EXISTS vigencia_detalle TEXT;`);
  await query(`ALTER TABLE normativas ADD COLUMN IF NOT EXISTS content_hash VARCHAR(64);`);
  await query(`ALTER TABLE normativas ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW();`);

  // Tabla de fragmentos vectorizados e indexados para búsqueda híbrida (FTS + trigramas + vector)
  const vectorDim = config.ai.embeddingDimensions;
  await query(`
    CREATE TABLE IF NOT EXISTS chunks (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      normativa_id UUID NOT NULL REFERENCES normativas(id) ON DELETE CASCADE,
      articulo_numero VARCHAR(50),
      chunk_index INTEGER NOT NULL,
      texto TEXT NOT NULL,
      embedding vector(${vectorDim}),
      metadata JSONB DEFAULT '{}'::jsonb,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
  `);
  await query(`ALTER TABLE chunks ADD COLUMN IF NOT EXISTS search_tsv tsvector;`);

  // Tabla de historial de sincronizaciones
  await query(`
    CREATE TABLE IF NOT EXISTS sync_runs (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      source VARCHAR(60) NOT NULL,
      status VARCHAR(30) NOT NULL,
      items_processed INTEGER DEFAULT 0,
      items_ingested INTEGER DEFAULT 0,
      items_skipped INTEGER DEFAULT 0,
      error_message TEXT,
      started_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      finished_at TIMESTAMP WITH TIME ZONE
    );
  `);

  // Índices relacionales, full-text, trigramas y vectoriales HNSW
  await query(`CREATE INDEX IF NOT EXISTS idx_normativas_identificador ON normativas(identificador);`);
  await query(`CREATE INDEX IF NOT EXISTS idx_normativas_fuero ON normativas(fuero);`);
  await query(`CREATE INDEX IF NOT EXISTS idx_chunks_normativa_id ON chunks(normativa_id);`);
  await query(`CREATE INDEX IF NOT EXISTS idx_chunks_search_tsv ON chunks USING GIN (search_tsv);`);
  await query(`CREATE INDEX IF NOT EXISTS idx_chunks_texto_trgm ON chunks USING GIN (texto gin_trgm_ops);`);
  await query(`
    CREATE INDEX IF NOT EXISTS idx_chunks_embedding_hnsw 
    ON chunks USING hnsw (embedding vector_cosine_ops)
    WITH (m = 16, ef_construction = 64);
  `);
};

const initNeo4jSchema = async () => {
  const session = getSession();
  try {
    await session.run(`
      CREATE CONSTRAINT constraint_normativa_identificador IF NOT EXISTS
      FOR (n:Normativa) REQUIRE n.identificador IS UNIQUE
    `);

    await session.run(`
      CREATE CONSTRAINT constraint_fuero_nombre IF NOT EXISTS
      FOR (f:Fuero) REQUIRE f.nombre IS UNIQUE
    `);

    await session.run(`
      CREATE CONSTRAINT constraint_articulo_uid IF NOT EXISTS
      FOR (a:Articulo) REQUIRE a.uid IS UNIQUE
    `);

    await session.run(`
      CREATE INDEX index_normativa_tipo_estado IF NOT EXISTS
      FOR (n:Normativa) ON (n.tipo, n.estado)
    `);
  } finally {
    await session.close();
  }
};

const initializeSchemas = async () => {
  try {
    await initPostgresSchema();
    try {
      await initNeo4jSchema();
    } catch (neoErr) {
      console.warn('[OtelaxWisdom] Aviso inicializando esquema Neo4j:', neoErr.message);
    }
    return { success: true, message: 'Esquemas de PostgreSQL y Neo4j inicializados correctamente.' };
  } catch (error) {
    throw new Error(`Fallo en inicialización de esquemas: ${error.message}`);
  }
};

module.exports = {
  initializeSchemas,
  initPostgresSchema,
  initNeo4jSchema
};
