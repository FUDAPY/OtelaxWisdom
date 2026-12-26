const express = require('express');
const ragController = require('../controllers/ragController');
const authController = require('../controllers/authController');
const freeLlmService = require('../services/freeLlmService');
const { requireAuth } = require('../middlewares/authMiddleware');
const loginRateLimiter = require('../middlewares/loginRateLimiter');

const router = express.Router();

// ==========================================
// Rutas Públicas
// ==========================================

// Healthcheck general del sistema
router.get('/health', (req, res) => {
  res.status(200).json({
    status: 'online',
    system: 'OtelaxWisdom-Core',
    aiProvider: 'freellmapi',
    timestamp: new Date().toISOString()
  });
});

// Autenticación pública con limitador de tasa
router.post('/auth/login', loginRateLimiter, (req, res) => authController.login(req, res));
router.post('/auth/logout', (req, res) => authController.logout(req, res));

// ==========================================
// Rutas Protegidas (Requieren JWT Válido)
// ==========================================

// Perfil y cambio de credenciales
router.get('/auth/me', requireAuth, (req, res) => authController.me(req, res));
router.post('/auth/change-password', requireAuth, (req, res) => authController.changePassword(req, res));

// Healthcheck protegido del motor de Inteligencia Artificial (FreeLLMAPI)
router.get('/health/ai', requireAuth, async (req, res) => {
  const health = await freeLlmService.checkHealth();
  const statusCode = health.available ? 200 : 503;
  return res.status(statusCode).json(health);
});

// Búsqueda RAG híbrida, Grafo real Neo4j, Explorador de Artículos e Ingesta
router.post('/search', requireAuth, (req, res) => ragController.search(req, res));
router.post('/ingest', requireAuth, (req, res) => ragController.ingest(req, res));
router.post('/ingest/url', requireAuth, (req, res) => ragController.ingestUrl(req, res));
router.get('/graph', requireAuth, (req, res) => ragController.getGraph(req, res));
router.get('/normativas', requireAuth, (req, res) => ragController.listNormativas(req, res));
router.get('/normativas/:identificador/articulos', requireAuth, (req, res) => ragController.getNormativaArticulos(req, res));

// Sincronización de conocimiento jurídico y portales oficiales
router.get('/sync/status', requireAuth, (req, res) => ragController.getSyncStatus(req, res));
router.post('/sync/run', requireAuth, (req, res) => ragController.runSync(req, res));

// Endpoint de chat directo con FreeLLMAPI (soporta 'auto' y 'auto:fast')
router.post('/ai/chat', requireAuth, async (req, res) => {
  try {
    const { messages, model, temperature, maxTokens } = req.body || {};
    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: 'Bad Request', message: 'El campo "messages" es requerido y debe ser un array.' });
    }
    const response = await freeLlmService.chatCompletion({ messages, model, temperature, maxTokens });
    return res.status(200).json(response);
  } catch (err) {
    return res.status(502).json({ error: 'AI Gateway Error', message: err.message });
  }
});

module.exports = router;
