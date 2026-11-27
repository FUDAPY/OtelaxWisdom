const { query } = require('../config/postgres');
const { hashPassword, comparePassword, signToken } = require('../utils/cryptoAuth');
const config = require('../config/env');

class AuthController {
  /**
   * Inicio de sesión con generación de JWT y cookie HttpOnly
   * POST /api/auth/login o /api/v1/auth/login
   */
  async login(req, res) {
    try {
      const { email, password } = req.body || {};

      if (!email || !password || typeof email !== 'string' || typeof password !== 'string') {
        return res.status(400).json({
          error: 'Bad Request',
          message: 'Correo electrónico y contraseña son obligatorios.'
        });
      }

      const cleanEmail = email.trim().toLowerCase();
      const userRes = await query('SELECT id, email, password_hash, name, role FROM usuarios WHERE email = $1;', [cleanEmail]);

      if (userRes.rows.length === 0) {
        return res.status(401).json({
          error: 'Unauthorized',
          message: 'Credenciales inválidas.'
        });
      }

      const user = userRes.rows[0];
      const isValid = await comparePassword(password, user.password_hash);

      if (!isValid) {
        return res.status(401).json({
          error: 'Unauthorized',
          message: 'Credenciales inválidas.'
        });
      }

      const payload = {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role
      };

      const token = signToken(payload);

      // Configuración de cookie HttpOnly
      const maxAgeMs = 7 * 24 * 60 * 60 * 1000; // 7 días
      const isProd = config.env === 'production';
      res.setHeader('Set-Cookie', `token=${token}; Path=/; Max-Age=${maxAgeMs / 1000}; HttpOnly; SameSite=Lax${isProd ? '; Secure' : ''}`);

      return res.status(200).json({
        success: true,
        token,
        user: payload
      });
    } catch (error) {
      return res.status(500).json({
        error: 'Internal Server Error',
        message: `Fallo en autenticación: ${error.message}`
      });
    }
  }

  /**
   * Cierre de sesión y revocación de cookie
   * POST /api/auth/logout o /api/v1/auth/logout
   */
  async logout(req, res) {
    res.setHeader('Set-Cookie', 'token=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax');
    return res.status(200).json({
      success: true,
      message: 'Sesión finalizada exitosamente.'
    });
  }

  /**
   * Consulta de usuario autenticado actual
   * GET /api/auth/me o /api/v1/auth/me
   */
  async me(req, res) {
    return res.status(200).json({
      success: true,
      user: req.user
    });
  }

  /**
   * Cambio de contraseña protegida
   * POST /api/auth/change-password o /api/v1/auth/change-password
   */
  async changePassword(req, res) {
    try {
      const { currentPassword, newPassword } = req.body || {};

      if (!currentPassword || !newPassword) {
        return res.status(400).json({
          error: 'Bad Request',
          message: 'Contraseña actual y nueva contraseña son obligatorias.'
        });
      }

      if (typeof newPassword !== 'string' || newPassword.length < 6) {
        return res.status(400).json({
          error: 'Bad Request',
          message: 'La nueva contraseña debe tener un mínimo de 6 caracteres.'
        });
      }

      const userRes = await query('SELECT id, password_hash FROM usuarios WHERE id = $1;', [req.user.id]);
      if (userRes.rows.length === 0) {
        return res.status(404).json({
          error: 'Not Found',
          message: 'Usuario no encontrado.'
        });
      }

      const user = userRes.rows[0];
      const isMatch = await comparePassword(currentPassword, user.password_hash);
      if (!isMatch) {
        return res.status(401).json({
          error: 'Unauthorized',
          message: 'La contraseña actual es incorrecta.'
        });
      }

      const newHash = await hashPassword(newPassword);
      await query('UPDATE usuarios SET password_hash = $1, updated_at = NOW() WHERE id = $2;', [newHash, req.user.id]);

      return res.status(200).json({
        success: true,
        message: 'Contraseña actualizada correctamente.'
      });
    } catch (error) {
      return res.status(500).json({
        error: 'Internal Server Error',
        message: `Fallo actualizando contraseña: ${error.message}`
      });
    }
  }
}

module.exports = new AuthController();
