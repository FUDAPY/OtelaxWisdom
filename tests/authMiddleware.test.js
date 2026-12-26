const test = require('node:test');
const assert = require('node:assert/strict');
const { requireAuth } = require('../src/middlewares/authMiddleware');
const { signToken } = require('../src/utils/cryptoAuth');

test('AuthMiddleware: Rechaza solicitudes sin token con 401 Unauthorized', () => {
  let statusCode = 0;
  let jsonResponse = null;

  const req = {
    path: '/api/v1/search',
    headers: { accept: 'application/json' },
    cookies: {}
  };

  const res = {
    status: (code) => {
      statusCode = code;
      return {
        json: (data) => { jsonResponse = data; }
      };
    },
    redirect: () => {}
  };

  let nextCalled = false;
  requireAuth(req, res, () => { nextCalled = true; });

  assert.equal(statusCode, 401);
  assert.equal(jsonResponse?.error, 'Unauthorized');
  assert.equal(nextCalled, false);
});

test('AuthMiddleware: Acepta solicitud con Authorization Bearer JWT válido', () => {
  const token = signToken({ id: 'user-001', email: 'admin@example.com', role: 'ADMIN' });

  const req = {
    path: '/api/v1/search',
    headers: { authorization: `Bearer ${token}` },
    cookies: {}
  };

  const res = {
    status: () => ({ json: () => {} }),
    redirect: () => {}
  };

  let nextCalled = false;
  requireAuth(req, res, () => { nextCalled = true; });

  assert.equal(nextCalled, true);
  assert.ok(req.user);
  assert.equal(req.user.email, 'admin@example.com');
});

test('AuthMiddleware: Ruta montada /api devuelve 401 JSON sin redirigir incluso con Accept */*', () => {
  let statusCode = 0;
  let jsonResponse = null;
  let redirected = false;

  const req = {
    baseUrl: '/api',
    path: '/auth/me',
    originalUrl: '/api/auth/me',
    headers: { accept: '*/*' },
    cookies: {}
  };

  const res = {
    status: (code) => {
      statusCode = code;
      return {
        json: (data) => { jsonResponse = data; }
      };
    },
    redirect: () => { redirected = true; }
  };

  let nextCalled = false;
  requireAuth(req, res, () => { nextCalled = true; });

  assert.equal(statusCode, 401);
  assert.equal(jsonResponse?.error, 'Unauthorized');
  assert.equal(redirected, false);
  assert.equal(nextCalled, false);
});
