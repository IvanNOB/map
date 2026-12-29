  function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // ─── Auth ───────────────────────────────────────────────────────────────────

  async function checkAuth() {
    if (!token) {
      showLogin();
      return;
    }
    try {
      const res = await fetch('/api/auth/me', { headers: apiHeaders() });
      if (res.ok) {
        currentUser = (await res.json()).user;
        showApp();
      } else {
        showLogin();
      }
    } catch {
      showLogin();
    }
  }

  function showLogin() {
    closeAiAssistant();
    loginScreen.classList.remove('hidden');
    app.classList.add('hidden');
  }

  function showApp() {
    loginScreen.classList.add('hidden');
    app.classList.remove('hidden');
    userName.textContent = currentUser.name;
    loadData();
    initSocket();
    autoCleanOldOrders();
    showGhostWelcome();
    // Request notification permission + subscribe to push
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
    if (window.enablePush) window.enablePush(token);
  }

  // ─── Auto-limpieza diaria de pedidos viejos ─────────────────────────────────
  // Al iniciar sesión: guarda cierre de caja del dia anterior y archiva pedidos
  async function autoCleanOldOrders() {
    const todayStr = new Date().toISOString().slice(0, 10);
    const cleanKey = 'auto_clean_' + todayStr;
    // Solo ejecutar una vez por día
    if (localStorage.getItem(cleanKey)) return;
    try {
      // 1. Guardar cierre de caja del dia anterior automaticamente
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yesterdayStr = yesterday.toISOString().slice(0, 10);
      try {
        await apiFetch('/api/reports/save-cash-close', {
          method: 'POST',
          body: JSON.stringify({ date: yesterdayStr })
        });
      } catch (e) { /* si falla el cierre, no bloquear la limpieza */ }

      // 2. Archivar pedidos entregados/cancelados de dias anteriores
      const res = await apiFetch('/api/orders/auto-clean', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        localStorage.setItem(cleanKey, 'true');
        if (data.archived > 0) {
          showToast('📦 Dia nuevo: se archivaron ' + data.archived + ' pedidos anteriores. Cierre de caja guardado.', 'info');
        }
      }
    } catch (e) { /* silently fail */ }
  }

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.textContent = '';
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (res.ok) {
        token = data.token;
        localStorage.setItem('token', token);
        currentUser = data.user;
        showApp();
      } else {
        loginError.textContent = data.error || 'Error al iniciar sesion';
      }
    } catch (err) {
      loginError.textContent = 'Error de conexion';
    }
  });

  function logout() {
    token = '';
    localStorage.removeItem('token');
    currentUser = null;
    if (socket) { socket.disconnect(); socket = null; }
    showLogin();
  }

  btnLogout.addEventListener('click', async () => {
    try { await apiFetch('/api/auth/logout', { method: 'POST' }); } catch {}
    logout();
  });

  // ─── Navbar Tools Dropdown ──────────────────────────────────────────────────

  const toolsDropdown = document.getElementById('tools-dropdown');
  const btnToolsToggle = document.getElementById('btn-tools-toggle');
  if (toolsDropdown && btnToolsToggle) {
    btnToolsToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = toolsDropdown.classList.toggle('open');
      btnToolsToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });
    document.addEventListener('click', (e) => {
      if (!toolsDropdown.contains(e.target)) {
        toolsDropdown.classList.remove('open');
        btnToolsToggle.setAttribute('aria-expanded', 'false');
      }
    });
    // Cierra el menu al elegir una opcion (los botones internos abren sus propios paneles)
    document.getElementById('tools-menu')?.addEventListener('click', () => {
      toolsDropdown.classList.remove('open');
      btnToolsToggle.setAttribute('aria-expanded', 'false');
    });
  }

  // ─── Refresh Button ─────────────────────────────────────────────────────────

  const btnRefresh = document.getElementById('btn-refresh');
  if (btnRefresh) {
    btnRefresh.addEventListener('click', async () => {
      btnRefresh.disabled = true;
      btnRefresh.style.opacity = '0.5';
      btnRefresh.style.animation = 'spin 0.8s linear infinite';
      try {
        await loadData();
        showToast('Datos actualizados', 'success');
      } catch {
        showToast('Error al refrescar', 'error');
      } finally {
        btnRefresh.disabled = false;
        btnRefresh.style.opacity = '1';
        btnRefresh.style.animation = '';
      }
    });
  }

  // ─── OpenAI monitoring assistant ───────────────────────────────────────────

  function openAiAssistant() {
    if (!aiAssistant || !aiBackdrop) return;
    aiPreviousFocus = document.activeElement;
    aiAssistant.classList.remove('hidden');
    aiBackdrop.classList.remove('hidden');
    aiAssistant.setAttribute('aria-hidden', 'false');
    const navbar = app.querySelector('.navbar');
    const main = app.querySelector('main');
    if (navbar) navbar.inert = true;
    if (main) main.inert = true;
    document.body.style.overflow = 'hidden';
    setTimeout(() => aiQuestion && aiQuestion.focus(), 0);
    refreshAiStatus();
  }

  function closeAiAssistant() {
    if (!aiAssistant || !aiBackdrop) return;
    aiRequestSequence += 1;
    if (aiRequestController) aiRequestController.abort();
    aiRequestController = null;
    setAiBusy(false);
    aiAssistant.classList.add('hidden');
    aiBackdrop.classList.add('hidden');
    aiAssistant.setAttribute('aria-hidden', 'true');
    const navbar = app.querySelector('.navbar');
    const main = app.querySelector('main');
    if (navbar) navbar.inert = false;
    if (main) main.inert = false;
    document.body.style.overflow = '';
    if (aiPreviousFocus && !app.classList.contains('hidden')) aiPreviousFocus.focus();
    aiPreviousFocus = null;
  }

  async function refreshAiStatus() {
    const dot = aiAssistant && aiAssistant.querySelector('.ai-status-dot');
    const label = document.getElementById('ai-connection-status');
    if (!dot) return;
    try {
      const res = await apiFetch('/api/assistant/status');
      const data = await res.json();
      const configured = res.ok && data.configured;
      dot.classList.toggle('offline', !configured);
      dot.title = configured ? 'OpenAI configurado' : 'Falta configurar OPENAI_API_KEY';
      if (label) label.textContent = configured ? 'OpenAI listo · modo solo lectura' : 'OpenAI pendiente de configuración';
    } catch {
      dot.classList.add('offline');
      dot.title = 'No se pudo comprobar OpenAI';
      if (label) label.textContent = 'No se pudo comprobar OpenAI';
    }
  }

  function minutesSince(value) {
    const time = value ? new Date(value).getTime() : NaN;
    if (!Number.isFinite(time)) return 0;
    return Math.max(0, Math.round((Date.now() - time) / 60000));
  }

  function nearestAvailableDrivers(order, sourceDrivers) {
    if (order.pickup_lat == null || order.pickup_lng == null) return [];
    return sourceDrivers
      .filter((driver) => driver.status === 'available' && driver.lat != null && driver.lng != null)
      .map((driver) => ({
        name: driver.name,
        distance_km: Number(haversineKm(order.pickup_lat, order.pickup_lng, driver.lat, driver.lng).toFixed(1)),
      }))
      .sort((a, b) => a.distance_km - b.distance_km)
      .slice(0, 3);
  }

  function buildAssistantContext(sourceOrders = orders, sourceDrivers = drivers) {
    const activeStatuses = new Set(['pending', 'assigned', 'picked_up', 'on_the_way']);
    return {
      orders: sourceOrders.map((order) => ({
        code: order.code,
        status: order.status,
        assigned_to: (sourceDrivers.find((driver) => driver.id === order.driver_id) || {}).name || null,
        age_minutes: minutesSince(order.created_at),
        estimated_minutes: Number(order.estimated_minutes) || 0,
        amount: Number(order.amount) || 0,
        scheduled: Boolean(order.scheduled_at),
        nearest_available: order.status === 'pending' ? nearestAvailableDrivers(order, sourceDrivers) : [],
      })),
      drivers: sourceDrivers.map((driver) => ({
        name: driver.name,
        status: driver.status,
        last_seen_minutes: minutesSince(driver.last_seen),
        speed_kmh: Number(driver.speed) || 0,
        deliveries_today: Number(driver.deliveries_today) || 0,
        active_orders: sourceOrders.filter((order) => order.driver_id === driver.id && activeStatuses.has(order.status)).length,
      })),
    };
  }

