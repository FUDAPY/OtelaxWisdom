const crypto = require('node:crypto');
const config = require('../config/env');

let bcrypt;
try {
  bcrypt = require('bcryptjs');
} catch {
  bcrypt = null;
}

let jwt;
try {
  jwt = require('jsonwebtoken');
} catch {
  jwt = null;
}

/**
 * Hashea una contraseña usando bcryptjs (costo 10) o fallback criptográfico PBKDF2
 * @param {string} password 
 * @returns {Promise<string>}
 */
async function hashPassword(password) {
  if (bcrypt) {
    return bcrypt.hash(password, 10);
  }
  // Fallback nativo usando node:crypto PBKDF2
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.pbkdf2(password, salt, 100000, 64, 'sha512', (err, derivedKey) => {
      if (err) return reject(err);
      resolve(`pbkdf2$100000$${salt}$${derivedKey.toString('hex')}`);
    });
  });
}

/**
 * Compara una contraseña en texto plano contra su hash
 * @param {string} password 
 * @param {string} hash 
 * @returns {Promise<boolean>}
 */
async function comparePassword(password, hash) {
  if (!password || !hash) return false;
  if (hash.startsWith('$2a$') || hash.startsWith('$2b$') || hash.startsWith('$2y$')) {
    if (bcrypt) {
      return bcrypt.compare(password, hash);
    }
  }
  if (hash.startsWith('pbkdf2$')) {
    const parts = hash.split('$');
    const iterations = parseInt(parts[1], 10);
    const salt = parts[2];
    const key = parts[3];
    return new Promise((resolve) => {
      crypto.pbkdf2(password, salt, iterations, 64, 'sha512', (err, derivedKey) => {
        if (err) return resolve(false);
        resolve(crypto.timingSafeEqual(Buffer.from(key, 'hex'), derivedKey));
      });
    });
  }
  if (bcrypt) {
    return bcrypt.compare(password, hash);
  }
  return false;
}

/**
 * Genera un token JWT firmado
 * @param {Object} payload 
 * @returns {string}
 */
function signToken(payload) {
  if (jwt) {
    return jwt.sign(payload, config.auth.jwtSecret, { expiresIn: config.auth.jwtExpiresIn });
  }
  // Fallback nativo JWT HMAC-SHA256
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + (7 * 24 * 3600);
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const signature = crypto.createHmac('sha256', config.auth.jwtSecret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

/**
 * Verifica un token JWT
 * @param {string} token 
 * @returns {Object|null}
 */
function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  if (jwt) {
    try {
      return jwt.verify(token, config.auth.jwtSecret);
    } catch {
      return null;
    }
  }
  // Fallback nativo verificación HMAC-SHA256
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, body, signature] = parts;
    const expectedSig = crypto.createHmac('sha256', config.auth.jwtSecret).update(`${header}.${body}`).digest('base64url');
    if (signature !== expectedSig) return null;
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (decoded.exp && decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

module.exports = {
  hashPassword,
  comparePassword,
  signToken,
  verifyToken
};
