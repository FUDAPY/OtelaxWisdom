try {
  require('dotenv').config();
} catch {
  if (typeof process.loadEnvFile === 'function') {
    try { process.loadEnvFile(); } catch {}
  }
}

module.exports = {
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '3000', 10),
  apiPrefix: process.env.API_PREFIX || '/api/v1',
  auth: {
    jwtSecret: process.env.JWT_SECRET || 'CHANGE_ME_STRONG_JWT_SECRET',
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
    adminEmail: process.env.ADMIN_EMAIL || '',
    adminInitialPassword: process.env.ADMIN_INITIAL_PASSWORD || '',
    adminName: process.env.ADMIN_NAME || 'Admin User'
  },
  postgres: {
    host: process.env.POSTGRES_HOST || 'localhost',
    port: parseInt(process.env.POSTGRES_PORT || '5432', 10),
    user: process.env.POSTGRES_USER || 'otelax_admin',
    password: process.env.POSTGRES_PASSWORD || '',
    database: process.env.POSTGRES_DB || 'otelax_wisdom'
  },
  neo4j: {
    uri: process.env.NEO4J_URI || 'bolt://localhost:7687',
    user: process.env.NEO4J_USER || 'neo4j',
    password: process.env.NEO4J_PASSWORD || ''
  },
  ai: {
    provider: process.env.AI_PROVIDER || 'freellmapi',
    freellmBaseUrl: (process.env.FREELLMAPI_BASE_URL || 'http://127.0.0.1:3001/v1').replace(/\/+$/, ''),
    freellmApiKey: process.env.FREELLMAPI_API_KEY || '',
    freellmModel: process.env.FREELLMAPI_MODEL || 'auto',
    embeddingProvider: process.env.EMBEDDING_PROVIDER || 'ollama',
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434',
    embeddingModel: process.env.EMBEDDING_MODEL || 'nomic-embed-text',
    embeddingDimensions: 768,
    openaiApiKey: process.env.OPENAI_API_KEY || ''
  },
  sync: {
    zettiRepoOwner: process.env.ZETTI_REPO_OWNER || 'FUDAPY',
    zettiRepoName: process.env.ZETTI_REPO_NAME || 'LESGILACION_PARAGUAYA_ZETTI',
    zettiRepoBranch: process.env.ZETTI_REPO_BRANCH || 'main',
    githubToken: process.env.GITHUB_TOKEN || '',
    autoSyncOnStart: process.env.AUTO_SYNC_ON_START !== 'false',
    syncIntervalHours: parseInt(process.env.SYNC_INTERVAL_HOURS || '24', 10)
  }
};
