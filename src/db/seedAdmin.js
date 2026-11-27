const { query } = require('../config/postgres');
const { hashPassword } = require('../utils/cryptoAuth');
const config = require('../config/env');

/**
 * Seed automático idempotente del usuario administrador inicial.
 * Lee estrictamente las credenciales desde variables de entorno.
 * Si ADMIN_EMAIL o ADMIN_INITIAL_PASSWORD no están definidos, omite el seed de forma segura.
 */
async function seedInitialAdmin() {
  const email = (config.auth.adminEmail || '').trim().toLowerCase();
  const password = config.auth.adminInitialPassword || '';
  const name = config.auth.adminName || 'Admin';

  if (!email || !password) {
    console.log('[OtelaxWisdom - Seed] Variables ADMIN_EMAIL o ADMIN_INITIAL_PASSWORD no definidas en el entorno. Omitiendo seed automático.');
    return { seeded: false, reason: 'missing_credentials' };
  }

  try {
    // Verificación de existencia previa (idempotencia)
    const checkRes = await query('SELECT id, email, role FROM usuarios WHERE email = $1;', [email]);

    if (checkRes.rows.length > 0) {
      console.log(`[OtelaxWisdom - Seed] Usuario administrador ya existe en el sistema (${email}). Sin cambios requeridos.`);
      return { seeded: false, user: checkRes.rows[0], reason: 'already_exists' };
    }

    // Hasheo con bcryptjs (coste 10)
    const passwordHash = await hashPassword(password);

    const insertSql = `
      INSERT INTO usuarios (email, password_hash, name, role)
      VALUES ($1, $2, $3, 'ADMIN')
      RETURNING id, email, name, role, created_at;
    `;

    const insertRes = await query(insertSql, [email, passwordHash, name]);
    console.log(`[OtelaxWisdom - Seed] Usuario administrador inicial creado exitosamente (${email}).`);

    return { seeded: true, user: insertRes.rows[0] };
  } catch (error) {
    console.error('[OtelaxWisdom - Seed] Error durante el seed del administrador inicial:', error.message);
    throw error;
  }
}

module.exports = { seedInitialAdmin };
