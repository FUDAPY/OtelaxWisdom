const { verifyToken } = require('../utils/cryptoAuth');

/**
 * Parsea cookies desde los encabezados HTTP sin depender de paquetes externos
 * @param {string} cookieHeader 
 * @returns {Object}
 */
function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  cookieHeader.split(';').forEach(pair => {
    const parts = pair.split('=');
    if (parts.length >= 2) {
      const key = parts[0].trim();
      const val = parts.slice(1).join('=').trim();
      cookies[key] = decodeURIComponent(val);
    }
  });
  return cookies;
}

/**
 * Determina si la petición corresponde a un endpoint de API o espera JSON
 * @param {Object} req
 * @returns {boolean}
 */
function isApiRequest(req) {
  return (
    (req.originalUrl || '').startsWith('/api') ||
    (req.baseUrl || '').startsWith('/api') ||
    (req.path || '').startsWith('/api') ||
    Boolean(req.headers?.accept?.includes('application/json'))
  );
}

/**
 * Middleware para requerir autenticación JWT obligatoria
 */
function requireAuth(req, res, next) {
  let token = null;

  // 1. Cabecera Authorization: Bearer <token>
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7).trim();
  }

  // 2. Cookie HttpOnly "token"
  if (!token) {
    const cookies = req.cookies || parseCookies(req.headers.cookie);
    if (cookies.token) {
      token = cookies.token;
    }
  }

  // 3. Cabecera alternativa x-access-token
  if (!token && req.headers['x-access-token']) {
    token = req.headers['x-access-token'];
  }

  if (!token) {
    if (isApiRequest(req)) {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Acceso no autorizado. Inicie sesión para acceder a este recurso.'
      });
    }
    return res.redirect('/login');
  }

  const user = verifyToken(token);
  if (!user) {
    if (isApiRequest(req)) {
      return res.status(401).json({
        error: 'Unauthorized',
        message: 'Token de sesión inválido o expirado. Inicie sesión nuevamente.'
      });
    }
    return res.redirect('/login');
  }

  req.user = user;
  next();
}

module.exports = {
  requireAuth,
  parseCookies
};
