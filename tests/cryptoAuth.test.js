const test = require('node:test');
const assert = require('node:assert/strict');
const { hashPassword, comparePassword, signToken, verifyToken } = require('../src/utils/cryptoAuth');

test('CryptoAuth: Hasheo y verificación de contraseña', async () => {
  const password = 'TestSecretPassword123!';
  const hash = await hashPassword(password);

  assert.notEqual(hash, password, 'El hash no debe coincidir con el texto plano');
  
  const isValid = await comparePassword(password, hash);
  assert.equal(isValid, true, 'La contraseña original debe ser válida');

  const isInvalid = await comparePassword('WrongPassword', hash);
  assert.equal(isInvalid, false, 'Una contraseña errónea debe ser rechazada');
});

test('CryptoAuth: Firma y verificación de token JWT', () => {
  const payload = { id: 'user-123', email: 'test@example.com', role: 'ADMIN' };
  const token = signToken(payload);

  assert.equal(typeof token, 'string');
  assert.equal(token.split('.').length, 3, 'El token debe ser un JWT de 3 partes');

  const decoded = verifyToken(token);
  assert.ok(decoded);
  assert.equal(decoded.id, payload.id);
  assert.equal(decoded.email, payload.email);
  assert.equal(decoded.role, payload.role);

  const invalid = verifyToken('token.invalido.falsificado');
  assert.equal(invalid, null, 'Un token malformado debe ser nulo');
});
