/**
 * Renderiza la vista HTML de la Pantalla de Login Institucional
 * 100% Tema Claro Institucional: Fondo #F8FAFC, Tarjeta #FFFFFF, Bordes #E2E8F0, Acento #0F2342
 */
function renderLoginView() {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Iniciar Sesión | OtelaxWisdom Core</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    :root {
      --bg-page: #F8FAFC;
      --card-bg: #FFFFFF;
      --border-color: #E2E8F0;
      --navy-accent: #0F2342;
    }
  </style>
</head>
<body class="bg-[#F8FAFC] min-h-screen flex items-center justify-center p-4 font-sans text-slate-800 antialiased">
  <div class="w-full max-w-md">
    <!-- Encabezado Institucional -->
    <div class="text-center mb-8">
      <div class="inline-flex items-center justify-center w-14 h-14 rounded-xl bg-[#0F2342] text-white font-bold text-2xl shadow-sm mb-3">
        OW
      </div>
      <h1 class="text-2xl font-bold tracking-tight text-[#0F2342]">OtelaxWisdom Core</h1>
      <p class="text-sm text-slate-500 mt-1">Ecosistema Forense & Red de Conocimiento Jurídico</p>
    </div>

    <!-- Tarjeta de Login -->
    <div class="bg-white rounded-2xl border border-[#E2E8F0] shadow-sm p-8">
      <h2 class="text-lg font-semibold text-slate-900 mb-1">Acceso a la Plataforma</h2>
      <p class="text-xs text-slate-500 mb-6">Introduce tus credenciales autorizadas para ingresar.</p>

      <!-- Alerta de Error -->
      <div id="error-alert" class="hidden mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700"></div>

      <form id="login-form" class="space-y-4">
        <div>
          <label for="email" class="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1">
            Correo Electrónico
          </label>
          <input
            type="email"
            id="email"
            required
            autocomplete="email"
            placeholder="usuario@dominio.com"
            class="w-full px-3.5 py-2.5 bg-white border border-[#E2E8F0] rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F2342] focus:border-transparent transition"
          />
        </div>

        <div>
          <label for="password" class="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1">
            Contraseña
          </label>
          <div class="relative">
            <input
              type="password"
              id="password"
              required
              autocomplete="current-password"
              placeholder="••••••••"
              class="w-full px-3.5 py-2.5 bg-white border border-[#E2E8F0] rounded-lg text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F2342] focus:border-transparent transition pr-10"
            />
            <button
              type="button"
              id="toggle-password"
              tabindex="-1"
              aria-label="Mostrar u ocultar contraseña"
              class="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-600 focus:outline-none"
            >
              <svg id="eye-icon" class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
              </svg>
            </button>
          </div>
        </div>

        <button
          type="submit"
          id="submit-btn"
          class="w-full mt-2 py-2.5 px-4 bg-[#0F2342] hover:bg-slate-800 text-white font-medium text-sm rounded-lg shadow transition duration-150 flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <span id="btn-text">Iniciar Sesión</span>
          <svg id="btn-spinner" class="hidden animate-spin h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
            <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
          </svg>
        </button>
      </form>
    </div>

    <!-- Pie institucional -->
    <div class="text-center mt-6 text-xs text-slate-400">
      &copy; 2026 OtelaxWisdom Core &bull; Otelax Dev
    </div>
  </div>

  <script>
    // Verificación de sesión activa previa (redirección automática al dashboard)
    fetch('/api/auth/me', { headers: { Accept: 'application/json' } })
      .then(res => {
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && !res.redirected && contentType.includes('application/json')) {
          window.location.href = '/';
        }
      })
      .catch(() => {});

    // Mostrar/ocultar contraseña
    const passwordInput = document.getElementById('password');
    const togglePasswordBtn = document.getElementById('toggle-password');
    togglePasswordBtn.addEventListener('click', () => {
      const type = passwordInput.getAttribute('type') === 'password' ? 'text' : 'password';
      passwordInput.setAttribute('type', type);
    });

    // Envío del formulario de inicio de sesión
    const form = document.getElementById('login-form');
    const emailInput = document.getElementById('email');
    const errorAlert = document.getElementById('error-alert');
    const submitBtn = document.getElementById('submit-btn');
    const btnText = document.getElementById('btn-text');
    const btnSpinner = document.getElementById('btn-spinner');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorAlert.classList.add('hidden');
      errorAlert.textContent = '';
      submitBtn.disabled = true;
      btnText.textContent = 'Autenticando...';
      btnSpinner.classList.remove('hidden');

      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: emailInput.value.trim(),
            password: passwordInput.value
          })
        });

        const data = await res.json();

        if (!res.ok) {
          throw new Error(data.message || 'Credenciales inválidas.');
        }

        // Si se devuelve token, guardarlo también en sessionStorage para cabeceras Bearer
        if (data.token) {
          sessionStorage.setItem('otelax_token', data.token);
        }

        // Redirección al dashboard principal
        window.location.href = '/';
      } catch (err) {
        errorAlert.textContent = err.message;
        errorAlert.classList.remove('hidden');
      } finally {
        submitBtn.disabled = false;
        btnText.textContent = 'Iniciar Sesión';
        btnSpinner.classList.add('hidden');
      }
    });
  </script>
</body>
</html>`;
}

module.exports = { renderLoginView };
