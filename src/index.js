const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const config = require('./config/env');
const routes = require('./routes');
const { initializeSchemas } = require('./db/initSchema');
const { seedInitialAdmin } = require('./db/seedAdmin');
const knowledgeSyncService = require('./services/knowledgeSyncService');
const { pool } = require('./config/postgres');
const { close: closeNeo4j } = require('./config/neo4j');
const { requireAuth, parseCookies } = require('./middlewares/authMiddleware');
const { verifyToken } = require('./utils/cryptoAuth');
const { renderLoginView } = require('./views/loginView');
const { renderDashboardView } = require('./views/dashboardView');

const app = express();
app.set('trust proxy', 1);

// Middlewares de seguridad con soporte para scripts CDN del dashboard y canvas
app.use(helmet({
  contentSecurityPolicy: false // Permite scripts de visualización CDN y canvas sin bloqueos
}));
app.use(cors({
  origin: true,
  credentials: true
}));

// Cookie parser manual / integrado
app.use((req, res, next) => {
  req.cookies = parseCookies(req.headers.cookie);
  next();
});

app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

if (config.env !== 'test') {
  app.use(morgan('combined'));
}

// ==========================================
// Vistas Web (Frontend Integrado)
// ==========================================

// Pantalla de Login Institucional
app.get('/login', (req, res) => {
  const token = req.cookies?.token;
  if (token && verifyToken(token)) {
    return res.redirect('/');
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(renderLoginView());
});

// Dashboard Principal Protegido con Redirección Obligatoria
app.get('/', requireAuth, (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(renderDashboardView());
});

// ==========================================
// Rutas de API (/api y /api/v1)
// ==========================================
app.use('/api', routes);
if (config.apiPrefix !== '/api') {
  app.use(config.apiPrefix, routes);
}

// Manejo centralizado de 404
app.use((req, res) => {
  if (req.path.startsWith('/api') || req.headers.accept?.includes('application/json')) {
    return res.status(404).json({ error: 'Not Found', message: `Ruta ${req.originalUrl} no encontrada.` });
  }
  return res.redirect('/');
});

// ==========================================
// Arranque y Cierre Limpio
// ==========================================
let server;

const startServer = async () => {
  try {
    // 1. Inicialización preventiva de esquemas en PostgreSQL y Neo4j
    await initializeSchemas();
    console.log('[OtelaxWisdom] Esquemas de PostgreSQL y Neo4j verificados.');

    // 2. Ejecución de seed automático idempotente del administrador
    await seedInitialAdmin();

    server = app.listen(config.port, () => {
      console.log(`[OtelaxWisdom] Servidor escuchando en puerto ${config.port} (${config.env})`);
      console.log(`[OtelaxWisdom] Endpoint RAG activo en ${config.apiPrefix}/search`);
      console.log(`[OtelaxWisdom] Endpoint Graph activo en ${config.apiPrefix}/graph`);
      console.log(`[OtelaxWisdom] Endpoint AI Health activo en /api/health/ai`);
      console.log(`[OtelaxWisdom] Interfaz Web activa en http://localhost:${config.port}/`);
      knowledgeSyncService.startScheduler();
    });
  } catch (error) {
    console.error('[OtelaxWisdom] Error durante la inicialización:', error.message);
    process.exit(1);
  }
};

const gracefulShutdown = async (signal) => {
  console.log(`[OtelaxWisdom] Señal ${signal} recibida. Cerrando recursos...`);
  knowledgeSyncService.stopScheduler();
  if (server) {
    server.close(async () => {
      await pool.end();
      await closeNeo4j();
      console.log('[OtelaxWisdom] Conexiones finalizadas limpiamente.');
      process.exit(0);
    });
  } else {
    process.exit(0);
  }
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

if (require.main === module) {
  startServer();
}

module.exports = app;
