/**
 * Renderiza la vista principal del Dashboard Forense con split-screen,
 * estado en vivo de FreeLLMAPI y control de sesión
 */
function renderDashboardView() {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>OtelaxWisdom Core | Ecosistema Forense & Red de Conocimiento Jurídico</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <script src="https://unpkg.com/force-graph"></script>
</head>
<body class="bg-slate-950 text-slate-100 h-screen w-full flex flex-col overflow-hidden font-sans select-none">
  <!-- Header Institucional -->
  <header class="h-12 w-full shrink-0 flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4">
    <div class="flex items-center gap-3">
      <div class="flex h-7 w-7 items-center justify-center rounded bg-amber-500 font-mono text-xs font-black text-slate-950">
        OW
      </div>
      <div>
        <h1 class="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
          OtelaxWisdom <span class="font-normal text-slate-400">| Red de Conocimiento Jurídico</span>
        </h1>
      </div>
    </div>

    <!-- Indicador de FreeLLMAPI y Sesión de Usuario -->
    <div class="flex items-center gap-4 text-xs">
      <!-- Badge de Estado FreeLLMAPI -->
      <div id="ai-status-badge" class="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-slate-700 bg-slate-800/80 text-[11px] text-slate-300">
        <span id="ai-status-dot" class="h-2 w-2 rounded-full bg-amber-500 animate-pulse"></span>
        <span id="ai-status-text">Conectando a FreeLLMAPI...</span>
      </div>

      <!-- Usuario y Rol -->
      <div class="flex items-center gap-2 text-slate-300 border-l border-slate-700 pl-3">
        <span id="user-display" class="font-medium text-slate-200">Usuario</span>
        <span id="role-display" class="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-mono text-amber-400">ADMIN</span>
      </div>

      <!-- Botón Cambiar Contraseña -->
      <button
        id="open-password-modal"
        class="text-slate-400 hover:text-slate-200 text-xs px-2 py-1 rounded hover:bg-slate-800 transition"
      >
        Cambiar Contraseña
      </button>

      <!-- Botón de Cerrar Sesión -->
      <button
        id="logout-btn"
        class="px-2.5 py-1 rounded bg-rose-950/80 hover:bg-rose-900 border border-rose-800 text-rose-200 text-xs font-medium transition flex items-center gap-1"
      >
        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
        </svg>
        Cerrar Sesión
      </button>
    </div>
  </header>

  <!-- Disposición Split-Screen: 70% Grafo / 30% Panel Forense RAG -->
  <main class="flex flex-1 overflow-hidden">
    <!-- Sección Izquierda: Grafo de Conocimiento (70%) -->
    <section class="relative h-full w-[70%] border-r border-slate-800 bg-slate-950">
      <!-- Leyenda superior -->
      <div class="absolute left-4 top-4 z-10 flex gap-2 rounded-lg border border-slate-800 bg-slate-900/80 p-2 text-xs backdrop-blur">
        <span class="flex items-center gap-1 text-emerald-400">
          <span class="h-2 w-2 rounded-full bg-emerald-500"></span> Vigente
        </span>
        <span class="flex items-center gap-1 text-yellow-400">
          <span class="h-2 w-2 rounded-full bg-yellow-500"></span> Modificada
        </span>
        <span class="flex items-center gap-1 text-rose-400">
          <span class="h-2 w-2 rounded-full bg-rose-500"></span> Derogada
        </span>
        <span class="flex items-center gap-1 text-sky-400">
          <span class="h-2 w-2 rounded-full bg-sky-500"></span> Sentencia CSJ
        </span>
      </div>

      <div id="graph-container" class="w-full h-full"></div>
    </section>

    <!-- Sección Derecha: Panel Forense RAG (30%) -->
    <section class="h-full w-[30%] flex flex-col bg-slate-900 border-l border-slate-800 text-slate-100">
      <div class="border-b border-slate-800 p-4">
        <h2 class="text-base font-semibold tracking-wide text-amber-400">Panel Forense y Consulta RAG</h2>
        <p class="text-xs text-slate-400">Recuperación semántica y auditoría de vigencia normativa</p>
      </div>

      <!-- Tarjeta de Metadatos de Selección -->
      <div class="border-b border-slate-800 p-4">
        <div class="text-[11px] font-medium uppercase tracking-wider text-slate-400">Normativa Seleccionada</div>
        <div id="selected-card" class="mt-2 rounded-md border border-slate-800 bg-slate-950 p-3 text-xs text-slate-400 text-center">
          Haz clic en un nodo del grafo para auditar su vigencia y relaciones.
        </div>
      </div>

      <!-- Resultados RAG -->
      <div id="rag-results" class="flex-1 overflow-y-auto p-4 space-y-3">
        <div class="text-center p-6 text-xs text-slate-400">
          Introduce una consulta jurídica para extraer artículos correlacionados.
        </div>
      </div>

      <!-- Formulario de Consulta -->
      <form id="rag-form" class="border-t border-slate-800 p-3">
        <div class="flex gap-2">
          <input
            type="text"
            id="rag-query"
            placeholder="Ej: plazos prescripción civil..."
            class="flex-1 rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-400 focus:border-amber-400 focus:outline-none"
          />
          <button
            type="submit"
            id="rag-submit"
            class="rounded bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition"
          >
            Buscar
          </button>
        </div>
      </form>
    </section>
  </main>

  <!-- Modal Cambiar Contraseña -->
  <div id="password-modal" class="hidden fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
    <div class="bg-slate-900 border border-slate-800 rounded-xl p-6 w-full max-w-sm shadow-xl">
      <h3 class="text-sm font-semibold text-white mb-1">Cambiar Contraseña</h3>
      <p class="text-xs text-slate-400 mb-4">Introduce tu contraseña actual y la nueva clave segura.</p>

      <div id="pwd-msg" class="hidden mb-3 p-2 rounded text-xs"></div>

      <form id="change-pwd-form" class="space-y-3 text-xs">
        <div>
          <label class="block text-slate-300 mb-1">Contraseña Actual</label>
          <input type="password" id="current-pwd" required class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded text-white focus:outline-none focus:border-amber-400" />
        </div>
        <div>
          <label class="block text-slate-300 mb-1">Nueva Contraseña (mínimo 6 caracteres)</label>
          <input type="password" id="new-pwd" required minlength="6" class="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded text-white focus:outline-none focus:border-amber-400" />
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" id="close-pwd-modal" class="px-3 py-1.5 rounded bg-slate-800 text-slate-300 hover:bg-slate-700">Cancelar</button>
          <button type="submit" class="px-3 py-1.5 rounded bg-amber-500 font-semibold text-slate-950 hover:bg-amber-400">Actualizar</button>
        </div>
      </form>
    </div>
  </div>

  <script>
    // 1. Verificación obligatoria de autenticación al cargar
    async function checkAuth() {
      try {
        const res = await fetch('/api/auth/me');
        if (!res.ok) {
          window.location.href = '/login';
          return;
        }
        const data = await res.json();
        if (data.user) {
          document.getElementById('user-display').textContent = data.user.name || data.user.email;
          document.getElementById('role-display').textContent = data.user.role || 'USER';
        }
      } catch {
        window.location.href = '/login';
      }
    }
    checkAuth();

    // 2. Monitoreo en vivo de FreeLLMAPI (/api/health/ai)
    async function checkAiHealth() {
      const badge = document.getElementById('ai-status-badge');
      const dot = document.getElementById('ai-status-dot');
      const text = document.getElementById('ai-status-text');

      try {
        const res = await fetch('/api/health/ai');
        const data = await res.json();

        if (res.ok && data.available) {
          dot.className = 'h-2 w-2 rounded-full bg-emerald-500';
          text.textContent = 'FreeLLMAPI: Online (' + (data.latencyMs || 0) + 'ms)';
          badge.className = 'flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-emerald-800/80 bg-emerald-950/40 text-[11px] text-emerald-300';
        } else {
          dot.className = 'h-2 w-2 rounded-full bg-rose-500';
          text.textContent = 'FreeLLMAPI: Desconectado';
          badge.className = 'flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-rose-800/80 bg-rose-950/40 text-[11px] text-rose-300';
        }
      } catch {
        dot.className = 'h-2 w-2 rounded-full bg-rose-500';
        text.textContent = 'FreeLLMAPI: Sin respuesta';
      }
    }
    checkAiHealth();
    setInterval(checkAiHealth, 15000); // Actualización periódica cada 15s

    // 3. Cerrar sesión
    document.getElementById('logout-btn').addEventListener('click', async () => {
      try {
        await fetch('/api/auth/logout', { method: 'POST' });
        sessionStorage.removeItem('otelax_token');
        window.location.href = '/login';
      } catch {
        window.location.href = '/login';
      }
    });

    // 4. Modal de cambio de contraseña
    const modal = document.getElementById('password-modal');
    document.getElementById('open-password-modal').addEventListener('click', () => modal.classList.remove('hidden'));
    document.getElementById('close-pwd-modal').addEventListener('click', () => modal.classList.add('hidden'));

    document.getElementById('change-pwd-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const currentPassword = document.getElementById('current-pwd').value;
      const newPassword = document.getElementById('new-pwd').value;
      const msg = document.getElementById('pwd-msg');

      try {
        const res = await fetch('/api/auth/change-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currentPassword, newPassword })
        });
        const data = await res.json();
        if (res.ok) {
          msg.className = 'mb-3 p-2 rounded text-xs bg-emerald-950 text-emerald-300 border border-emerald-800';
          msg.textContent = 'Contraseña actualizada correctamente.';
          msg.classList.remove('hidden');
          setTimeout(() => { modal.classList.add('hidden'); msg.classList.add('hidden'); }, 1500);
        } else {
          throw new Error(data.message || 'Error actualizando contraseña');
        }
      } catch (err) {
        msg.className = 'mb-3 p-2 rounded text-xs bg-rose-950 text-rose-300 border border-rose-800';
        msg.textContent = err.message;
        msg.classList.remove('hidden');
      }
    });

    // 5. Inicialización de Grafo de Conocimiento interactivo
    const graphData = {
      nodes: [
        { id: 'LEY_1183_1985', label: 'Ley 1183/85', tipo: 'LEY', titulo: 'Código Civil Paraguayo', estado: 'MODIFICADA' },
        { id: 'LEY_1337_1988', label: 'Ley 1337/88', tipo: 'LEY', titulo: 'Código Procesal Civil', estado: 'VIGENTE' },
        { id: 'LEY_5544_2015', label: 'Ley 5544/15', tipo: 'LEY', titulo: 'Modifica Arts. del Código Procesal', estado: 'VIGENTE' },
        { id: 'SENT_45_2022', label: 'S.D. 45/2022', tipo: 'SENTENCIA', titulo: 'Inconstitucionalidad Art. 140', estado: 'FIRME' }
      ],
      links: [
        { source: 'LEY_5544_2015', target: 'LEY_1337_1988', label: 'MODIFICA' },
        { source: 'SENT_45_2022', target: 'LEY_1337_1988', label: 'DECLARA_INCONST' }
      ]
    };

    function getNodeColor(node) {
      if (node.estado === 'DEROGADA') return '#f43f5e';
      if (node.estado === 'MODIFICADA') return '#eab308';
      if (node.tipo === 'SENTENCIA') return '#38bdf8';
      return '#10b981';
    }

    const container = document.getElementById('graph-container');
    if (typeof ForceGraph !== 'undefined') {
      const graph = ForceGraph()(container)
        .graphData(graphData)
        .nodeId('id')
        .nodeLabel(node => node.label + ' - ' + node.titulo)
        .nodeColor(getNodeColor)
        .nodeRelSize(7)
        .linkDirectionalArrowLength(5)
        .linkDirectionalArrowRelPos(1)
        .linkCurvature(0.15)
        .linkColor(() => '#475569')
        .onNodeClick(node => {
          selectNode(node);
        });

      window.addEventListener('resize', () => {
        graph.width(container.clientWidth).height(container.clientHeight);
      });
    }

    function selectNode(node) {
      const card = document.getElementById('selected-card');
      const isDerogada = node.estado === 'DEROGADA';
      const isModificada = node.estado === 'MODIFICADA';

      card.className = 'mt-2 space-y-1.5 rounded-md border border-slate-700 bg-slate-950 p-3 text-xs text-left';
      card.innerHTML = \`
        <div class="flex items-center justify-between">
          <span class="font-semibold text-white">\${node.label || node.id}</span>
          <span class="rounded px-1.5 py-0.5 text-[10px] font-bold \${
            isDerogada ? 'bg-rose-950 text-rose-300' : isModificada ? 'bg-yellow-950 text-yellow-300' : 'bg-emerald-950 text-emerald-300'
          }">\${node.estado}</span>
        </div>
        <div class="text-slate-300">\${node.titulo}</div>
        <div class="text-[11px] text-slate-400">Tipo: \${node.tipo}</div>
        \${isDerogada ? '<div class="mt-2 rounded bg-rose-900/40 p-2 text-[11px] text-rose-200">⚠️ Alerta: Norma derogada formalmente.</div>' : ''}
      \`;
    }

    // 6. Búsqueda RAG
    const ragForm = document.getElementById('rag-form');
    const ragQuery = document.getElementById('rag-query');
    const ragResults = document.getElementById('rag-results');
    const ragSubmit = document.getElementById('rag-submit');

    ragForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const q = ragQuery.value.trim();
      if (!q) return;

      ragSubmit.disabled = true;
      ragResults.innerHTML = '<div class="text-center p-6 text-xs text-slate-400 animate-pulse">Vectorizando consulta y correlacionando en grafo...</div>';

      try {
        const res = await fetch('/api/v1/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: q, limit: 4 })
        });

        if (res.status === 401) {
          window.location.href = '/login';
          return;
        }

        const data = await res.json();
        if (!data.resultados || data.resultados.length === 0) {
          ragResults.innerHTML = '<div class="text-center p-6 text-xs text-slate-400">No se encontraron concordancias jurídicas.</div>';
          return;
        }

        ragResults.innerHTML = data.resultados.map(item => \`
          <div class="rounded-md border border-slate-800 bg-slate-950 p-3 text-xs space-y-2">
            <div class="flex items-center justify-between">
              <span class="font-semibold text-sky-400">\${item.normativa?.identificador || ''} - \${item.articulo || ''}</span>
              <span class="text-[10px] text-slate-400">Similitud: \${((item.scoreSimilitud || 0) * 100).toFixed(1)}%</span>
            </div>
            <p class="text-slate-300 text-[11px] leading-relaxed line-clamp-4">\${item.texto}</p>
            \${item.redJuridica?.alertaDerogacion ? '<div class="rounded bg-rose-950/80 px-2 py-1 text-[10px] text-rose-300">⚠️ Advertencia de Derogación</div>' : ''}
          </div>
        \`).join('');
      } catch (err) {
        ragResults.innerHTML = '<div class="rounded border border-rose-800 bg-rose-950/50 p-2 text-xs text-rose-300">' + err.message + '</div>';
      } finally {
        ragSubmit.disabled = false;
      }
    });
  </script>
</body>
</html>`;
}

module.exports = { renderDashboardView };
