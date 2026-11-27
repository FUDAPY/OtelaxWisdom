const test = require('node:test');
const assert = require('node:assert/strict');
const freeLlmService = require('../src/services/freeLlmService');
const { seedInitialAdmin } = require('../src/db/seedAdmin');
const config = require('../src/config/env');

test('FreeLlmService: healthcheck maneja desconexión con formato esperado', async () => {
  // Con URL local sin servidor corriendo en ese puerto, debe responder disconnected limpiamente
  const health = await freeLlmService.checkHealth();
  assert.equal(health.provider, 'freellmapi');
  assert.equal(typeof health.available, 'boolean');
  assert.ok(health.status);
});

test('SeedAdmin: Omite de forma segura el seed si no hay variables en el entorno', async () => {
  const originalEmail = config.auth.adminEmail;
  const originalPwd = config.auth.adminInitialPassword;

  config.auth.adminEmail = '';
  config.auth.adminInitialPassword = '';

  const result = await seedInitialAdmin();
  assert.equal(result.seeded, false);
  assert.equal(result.reason, 'missing_credentials');

  config.auth.adminEmail = originalEmail;
  config.auth.adminInitialPassword = originalPwd;
});
