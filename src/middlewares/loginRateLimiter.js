let rateLimit;
try {
  rateLimit = require('express-rate-limit');
} catch {
  rateLimit = null;
}

// Fallback en memoria si express-rate-limit no está instalado en el host local
const loginAttempts = new Map();

function customLoginRateLimiter(req, res, next) {
  const ip = req.ip || req.connection?.remoteAddress || '127.0.0.1';
  const now = Date.now();
  const windowMs = 60 * 1000; // 1 minuto
  const maxAttempts = 6;

  const userAttempts = loginAttempts.get(ip) || [];
  const validAttempts = userAttempts.filter(timestamp => now - timestamp < windowMs);

  if (validAttempts.length >= maxAttempts) {
    return res.status(429).json({
      error: 'Too Many Requests',
      message: 'Demasiados intentos fallidos de inicio de sesión. Por favor espere 1 minuto.'
    });
  }

  validAttempts.push(now);
  loginAttempts.set(ip, validAttempts);

  // Limpieza periódica de memoria
  if (loginAttempts.size > 1000) {
    loginAttempts.clear();
  }

  next();
}

const loginRateLimiter = rateLimit
  ? rateLimit({
      windowMs: 60 * 1000,
      max: 6,
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        error: 'Too Many Requests',
        message: 'Demasiados intentos de inicio de sesión. Por favor espere 1 minuto.'
      }
    })
  : customLoginRateLimiter;

module.exports = loginRateLimiter;
