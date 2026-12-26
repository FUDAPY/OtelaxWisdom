/**
 * Renderiza la vista principal del Dashboard Forense con split-screen:
 * - Grafo real interactivo desde Neo4j (click/hover/halo/filtro por fuero)
 * - Panel derecho con 2 pestañas: Consulta RAG IA (con auditor anti-alucinaciones)
 *   y Visor Íntegro Artículo por Artículo (sin truncar, directo desde PostgreSQL)
 * - Modal de Fuentes Oficiales & Sincronización con enriquecedor de texto íntegro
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
<body class="bg-slate-950 text-slate-100 h-screen w-full flex flex-col overflow-hidden font-sans">
  <!-- Header Institucional -->
  <header class="h-12 w-full shrink-0 flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4">
    <div class="flex items-center gap-3">
      <div class="flex h-7 w-7 items-center justify-center rounded bg-amber-500 font-mono text-xs font-black text-slate-950">
        OW
      </div>
      <div>
        <h1 class="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-2">
          OtelaxWisdom <span class="font-normal text-slate-400 hidden sm:inline">| Red de Conocimiento Jurídico PY</span>
        </h1>
      </div>
    </div>

    <div class="flex items-center gap-3 text-xs">
      <button
        id="open-sync-modal"
        class="flex items-center gap-1.5 px-2.5 py-1 rounded border border-sky-700/80 bg-sky-950/60 hover:bg-sky-900/70 text-sky-200 text-[11px] font-medium transition"
      >
        <span id="sync-dot" class="h-2 w-2 rounded-full bg-sky-400"></span>
        <span id="sync-btn-label">Fuentes y Sync</span>
      </button>

      <div id="ai-status-badge" class="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-slate-700 bg-slate-800/80 text-[11px] text-slate-300">
        <span id="ai-status-dot" class="h-2 w-2 rounded-full bg-amber-500 animate-pulse"></span>
        <span id="ai-status-text">Verificando FreeLLMAPI...</span>
      </div>

      <div class="flex items-center gap-2 text-slate-300 border-l border-slate-700 pl-3">
        <span id="user-display" class="font-medium text-slate-200 hidden sm:inline">Usuario</span>
        <span id="role-display" class="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-mono text-amber-400">ADMIN</span>
      </div>

      <button
        id="open-password-modal"
        class="text-slate-400 hover:text-slate-200 text-[11px] px-2 py-1 rounded hover:bg-slate-800 transition hidden md:inline"
      >
        Contraseña
      </button>

      <button
        id="logout-btn"
        class="px-2.5 py-1 rounded bg-rose-950/80 hover:bg-rose-900 border border-rose-800 text-rose-200 text-[11px] font-medium transition"
      >
        Salir
      </button>
    </div>
  </header>

  <!-- Disposición Split-Screen: 55% Grafo / 45% Panel Forense & Artículos -->
  <main class="flex flex-1 overflow-hidden">
    <!-- Sección Izquierda: Grafo de Conocimiento (55%) -->
    <section class="relative h-full w-[55%] border-r border-slate-800 bg-slate-950">
      <div class="absolute left-3 right-3 top-3 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
        <div class="flex items-center gap-2.5 rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 text-[11px] backdrop-blur pointer-events-auto">
          <span class="flex items-center gap-1 text-emerald-400"><span class="h-2 w-2 rounded-full bg-emerald-500"></span> Vigente</span>
          <span class="flex items-center gap-1 text-yellow-400"><span class="h-2 w-2 rounded-full bg-yellow-500"></span> Modificada</span>
          <span class="flex items-center gap-1 text-rose-400"><span class="h-2 w-2 rounded-full bg-rose-500"></span> Derogada</span>
          <span class="flex items-center gap-1 text-sky-400"><span class="h-2 w-2 rounded-full bg-sky-500"></span> Sentencia</span>
          <span id="graph-stats" class="border-l border-slate-700 pl-2 font-mono text-[10px] text-slate-400">0 nodos</span>
        </div>

        <div class="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/90 p-1.5 text-[11px] backdrop-blur pointer-events-auto">
          <select id="fuero-filter" class="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200 focus:border-amber-400 focus:outline-none">
            <option value="">Todos los fueros</option>
          </select>
          <input
            type="text"
            id="graph-search"
            placeholder="Resaltar ley..."
            class="w-28 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
          />
          <button id="refresh-graph-btn" title="Recargar grafo" class="rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2 py-1 text-[11px] text-slate-200">
            ↻
          </button>
        </div>
      </div>

      <div id="graph-empty" class="hidden absolute inset-0 z-10 flex items-center justify-center pointer-events-none">
        <div class="rounded-xl border border-slate-800 bg-slate-900/90 p-5 text-center max-w-sm pointer-events-auto">
          <p class="text-sm font-semibold text-amber-400 mb-1">Base de conocimiento en sincronización</p>
          <p class="text-xs text-slate-400 mb-3">Aún no hay normativas indexadas en el grafo. Puedes iniciar la sincronización desde "Fuentes y Sync".</p>
          <button id="empty-sync-btn" class="rounded bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-xs font-semibold text-slate-950">
            Abrir Fuentes y Sync
          </button>
        </div>
      </div>

      <div id="graph-container" class="w-full h-full"></div>
    </section>

    <!-- Sección Derecha: Panel Forense & Visor Artículo por Artículo (45%) -->
    <section class="h-full w-[45%] flex flex-col bg-slate-900 border-l border-slate-800 text-slate-100">
      <!-- Pestañas -->
      <div class="flex border-b border-slate-800 bg-slate-900/95">
        <button id="tab-rag" class="flex-1 py-2.5 text-xs font-semibold border-b-2 border-amber-500 text-amber-400 bg-slate-950/40 transition">
          Consulta RAG IA
        </button>
        <button id="tab-articles" class="flex-1 py-2.5 text-xs font-semibold border-b-2 border-transparent text-slate-400 hover:text-slate-200 transition">
          Artículos de la Norma
        </button>
      </div>

      <!-- VISTA 1: Consulta RAG IA con Auditor Anti-Alucinaciones -->
      <div id="panel-rag" class="flex-1 flex flex-col overflow-hidden">
        <div id="rag-results" class="flex-1 overflow-y-auto p-3.5 space-y-3 select-text">
          <div class="text-center p-6 text-xs text-slate-400 space-y-2">
            <p class="text-slate-300 font-medium">Motor RAG Híbrido con Auditoría de Citas</p>
            <p>Haz una consulta jurídica o presiona cualquier nodo del grafo para leer todos sus artículos íntegros directamente aquí.</p>
          </div>
        </div>

        <form id="rag-form" class="border-t border-slate-800 p-3">
          <div class="flex gap-2">
            <input
              type="text"
              id="rag-query"
              placeholder="Ej: regla del 25% compraventa a plazos art 782..."
              class="flex-1 rounded border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-400 focus:border-amber-400 focus:outline-none"
            />
            <button
              type="submit"
              id="rag-submit"
              class="rounded bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 transition disabled:opacity-50"
            >
              Consultar
            </button>
          </div>
        </form>
      </div>

      <!-- VISTA 2: Visor Íntegro Artículo por Artículo -->
      <div id="panel-articles" class="hidden flex-1 flex flex-col overflow-hidden">
        <div class="border-b border-slate-800 p-3 space-y-2 bg-slate-950/50">
          <div id="selected-card" class="text-xs text-slate-400 text-center py-2">
            Haz clic en un nodo del grafo o en "Leer ley completa" desde un resultado RAG.
          </div>
          <div id="article-filter-bar" class="hidden flex gap-2">
            <input
              type="text"
              id="article-filter-input"
              placeholder="Filtrar por N° de artículo (ej. 782) o palabra..."
              class="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
            />
            <span id="article-count-badge" class="self-center font-mono text-[10px] text-amber-400 shrink-0">0 arts.</span>
          </div>
        </div>

        <div id="articles-list" class="flex-1 overflow-y-auto p-3.5 space-y-3 select-text">
          <div class="text-center p-6 text-xs text-slate-500">
            Selecciona una normativa para explorar su texto completo artículo por artículo.
          </div>
        </div>
      </div>
    </section>
  </main>

  <!-- Modal Fuentes y Sincronización -->
  <div id="sync-modal" class="hidden fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
    <div class="bg-slate-900 border border-slate-700 rounded-xl p-5 w-full max-w-2xl shadow-2xl max-h-[85vh] flex flex-col">
      <div class="flex items-center justify-between border-b border-slate-800 pb-3 mb-3">
        <div>
          <h3 class="text-sm font-semibold text-white">Fuentes Oficiales &amp; Sincronización</h3>
          <p class="text-[11px] text-slate-400">LESGILACION_PARAGUAYA_ZETTI + BACN, CSJ, Gaceta Oficial, MTESS, TSJE, BCP/SEPRELAD</p>
        </div>
        <button id="close-sync-modal" class="text-slate-400 hover:text-white text-lg leading-none px-2">&times;</button>
      </div>

      <div id="sync-feedback" class="hidden mb-3 p-2 rounded text-xs"></div>

      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3 text-center">
        <div class="rounded-lg border border-slate-800 bg-slate-950 p-2.5">
          <div id="sync-total-norm" class="text-lg font-bold text-amber-400">0</div>
          <div class="text-[10px] text-slate-400">Normativas</div>
        </div>
        <div class="rounded-lg border border-slate-800 bg-slate-950 p-2.5">
          <div id="sync-total-chunks" class="text-lg font-bold text-sky-400">0</div>
          <div class="text-[10px] text-slate-400">Artículos / Chunks</div>
        </div>
        <div class="rounded-lg border border-slate-800 bg-slate-950 p-2.5">
          <div id="sync-state-label" class="text-sm font-semibold text-emerald-400">En espera</div>
          <div class="text-[10px] text-slate-400">Estado</div>
        </div>
        <div class="rounded-lg border border-slate-800 bg-slate-950 p-2.5">
          <div id="sync-interval-label" class="text-sm font-semibold text-slate-200">24h</div>
          <div class="text-[10px] text-slate-400">Auto-Sync</div>
        </div>
      </div>

      <div class="flex flex-wrap gap-2 mb-3">
        <button id="btn-sync-all" class="rounded bg-amber-400 hover:bg-amber-300 px-3 py-1.5 text-xs font-bold text-slate-950 disabled:opacity-50">
          Sincronizar TODO (Completo)
        </button>
        <button id="btn-sync-zetti" class="rounded bg-amber-600/80 hover:bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
          Legislación Zetti (215+ .md)
        </button>
        <button id="btn-sync-enrich" class="rounded bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
          Completar Artículos Íntegros
        </button>
        <button id="btn-sync-doctrine" class="rounded bg-violet-600 hover:bg-violet-500 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
          Doctrina y PDFs Oficiales
        </button>
        <button id="btn-sync-official" class="rounded bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
          Portales Oficiales
        </button>
        <button id="btn-refresh-sync" class="rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs text-slate-200">
          Refrescar
        </button>
      </div>

      <!-- Ingesta manual de PDF o Ley oficial por URL -->
      <form id="url-ingest-form" class="mb-3 rounded-lg border border-slate-800 bg-slate-950 p-2.5 space-y-2 text-[11px]">
        <div class="font-semibold text-slate-300">Agregar PDF o Ley Oficial por URL</div>
        <div class="flex flex-wrap gap-2">
          <input id="ingest-url-input" type="url" required placeholder="https://www.bacn.gov.py/... o archivo.pdf" class="flex-1 min-w-[200px] rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none" />
          <input id="ingest-title-input" type="text" placeholder="Título (opcional)" class="w-40 rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none" />
          <select id="ingest-fuero-input" class="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-200 focus:border-amber-400 focus:outline-none">
            <option value="SALA CONSTITUCIONAL">Constitucional</option>
            <option value="CONTENCIOSO ADMINISTRATIVO">Administrativo</option>
            <option value="CIVIL Y COMERCIAL">Civil y Comercial</option>
            <option value="PENAL">Penal</option>
            <option value="LABORAL">Laboral</option>
            <option value="NIÑEZ Y ADOLESCENCIA">Niñez</option>
            <option value="ELECTORAL">Electoral</option>
            <option value="GENERAL">General</option>
          </select>
          <button id="btn-ingest-url" type="submit" class="rounded bg-amber-500 hover:bg-amber-400 px-3 py-1.5 font-semibold text-slate-950 disabled:opacity-50">
            Ingestar URL
          </button>
        </div>
      </form>

      <div class="overflow-y-auto flex-1 space-y-3 pr-1">
        <div>
          <div class="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Desglose por Fuero</div>
          <div id="sync-by-fuero" class="flex flex-wrap gap-1.5 text-[11px]"></div>
        </div>
        <div>
          <div class="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Historial de Sincronizaciones</div>
          <div id="sync-history" class="space-y-1 text-[11px]"></div>
        </div>
      </div>
    </div>
  </div>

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
    function escapeHtml(str) {
      return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function safeUrl(url) {
      const u = String(url || '').trim();
      return /^https?:\\/\\//i.test(u) ? u : '';
    }

    // Gestión de pestañas del panel derecho
    const tabRag = document.getElementById('tab-rag');
    const tabArticles = document.getElementById('tab-articles');
    const panelRag = document.getElementById('panel-rag');
    const panelArticles = document.getElementById('panel-articles');

    function switchTab(tabName) {
      if (tabName === 'articles') {
        panelRag.classList.add('hidden');
        panelArticles.classList.remove('hidden');
        tabArticles.className = 'flex-1 py-2.5 text-xs font-semibold border-b-2 border-amber-500 text-amber-400 bg-slate-950/40 transition';
        tabRag.className = 'flex-1 py-2.5 text-xs font-semibold border-b-2 border-transparent text-slate-400 hover:text-slate-200 transition';
      } else {
        panelArticles.classList.add('hidden');
        panelRag.classList.remove('hidden');
        tabRag.className = 'flex-1 py-2.5 text-xs font-semibold border-b-2 border-amber-500 text-amber-400 bg-slate-950/40 transition';
        tabArticles.className = 'flex-1 py-2.5 text-xs font-semibold border-b-2 border-transparent text-slate-400 hover:text-slate-200 transition';
      }
    }
    tabRag.addEventListener('click', () => switchTab('rag'));
    tabArticles.addEventListener('click', () => switchTab('articles'));

    // 1. Verificación obligatoria de autenticación
    async function checkAuth() {
      try {
        const res = await fetch('/api/auth/me', { headers: { Accept: 'application/json' } });
        if (!res.ok) { window.location.href = '/login'; return; }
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

    // 2. Monitoreo en vivo de FreeLLMAPI
    async function checkAiHealth() {
      const badge = document.getElementById('ai-status-badge');
      const dot = document.getElementById('ai-status-dot');
      const text = document.getElementById('ai-status-text');
      try {
        const res = await fetch('/api/health/ai');
        const data = await res.json();
        if (res.ok && data.available) {
          dot.className = 'h-2 w-2 rounded-full bg-emerald-500';
          text.textContent = 'FreeLLMAPI: ' + (data.latencyMs || 0) + 'ms (' + (data.modelsCount || 0) + ' modelos)';
          badge.className = 'hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-emerald-800/80 bg-emerald-950/40 text-[11px] text-emerald-300';
        } else {
          dot.className = 'h-2 w-2 rounded-full bg-rose-500';
          text.textContent = 'FreeLLMAPI: Offline';
          badge.className = 'hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-rose-800/80 bg-rose-950/40 text-[11px] text-rose-300';
        }
      } catch {
        dot.className = 'h-2 w-2 rounded-full bg-rose-500';
        text.textContent = 'FreeLLMAPI: Sin respuesta';
      }
    }
    checkAiHealth();
    setInterval(checkAiHealth, 20000);

    // 3. Logout & Modal Contraseña
    document.getElementById('logout-btn').addEventListener('click', async () => {
      try { await fetch('/api/auth/logout', { method: 'POST' }); } catch {}
      sessionStorage.removeItem('otelax_token');
      window.location.href = '/login';
    });

    const pwdModal = document.getElementById('password-modal');
    document.getElementById('open-password-modal').addEventListener('click', () => pwdModal.classList.remove('hidden'));
    document.getElementById('close-pwd-modal').addEventListener('click', () => pwdModal.classList.add('hidden'));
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
          setTimeout(() => { pwdModal.classList.add('hidden'); msg.classList.add('hidden'); }, 1500);
        } else {
          throw new Error(data.message || 'Error actualizando contraseña');
        }
      } catch (err) {
        msg.className = 'mb-3 p-2 rounded text-xs bg-rose-950 text-rose-300 border border-rose-800';
        msg.textContent = err.message;
        msg.classList.remove('hidden');
      }
    });

    // 4. Visor Artículo por Artículo (sin truncar, directo desde PostgreSQL)
    const articlesList = document.getElementById('articles-list');
    const selectedCard = document.getElementById('selected-card');
    const articleFilterBar = document.getElementById('article-filter-bar');
    const articleFilterInput = document.getElementById('article-filter-input');
    const articleCountBadge = document.getElementById('article-count-badge');
    let currentArticles = [];

    function renderArticles(filterText = '') {
      const ft = String(filterText || '').trim().toLowerCase();
      const filtered = ft
        ? currentArticles.filter(a =>
            String(a.articuloNumero || '').toLowerCase().includes(ft) ||
            String(a.texto || '').toLowerCase().includes(ft)
          )
        : currentArticles;

      articleCountBadge.textContent = filtered.length + ' / ' + currentArticles.length + ' arts.';

      if (filtered.length === 0) {
        articlesList.innerHTML = '<div class="text-center p-6 text-xs text-slate-400">No se encontraron artículos con ese filtro.</div>';
        return;
      }

      articlesList.innerHTML = filtered.map(a =>
        '<div class="rounded-md border border-slate-800 bg-slate-950 p-3 space-y-1.5">' +
          '<div class="flex items-center justify-between gap-2 border-b border-slate-800/80 pb-1">' +
            '<span class="font-semibold text-amber-400 text-xs">' + escapeHtml(a.articuloNumero || ('Sección ' + (a.chunkIndex + 1))) + '</span>' +
            '<span class="font-mono text-[9px] text-slate-500">#' + (a.chunkIndex + 1) + '</span>' +
          '</div>' +
          '<div class="text-slate-100 text-[11.5px] leading-relaxed whitespace-pre-wrap">' + escapeHtml(a.texto) + '</div>' +
        '</div>'
      ).join('');
    }

    articleFilterInput.addEventListener('input', () => renderArticles(articleFilterInput.value));

    async function openNormativaArticles(identificador, fallbackNode = null) {
      switchTab('articles');
      articleFilterInput.value = '';
      articlesList.innerHTML = '<div class="text-center p-6 text-xs text-slate-400 animate-pulse">Cargando artículos íntegros desde PostgreSQL...</div>';

      try {
        const res = await fetch('/api/v1/normativas/' + encodeURIComponent(identificador) + '/articulos');
        if (res.status === 401) { window.location.href = '/login'; return; }

        if (!res.ok) {
          if (fallbackNode) {
            renderSelectedCard(fallbackNode);
          } else {
            selectedCard.innerHTML = '<div class="text-rose-300 text-xs">Normativa referenciada (' + escapeHtml(identificador) + ') aún no indexada con texto propio en PostgreSQL.</div>';
          }
          articleFilterBar.classList.add('hidden');
          articlesList.innerHTML = '<div class="text-center p-6 text-xs text-slate-400">Esta norma fue detectada como cita/referencia en otra ley. Usa "Actualizar Portales Oficiales" o busca una norma indexada.</div>';
          return;
        }

        const data = await res.json();
        renderSelectedCard(data.normativa);
        currentArticles = data.articulos || [];
        articleFilterBar.classList.remove('hidden');
        renderArticles('');
      } catch (err) {
        articlesList.innerHTML = '<div class="rounded border border-rose-800 bg-rose-950/50 p-2.5 text-xs text-rose-300">' + escapeHtml(err.message) + '</div>';
      }
    }

    function renderSelectedCard(node) {
      const isDerogada = node.estado === 'DEROGADA';
      const isModificada = node.estado === 'MODIFICADA';
      const cleanHref = safeUrl(node.urlFuente);
      selectedCard.className = 'space-y-1 rounded-md border border-slate-700 bg-slate-950 p-2.5 text-xs text-left';
      selectedCard.innerHTML =
        '<div class="flex items-center justify-between gap-2">' +
          '<span class="font-semibold text-white truncate">' + escapeHtml(node.titulo || node.label || node.identificador || node.id) + '</span>' +
          '<span class="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ' +
            (isDerogada ? 'bg-rose-950 text-rose-300' : isModificada ? 'bg-yellow-950 text-yellow-300' : 'bg-emerald-950 text-emerald-300') +
          '">' + escapeHtml(node.estado || 'VIGENTE') + '</span>' +
        '</div>' +
        '<div class="flex flex-wrap gap-x-3 text-[10px] text-slate-400">' +
          '<span>ID: ' + escapeHtml(node.identificador || node.id) + '</span>' +
          '<span>Fuero: ' + escapeHtml(node.fuero || 'GENERAL') + '</span>' +
          '<span>Tipo: ' + escapeHtml(node.tipo || '') + '</span>' +
        '</div>' +
        (node.vigenciaDetalle ? '<div class="text-[10px] text-slate-400 italic">' + escapeHtml(node.vigenciaDetalle) + '</div>' : '') +
        (cleanHref ? '<a href="' + escapeHtml(cleanHref) + '" target="_blank" rel="noopener noreferrer" class="inline-block text-[10px] text-sky-400 hover:text-sky-300 underline">Fuente oficial de respaldo &rarr;</a>' : '') +
        (isDerogada ? '<div class="mt-1 rounded bg-rose-900/40 p-1.5 text-[10px] text-rose-200">Alerta: Norma derogada.</div>' : '');
    }

    // 5. Grafo Real desde Neo4j con click ultra-responsivo
    const graphContainer = document.getElementById('graph-container');
    const graphEmpty = document.getElementById('graph-empty');
    const graphStats = document.getElementById('graph-stats');
    const fueroFilter = document.getElementById('fuero-filter');
    const graphSearch = document.getElementById('graph-search');
    let graphInstance = null;
    let currentHighlight = '';
    let selectedNodeId = null;

    function getNodeColor(node) {
      if (selectedNodeId && node.id === selectedNodeId) return '#f59e0b';
      if (currentHighlight) {
        const hay = ((node.label || '') + ' ' + (node.titulo || '') + ' ' + (node.id || '')).toLowerCase();
        if (!hay.includes(currentHighlight)) return '#1e293b';
        return '#f59e0b';
      }
      if (node.estado === 'DEROGADA') return '#f43f5e';
      if (node.estado === 'MODIFICADA') return '#eab308';
      if (node.tipo === 'SENTENCIA') return '#38bdf8';
      return '#10b981';
    }

    async function loadGraph() {
      const fuero = fueroFilter.value;
      const qs = fuero ? '?fuero=' + encodeURIComponent(fuero) : '';
      try {
        const res = await fetch('/api/v1/graph' + qs);
        if (res.status === 401) { window.location.href = '/login'; return; }
        const data = await res.json();

        const currentVal = fueroFilter.value;
        const fueros = data.fueros || [];
        if (fueros.length > 0) {
          fueroFilter.innerHTML = '<option value="">Todos los fueros</option>' +
            fueros.map(f => '<option value="' + escapeHtml(f) + '">' + escapeHtml(f) + '</option>').join('');
          fueroFilter.value = currentVal;
        }

        const totalNodes = data.stats?.totalNodes || 0;
        const totalLinks = data.stats?.totalLinks || 0;
        graphStats.textContent = totalNodes + ' nodos · ' + totalLinks + ' vínculos (' + (data.source || 'neo4j') + ')';

        if (totalNodes === 0) graphEmpty.classList.remove('hidden');
        else graphEmpty.classList.add('hidden');

        if (typeof ForceGraph !== 'undefined') {
          if (!graphInstance) {
            graphInstance = ForceGraph()(graphContainer)
              .nodeId('id')
              .nodeLabel(node => (node.label || node.id) + ' — ' + (node.titulo || '') + ' (Clic para leer artículos)')
              .nodeColor(getNodeColor)
              .nodePointerAreaPaint((node, color, ctx) => {
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.arc(node.x, node.y, 12, 0, 2 * Math.PI, false);
                ctx.fill();
              })
              .nodeCanvasObject((node, ctx, globalScale) => {
                const isSelected = selectedNodeId && node.id === selectedNodeId;
                const radius = isSelected ? 7.5 : 5;

                ctx.beginPath();
                ctx.arc(node.x, node.y, radius, 0, 2 * Math.PI, false);
                ctx.fillStyle = getNodeColor(node);
                ctx.fill();

                if (isSelected) {
                  ctx.lineWidth = 2 / globalScale;
                  ctx.strokeStyle = '#ffffff';
                  ctx.stroke();
                }

                const matchesHighlight = currentHighlight && ((node.label || '') + ' ' + (node.titulo || '') + ' ' + (node.id || '')).toLowerCase().includes(currentHighlight);
                if (isSelected || matchesHighlight || globalScale >= 1.15) {
                  const label = node.label || node.id;
                  const fontSize = Math.max(3, 11 / globalScale);
                  ctx.font = fontSize + 'px sans-serif';
                  ctx.textAlign = 'center';
                  ctx.textBaseline = 'top';
                  ctx.fillStyle = isSelected ? '#fde68a' : '#cbd5e1';
                  ctx.fillText(label, node.x, node.y + radius + 2);
                }
              })
              .linkDirectionalArrowLength(4)
              .linkDirectionalArrowRelPos(1)
              .linkCurvature(0.15)
              .linkColor(link => link.label === 'DEROGA' ? '#f43f5e' : link.label === 'MODIFICA' ? '#eab308' : '#334155')
              .linkLabel(link => link.label)
              .onNodeHover(node => {
                graphContainer.style.cursor = node ? 'pointer' : 'default';
              })
              .onNodeClick(node => {
                selectedNodeId = node.id;
                if (typeof node.x === 'number' && typeof node.y === 'number') {
                  graphInstance.centerAt(node.x, node.y, 350);
                }
                openNormativaArticles(node.id, node);
              });

            window.addEventListener('resize', () => {
              graphInstance.width(graphContainer.clientWidth).height(graphContainer.clientHeight);
            });
          }
          graphInstance.graphData({ nodes: data.nodes || [], links: data.links || [] });
          graphInstance.width(graphContainer.clientWidth).height(graphContainer.clientHeight);
        }
      } catch {
        graphStats.textContent = 'Error cargando grafo';
      }
    }

    fueroFilter.addEventListener('change', loadGraph);
    document.getElementById('refresh-graph-btn').addEventListener('click', loadGraph);
    graphSearch.addEventListener('input', () => {
      currentHighlight = graphSearch.value.trim().toLowerCase();
      if (graphInstance) graphInstance.nodeColor(getNodeColor);
    });
    loadGraph();

    // 6. Modal de Fuentes y Sincronización
    const syncModal = document.getElementById('sync-modal');
    const syncFeedback = document.getElementById('sync-feedback');
    let syncPollTimer = null;

    function openSyncModal() {
      syncModal.classList.remove('hidden');
      refreshSyncStatus();
    }
    document.getElementById('open-sync-modal').addEventListener('click', openSyncModal);
    document.getElementById('empty-sync-btn').addEventListener('click', openSyncModal);
    document.getElementById('close-sync-modal').addEventListener('click', () => syncModal.classList.add('hidden'));
    document.getElementById('btn-refresh-sync').addEventListener('click', refreshSyncStatus);

    async function refreshSyncStatus() {
      try {
        const res = await fetch('/api/v1/sync/status');
        if (!res.ok) return;
        const st = await res.json();
        document.getElementById('sync-total-norm').textContent = st.totals?.normativas ?? 0;
        document.getElementById('sync-total-chunks').textContent = st.totals?.chunks ?? 0;
        document.getElementById('sync-interval-label').textContent = (st.syncIntervalHours || 24) + 'h';

        const stateLabel = document.getElementById('sync-state-label');
        const syncDot = document.getElementById('sync-dot');
        const syncBtnLabel = document.getElementById('sync-btn-label');
        const disableBtns = Boolean(st.isRunning);

        document.getElementById('btn-sync-all').disabled = disableBtns;
        document.getElementById('btn-sync-zetti').disabled = disableBtns;
        document.getElementById('btn-sync-enrich').disabled = disableBtns;
        document.getElementById('btn-sync-doctrine').disabled = disableBtns;
        document.getElementById('btn-sync-official').disabled = disableBtns;

        if (st.isRunning) {
          stateLabel.textContent = 'Sincronizando...';
          stateLabel.className = 'text-sm font-semibold text-amber-400 animate-pulse';
          syncDot.className = 'h-2 w-2 rounded-full bg-amber-400 animate-ping';
          syncBtnLabel.textContent = 'Sync: ' + (st.activeSource || 'activo');
          if (!syncPollTimer) {
            syncPollTimer = setInterval(async () => {
              await refreshSyncStatus();
              await loadGraph();
            }, 4000);
          }
        } else {
          stateLabel.textContent = 'Al día';
          stateLabel.className = 'text-sm font-semibold text-emerald-400';
          syncDot.className = 'h-2 w-2 rounded-full bg-emerald-400';
          syncBtnLabel.textContent = 'Fuentes (' + (st.totals?.normativas ?? 0) + ')';
          if (syncPollTimer) {
            clearInterval(syncPollTimer);
            syncPollTimer = null;
            loadGraph();
          }
        }

        const fueroBox = document.getElementById('sync-by-fuero');
        fueroBox.innerHTML = (st.byFuero || []).length > 0
          ? st.byFuero.map(f => '<span class="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-slate-300">' + escapeHtml(f.fuero) + ': <strong class="text-amber-400">' + escapeHtml(f.count) + '</strong></span>').join('')
          : '<span class="text-slate-500">Sin datos indexados todavía.</span>';

        const histBox = document.getElementById('sync-history');
        histBox.innerHTML = (st.recentRuns || []).length > 0
          ? st.recentRuns.map(r => {
              const color = r.status === 'COMPLETED' ? 'text-emerald-400' : r.status === 'RUNNING' ? 'text-amber-400' : 'text-rose-400';
              return '<div class="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950 px-2.5 py-1.5">' +
                '<div class="truncate"><span class="font-semibold text-slate-200">' + escapeHtml(r.source) + '</span> ' +
                '<span class="' + color + ' font-mono text-[10px]">[' + escapeHtml(r.status) + ']</span> ' +
                (r.error_message ? '<span class="text-rose-300 text-[10px]">' + escapeHtml(r.error_message.slice(0, 80)) + '</span>' : '') +
                '</div>' +
                '<span class="shrink-0 font-mono text-[10px] text-slate-400">+' + (r.items_ingested || 0) + ' / =' + (r.items_skipped || 0) + '</span>' +
              '</div>';
            }).join('')
          : '<div class="text-slate-500">Sin ejecuciones registradas aún.</div>';
      } catch {}
    }

    async function triggerSync(target) {
      syncFeedback.className = 'mb-3 p-2 rounded text-xs bg-sky-950 text-sky-200 border border-sky-800';
      syncFeedback.textContent = 'Iniciando ' + target + '...';
      syncFeedback.classList.remove('hidden');
      try {
        const res = await fetch('/api/v1/sync/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ target })
        });
        const data = await res.json();
        syncFeedback.textContent = data.message || 'Ejecutando...';
        await refreshSyncStatus();
      } catch (err) {
        syncFeedback.className = 'mb-3 p-2 rounded text-xs bg-rose-950 text-rose-200 border border-rose-800';
        syncFeedback.textContent = err.message;
      }
    }

    document.getElementById('btn-sync-all').addEventListener('click', () => triggerSync('all'));
    document.getElementById('btn-sync-zetti').addEventListener('click', () => triggerSync('zetti'));
    document.getElementById('btn-sync-enrich').addEventListener('click', () => triggerSync('enrich_articles'));
    document.getElementById('btn-sync-doctrine').addEventListener('click', () => triggerSync('doctrine_pdfs'));
    document.getElementById('btn-sync-official').addEventListener('click', () => triggerSync('official'));

    document.getElementById('url-ingest-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const urlVal = document.getElementById('ingest-url-input').value.trim();
      const titleVal = document.getElementById('ingest-title-input').value.trim();
      const fueroVal = document.getElementById('ingest-fuero-input').value;
      const btn = document.getElementById('btn-ingest-url');
      if (!urlVal) return;

      btn.disabled = true;
      syncFeedback.className = 'mb-3 p-2 rounded text-xs bg-sky-950 text-sky-200 border border-sky-800';
      syncFeedback.textContent = 'Descargando e indexando ' + urlVal + '...';
      syncFeedback.classList.remove('hidden');

      try {
        const res = await fetch('/api/v1/ingest/url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: urlVal, titulo: titleVal || undefined, fuero: fueroVal })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Error ingestando URL');
        syncFeedback.className = 'mb-3 p-2 rounded text-xs bg-emerald-950 text-emerald-300 border border-emerald-800';
        syncFeedback.textContent = 'Ingestado: ' + (data.identificador || urlVal) + ' (' + (data.totalChunks || 0) + ' artículos/chunks).';
        document.getElementById('ingest-url-input').value = '';
        document.getElementById('ingest-title-input').value = '';
        await refreshSyncStatus();
        await loadGraph();
      } catch (err) {
        syncFeedback.className = 'mb-3 p-2 rounded text-xs bg-rose-950 text-rose-200 border border-rose-800';
        syncFeedback.textContent = err.message;
      } finally {
        btn.disabled = false;
      }
    });
    refreshSyncStatus();

    // 7. Búsqueda RAG Híbrida + Auditor Anti-Alucinaciones
    const ragForm = document.getElementById('rag-form');
    const ragQuery = document.getElementById('rag-query');
    const ragResults = document.getElementById('rag-results');
    const ragSubmit = document.getElementById('rag-submit');

    ragForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const q = ragQuery.value.trim();
      if (!q) return;

      switchTab('rag');
      ragSubmit.disabled = true;
      ragResults.innerHTML = '<div class="text-center p-6 text-xs text-slate-400 animate-pulse">Ejecutando Query Rewrite, búsqueda híbrida, reranking, síntesis (temp 0) y auditoría anti-alucinaciones...</div>';

      try {
        const res = await fetch('/api/v1/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: q, limit: 5, fuero: fueroFilter.value, includeSynthesis: true })
        });

        if (res.status === 401) { window.location.href = '/login'; return; }
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Error en búsqueda RAG');

        let html = '';

        if (data.rewrittenQuery && data.rewrittenQuery !== q) {
          html += '<div class="rounded border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 text-[10px] text-slate-400">' +
            '<span class="font-semibold text-amber-400">Query Rewrite:</span> ' + escapeHtml(data.rewrittenQuery) +
          '</div>';
        }

        if (data.respuestaForense) {
          const ver = data.verificacionForense;
          let badgeHtml = '';
          let warningHtml = '';
          if (ver) {
            if (ver.verificado) {
              badgeHtml = '<span class="rounded bg-emerald-950 border border-emerald-700 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-300">Citas Verificadas</span>';
            } else {
              badgeHtml = '<span class="rounded bg-rose-950 border border-rose-700 px-1.5 py-0.5 text-[9px] font-semibold text-rose-300">Con Observaciones</span>';
              const parts = [];
              if (ver.citasInvalidas?.length) parts.push('Citas fuera de rango: [' + ver.citasInvalidas.join('], [') + ']');
              if (ver.normasNoVerificadas?.length) parts.push('Normas no halladas en contexto: ' + ver.normasNoVerificadas.join(', '));
              if (ver.articulosNoVerificados?.length) parts.push('Artículos no hallados en contexto: ' + ver.articulosNoVerificados.join(', '));
              warningHtml = '<div class="rounded bg-rose-950/70 border border-rose-800/80 p-2 text-[10px] text-rose-200">Auditoría Anti-Alucinación: ' + escapeHtml(parts.join(' · ')) + '</div>';
            }
          }

          html += '<div class="rounded-lg border border-amber-500/40 bg-amber-950/20 p-3 text-xs space-y-2">' +
            '<div class="flex flex-wrap items-center justify-between gap-2">' +
              '<span class="font-semibold text-amber-400">Síntesis Forense IA</span>' +
              '<div class="flex items-center gap-1.5">' +
                badgeHtml +
                (data.modelUsed ? '<span class="rounded bg-slate-900 border border-slate-700 px-1.5 py-0.5 font-mono text-[9px] text-slate-300">' + escapeHtml(data.modelUsed) + '</span>' : '') +
              '</div>' +
            '</div>' +
            warningHtml +
            '<div class="text-slate-100 text-[11.5px] leading-relaxed whitespace-pre-wrap">' + escapeHtml(data.respuestaForense) + '</div>' +
          '</div>';
        }

        const items = data.resultados || [];
        if (items.length === 0) {
          html += '<div class="text-center p-4 text-xs text-slate-400">No se encontraron artículos coincidentes.</div>';
        } else {
          html += items.map((item, idx) => {
            const normId = item.normativa?.identificador || '';
            return '<div class="rounded-md border border-slate-800 bg-slate-950 p-3 text-xs space-y-1.5">' +
              '<div class="flex items-start justify-between gap-2">' +
                '<span class="font-semibold text-sky-400 text-[11px]">[' + (idx + 1) + '] ' + escapeHtml(item.normativa?.titulo || normId) + '</span>' +
                '<span class="shrink-0 font-mono text-[10px] text-emerald-400">' + ((item.scoreSimilitud || 0) * 100).toFixed(0) + '%</span>' +
              '</div>' +
              '<div class="flex flex-wrap gap-2 text-[10px] text-slate-400">' +
                '<span class="font-semibold text-amber-300">' + escapeHtml(item.articulo || '') + '</span>' +
                '<span>&bull; ' + escapeHtml(item.normativa?.fuero || '') + '</span>' +
                '<span>&bull; ' + escapeHtml(item.normativa?.estadoVigencia || '') + '</span>' +
              '</div>' +
              '<div class="text-slate-200 text-[11.5px] leading-relaxed whitespace-pre-wrap">' + escapeHtml(item.texto) + '</div>' +
              (item.redJuridica?.alertaDerogacion ? '<div class="rounded bg-rose-950/80 px-2 py-1 text-[10px] text-rose-300">Alerta de Derogación' + (item.redJuridica.derogadaPor?.length ? ': ' + escapeHtml(item.redJuridica.derogadaPor.join(', ')) : '') + '</div>' : '') +
              '<div class="pt-1 flex flex-wrap gap-3 items-center">' +
                '<button data-open-norm="' + escapeHtml(normId) + '" class="btn-open-norm rounded border border-amber-500/40 bg-amber-950/30 hover:bg-amber-900/50 px-2 py-1 text-[10px] font-medium text-amber-300 transition">Leer ley completa (artículo por artículo)</button>' +
              '</div>' +
            '</div>';
          }).join('');
        }

        ragResults.innerHTML = html;
        ragResults.querySelectorAll('.btn-open-norm').forEach(btn => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-open-norm');
            if (id) openNormativaArticles(id);
          });
        });
      } catch (err) {
        ragResults.innerHTML = '<div class="rounded border border-rose-800 bg-rose-950/50 p-2.5 text-xs text-rose-300">' + escapeHtml(err.message) + '</div>';
      } finally {
        ragSubmit.disabled = false;
      }
    });
  </script>
</body>
</html>`;
}

module.exports = { renderDashboardView };
