/* ─── Driver App JavaScript ───────────────────────────────────────────────── */

(function () {
  'use strict';

  // ─── State ──────────────────────────────────────────────────────────────────
  let token = localStorage.getItem('driver_token') || '';
  let currentUser = null;
  let orders = [];
  let socket = null;
  let map = null;
  let positionMarker = null;
  let watchId = null;
  let sharing = false;
  let orderMarkers = [];
  let baseLayers = null;
  let dchatMessages = [];
  let driverRoutePolyline = null;
  let lastRouteTs = 0;

  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 2: DISTANCE/TIME ETA CACHE
  // ═══════════════════════════════════════════════════════════════════════════════
  const etaCache = {}; // key: "orderId_lat_lng" => { ts, distanceKm, minutes }

  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 10: ANIMATED DASHED ROUTE LINE STATE
  // ═══════════════════════════════════════════════════════════════════════════════
  let routeAnimInterval = null;
  let routeDashOffset = 0;


  // ─── OSRM Routing ──────────────────────────────────────────────────────────
  async function osrmRoute(lat1, lng1, lat2, lng2) {
    try {
      var url = 'https://router.project-osrm.org/route/v1/driving/' + lng1 + ',' + lat1 + ';' + lng2 + ',' + lat2 + '?overview=full&geometries=geojson';
      var res = await fetch(url);
      if (!res.ok) return null;
      var data = await res.json();
      var r = data.routes && data.routes[0];
      if (!r) return null;
      return { distanceKm: r.distance / 1000, minutes: r.duration / 60, latlngs: r.geometry.coordinates.map(function (c) { return [c[1], c[0]]; }) };
    } catch (e) { return null; }
  }


  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 10: ANIMATED DASHED ROUTE LINE
  // Draw the fastest route with animated "marching ants" dashes
  // ═══════════════════════════════════════════════════════════════════════════════
  async function updateDriverRoute(curLat, curLng) {
    if (!map) return;
    const active = orders.find(function (o) { return ['assigned', 'picked_up', 'on_the_way'].includes(o.status); });
    if (!active) {
      if (driverRoutePolyline) { map.removeLayer(driverRoutePolyline); driverRoutePolyline = null; }
      if (routeAnimInterval) { clearInterval(routeAnimInterval); routeAnimInterval = null; }
      return;
    }
    const toPickup = active.status === 'assigned';
    const tLat = toPickup ? active.pickup_lat : active.dropoff_lat;
    const tLng = toPickup ? active.pickup_lng : active.dropoff_lng;
    if (tLat == null || tLng == null) return;

    // Throttle route recalculation to once every 20s
    const now = Date.now();
    if (now - lastRouteTs < 20000) return;
    lastRouteTs = now;

    const route = await osrmRoute(curLat, curLng, tLat, tLng);
    if (!route || !map) return;
    if (driverRoutePolyline) map.removeLayer(driverRoutePolyline);
    if (routeAnimInterval) { clearInterval(routeAnimInterval); routeAnimInterval = null; }

    driverRoutePolyline = L.polyline(route.latlngs, {
      color: toPickup ? '#22c55e' : '#3b82f6',
      weight: 5,
      opacity: 0.8,
      dashArray: '12, 8',
      dashOffset: '0'
    }).addTo(map);

    // Animate the dashes ("marching ants" effect)
    routeDashOffset = 0;
    routeAnimInterval = setInterval(function () {
      routeDashOffset -= 1;
      if (driverRoutePolyline && driverRoutePolyline._path) {
        driverRoutePolyline._path.style.strokeDashoffset = routeDashOffset + 'px';
      }
    }, 100);
  }


  // ─── Pin icons ──────────────────────────────────────────────────────────────
  function pinIcon(kind, emoji) {
    return L.divIcon({
      className: '',
      html: '<div class="pin pin-' + kind + '"><span>' + emoji + '</span></div>',
      iconSize: [28, 28],
      iconAnchor: [14, kind === 'driver' ? 14 : 28],
      popupAnchor: [0, kind === 'driver' ? -14 : -28],
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 5: AUTO DARK/LIGHT MODE
  // Apply theme based on time of day unless user manually set a preference.
  // ═══════════════════════════════════════════════════════════════════════════════
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
    var btn = document.getElementById('btn-theme');
    if (btn) btn.textContent = theme === 'light' ? '☀️ Cambiar tema' : '🌙 Cambiar tema';
  }

  function autoThemeCheck() {
    if (localStorage.getItem('theme_manual') === 'true') return;
    var hour = new Date().getHours();
    var autoTheme = (hour >= 6 && hour < 18) ? 'light' : 'dark';
    applyTheme(autoTheme);
  }

  // Apply on load
  if (localStorage.getItem('theme_manual') === 'true') {
    applyTheme(localStorage.getItem('theme') || 'dark');
  } else {
    autoThemeCheck();
  }
  // Re-check every 60 seconds
  setInterval(autoThemeCheck, 60000);

  document.addEventListener('click', function (e) {
    if (e.target && e.target.id === 'btn-theme') {
      var cur = document.documentElement.getAttribute('data-theme');
      var next = cur === 'light' ? 'dark' : 'light';
      applyTheme(next);
      // Mark as manual preference
      localStorage.setItem('theme_manual', 'true');
    }
  });


  // ─── DOM References ─────────────────────────────────────────────────────────
  var loginScreen = document.getElementById('login-screen');
  var app = document.getElementById('app');
  var loginForm = document.getElementById('login-form');
  var loginError = document.getElementById('login-error');
  var driverName = document.getElementById('driver-name');
  var btnLogout = document.getElementById('btn-logout');
  var toastContainer = document.getElementById('toast-container');
  var driverOrders = document.getElementById('driver-orders');
  var toggleOnline = document.getElementById('toggle-online');
  var statusLabel = document.getElementById('status-label');
  var consentLocation = document.getElementById('consent-location');
  var btnShareLocation = document.getElementById('btn-share-location');
  var btnStopLocation = document.getElementById('btn-stop-location');
  var gpsReadout = document.getElementById('gps-readout');

  // ─── Helpers ────────────────────────────────────────────────────────────────

  function apiHeaders() {
    return {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + token,
    };
  }

  async function apiFetch(url, opts) {
    opts = opts || {};
    opts.headers = Object.assign({}, apiHeaders(), opts.headers || {});
    var res = await fetch(url, opts);
    if (res.status === 401) {
      logout();
      throw new Error('No autorizado');
    }
    return res;
  }

  function showToast(message, type) {
    type = type || 'info';
    var toast = document.createElement('div');
    toast.className = 'toast ' + type;
    toast.textContent = message;
    toastContainer.appendChild(toast);
    setTimeout(function () { toast.remove(); }, 4000);
  }

  function statusLabelText(status) {
    var labels = {
      pending: 'Pendiente',
      assigned: 'Asignado',
      picked_up: 'Recogido',
      on_the_way: 'En Camino',
      delivered: 'Entregado',
      cancelled: 'Cancelado',
    };
    return labels[status] || status;
  }

  function nextAction(status) {
    var actions = {
      assigned: { next: 'picked_up', label: 'Recogido' },
      picked_up: { next: 'on_the_way', label: 'En Camino' },
      on_the_way: { next: 'delivered', label: 'Entregado' },
    };
    return actions[status] || null;
  }

  function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }


  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 1: VIBRATION + GHOST SOUND ON NEW ORDER
  // Play a spooky descending tone (600Hz→300Hz) and vibrate on order:assigned
  // ═══════════════════════════════════════════════════════════════════════════════
  function playGhostSound() {
    try {
      var AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      var ctx = new AudioContext();
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(600, ctx.currentTime);
      osc.frequency.linearRampToValueAtTime(300, ctx.currentTime + 0.5);
      gain.gain.setValueAtTime(0.4, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.6);
    } catch (e) { /* Web Audio not supported */ }
  }

  function vibrateNewOrder() {
    if (navigator.vibrate) {
      navigator.vibrate([200, 100, 200, 100, 400]);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 7: SOS BUTTON
  // Sends driver:sos socket event with current position, vibrates long
  // ═══════════════════════════════════════════════════════════════════════════════
  async function sendSOS() {
    const status = document.getElementById('sos-result');
    const confirmButton = document.getElementById('sos-confirm');
    if (!socket?.connected) {
      status.textContent = 'Sin conexión con la central.';
      return;
    }
    confirmButton.disabled = true;
    status.textContent = 'Enviando alerta…';
    const position = sharing && lastPos ? {lat:lastPos.lat,lng:lastPos.lng} : {};
    try {
      const result = await socket.timeout(6000).emitWithAck('driver:sos', position);
      status.textContent = result?.ok
        ? (result.dispatchers ? 'Alerta enviada a la central.' : 'Servidor recibió la alerta. No hay paneles de central conectados.')
        : 'No se pudo enviar la alerta.';
      if (result?.ok) navigator.vibrate?.(1000);
    } catch {
      status.textContent = 'No se confirmó el envío. Revisa tu conexión.';
    } finally {
      confirmButton.disabled = false;
    }
  }

  // ─── Auth ───────────────────────────────────────────────────────────────────

  async function checkAuth() {
    if (!token) {
      showLogin();
      return;
    }
    try {
      var res = await fetch('/api/auth/me', { headers: apiHeaders() });
      if (res.ok) {
        currentUser = (await res.json()).user;
        if (currentUser.role !== 'driver') {
          showLogin();
          return;
        }
        showApp();
      } else {
        showLogin();
      }
    } catch (e) {
      console.error("No se pudo iniciar la interfaz del repartidor",e);
      showLogin();
    }
  }

  function showLogin() {
    loginScreen.classList.remove('hidden');
    app.classList.add('hidden');
  }

  function showApp() {
    loginScreen.classList.add('hidden');
    app.classList.remove('hidden');
    driverName.textContent = 'Hola, ' + currentUser.name;
    document.getElementById('ride-id').textContent = 'Repartidor #' + currentUser.id;
    document.getElementById('ride-profile').textContent = currentUser.name;
    loadOrders();
    initSocket();
    initMap();
    loadDriverChat();
    loadEarnings();
    initSOSButton();
    initBatteryMonitor();
    initActiveOrderBar();
    document.querySelector('[data-panel="panel-semana"]').onclick = loadWeeklyEarnings;
    scheduleEndOfDaySummary();
    showTutorialIfNeeded();
    // Request notification permission + subscribe to push
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
    if (window.enablePush) window.enablePush(token);
    // En el APK: pedir permiso de notificaciones nativas
    var ln = localNotifPlugin();
    if (ln && ln.requestPermissions) { try { ln.requestPermissions(); } catch (e) {} }
  }

  loginForm.addEventListener('submit', async function (e) {
    e.preventDefault();
    loginError.textContent = '';
    var email = document.getElementById('login-email').value.trim();
    var password = document.getElementById('login-password').value;

    try {
      var res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email, password: password }),
      });
      var data = await res.json();
      if (res.ok) {
        if (data.user.role !== 'driver') {
          loginError.textContent = 'Esta app es solo para repartidores';
          return;
        }
        token = data.token;
        localStorage.setItem('driver_token', token);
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
    stopSharing();
    consentLocation.checked = false;
    btnShareLocation.disabled = true;
    token = '';
    localStorage.removeItem('driver_token');
    currentUser = null;
    if (socket) { socket.disconnect(); socket = null; }
    showLogin();
  }

  btnLogout.addEventListener('click', async function () {
    try { await apiFetch('/api/auth/logout', { method: 'POST' }); } catch (e) {}
    logout();
  });


  // ─── Refresh Button ─────────────────────────────────────────────────────────

  var btnRefreshDriver = document.getElementById('btn-refresh-driver');
  if (btnRefreshDriver) {
    btnRefreshDriver.addEventListener('click', async function () {
      btnRefreshDriver.disabled = true;
      btnRefreshDriver.style.opacity = '0.5';
      btnRefreshDriver.style.transition = 'transform 0.3s';
      btnRefreshDriver.style.transform = 'rotate(360deg)';
      try {
        await loadOrders();
        await loadEarnings();
        showToast('Pedidos actualizados', 'success');
      } catch (e) {
        showToast('Error al refrescar', 'error');
      } finally {
        btnRefreshDriver.disabled = false;
        btnRefreshDriver.style.opacity = '1';
        btnRefreshDriver.style.transform = '';
      }
    });
  }


  // ─── Orders ─────────────────────────────────────────────────────────────────

  var lastOrdersJSON = '';

  async function loadOrders() {
    try {
      var res = await apiFetch('/api/orders');
      if (res.ok) {
        var newOrders = await res.json();
        var newJSON = JSON.stringify(newOrders);
        // Solo re-renderizar si los datos cambiaron
        if (newJSON === lastOrdersJSON) return;
        lastOrdersJSON = newJSON;
        orders = newOrders;
        lastRouteTs = 0;
        renderOrders();
        updateActiveOrderBar();
        if (lastPos) updateDriverRoute(lastPos.lat, lastPos.lng);
      }
    } catch (e) {}
  }

  function renderOrders() {
    driverOrders.innerHTML = '';
    var active = orders.filter(function (o) { return o.status !== 'delivered' && o.status !== 'cancelled'; });
    var delivered = orders.filter(function (o) { return o.status === 'delivered'; });

    renderRideHome(active[0]);

    // Update active orders count in stats
    var activeEl = document.getElementById('stat-active-orders');
    if (activeEl) activeEl.textContent = active.length;

    if (active.length === 0 && delivered.length === 0) {
      driverOrders.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:1rem;">No tienes pedidos asignados</p>';
      return;
    }

    active.forEach(function (order, idx) { renderOrderCard(order, idx); });

    if (delivered.length > 0) {
      var divider = document.createElement('h4');
      divider.textContent = 'Completados';
      divider.style.cssText = 'color:var(--text-muted);font-size:0.85rem;margin:1rem 0 0.5rem;';
      driverOrders.appendChild(divider);
      delivered.slice(0, 3).forEach(function (order) { renderOrderCard(order); });
    }

    renderOrderMarkers();
    // FEATURE 2: calculate ETA for active orders
    computeETAsForOrders(active);
    // FEATURE 11: mark urgent orders
    markUrgentOrders();
  }


  function renderRideHome(order) {
    const card = document.getElementById('ride-order');
    const steps = document.getElementById('ride-steps');
    document.getElementById('ride-progress').textContent = order ? statusLabelText(order.status) : 'Sin pedido activo';
    steps.replaceChildren();
    if (!order) {
      card.innerHTML = '<header><strong>Pedido en curso</strong></header><p>No tienes pedidos asignados.</p>';
      return;
    }
    const address = escapeHtml(order.dropoff_address || 'Dirección pendiente');
    const pickup = escapeHtml(order.pickup_address || 'Dirección pendiente');
    const payment = order.payment_method === 'card' ? 'Transferencia' : 'Efectivo';
    const phone = String(order.customer_phone || '').replace(/[^0-9+]/g, '');
    card.innerHTML = `<header><strong>◇ Pedido en curso</strong><b>#${escapeHtml(order.code)}</b></header>
      <div class="ride-address"><b>● Recoger en</b><span>${pickup}</span></div>
      <div class="ride-address ride-drop"><b>◆ Entregar en</b><span><strong>${escapeHtml(order.customer_name)}</strong> · ${address}${phone ? ' <a href="tel:'+phone+'" aria-label="Llamar al cliente">☎</a>' : ''}</span></div>
      <footer><span>${escapeHtml(order.items || 'Artículos sin detalle')}</span><strong>${payment} · ${Number(order.amount || 0).toLocaleString('es-CO',{style:'currency',currency:'COP',maximumFractionDigits:0})}</strong><small data-eta-order="${Number(order.id)}"></small></footer>`;
    const action = nextAction(order.status);
    for (const [status, label] of [['picked_up','Recogido'],['on_the_way','En ruta'],['delivered','Entregado']]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.disabled = action?.next !== status;
      if (!button.disabled) button.onclick = () => updateOrderStatus(order.id, status);
      steps.append(button);
    }
  }

  navigator.getBattery?.().then(battery => {
    const render = () => { document.getElementById('ride-battery').textContent = Math.round(battery.level * 100) + '%'; };
    battery.addEventListener('levelchange',render);
    render();
  }).catch(() => {});

  document.querySelectorAll('[data-ride-message]').forEach(button => {
    button.addEventListener('click', () => {
      if (!socket?.connected) { showToast('Chat sin conexión'); return; }
      socket.emit('chat:send', { body: button.dataset.rideMessage });
    });
  });

  // Colores para diferenciar pedidos por orden de prioridad
  var orderColors = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#3b82f6', '#8b5cf6', '#ec4899'];

  function renderOrderCard(order, idx) {
    var card = document.createElement('div');
    var colorIdx = (typeof idx === 'number') ? idx % orderColors.length : 0;
    var color = orderColors[colorIdx];
    card.className = 'driver-order-card';
    card.setAttribute('data-order-id', order.id);
    card.style.borderLeft = '4px solid ' + color;
    var action = nextAction(order.status);

    // Navigation target: go to pickup while assigned, to dropoff once picked up
    var navBtn = '';
    var toPickup = order.status === 'assigned';
    var navLat = toPickup ? order.pickup_lat : order.dropoff_lat;
    var navLng = toPickup ? order.pickup_lng : order.dropoff_lng;
    if (navLat && navLng) {
      var navUrl = 'https://www.google.com/maps/dir/?api=1&destination=' + navLat + ',' + navLng + '&travelmode=driving';
      navBtn = '<a class="btn btn-nav btn-sm" href="' + navUrl + '" target="_blank" rel="noopener">🧭 Navegar</a>';
    }

    // Contact the customer via WhatsApp / call
    var contactBtns = '';
    if (order.customer_phone) {
      var digits = String(order.customer_phone).replace(/[^0-9]/g, '');
      if (digits) {
        var waMsg = encodeURIComponent('Hola! Soy tu repartidor de Servicio Ghost con tu pedido ' + order.code + '.');
        contactBtns =
          '<a class="btn btn-whatsapp btn-sm" href="https://wa.me/' + digits + '?text=' + waMsg + '" target="_blank" rel="noopener">💬 WA</a>' +
          '<a class="btn btn-outline btn-sm" href="tel:' + digits + '">📞</a>';
      }
    }

    // Main action button (big)
    var mainActionHtml = '';
    if (action) {
      var actionClass = action.next === 'picked_up' ? 'action-pickup' : action.next === 'on_the_way' ? 'action-enroute' : 'action-deliver';
      var actionEmoji = action.next === 'picked_up' ? '📦 ' : action.next === 'on_the_way' ? '🛵 ' : '✅ ';
      mainActionHtml = '<button class="order-main-action ' + actionClass + '" data-order-id="' + order.id + '" data-next-status="' + action.next + '">' + actionEmoji + escapeHtml(action.label) + '</button>';
    }

    // FEATURE 2: ETA placeholder span
    var etaSpan = '<span class="data-eta" data-eta-order="' + order.id + '" style="font-size:0.72rem;color:var(--text-muted);display:block;margin-top:0.3rem;"></span>';

    card.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:0.4rem;">' +
        '<div style="display:flex;align-items:center;gap:0.4rem;">' +
          '<span style="background:' + color + ';color:#fff;font-weight:bold;font-size:0.7rem;width:20px;height:20px;border-radius:50%;display:flex;align-items:center;justify-content:center;">' + (typeof idx === 'number' ? idx + 1 : '') + '</span>' +
          '<span class="order-code">' + escapeHtml(order.code) + '</span>' +
        '</div>' +
        '<span class="badge badge-' + escapeHtml(order.status) + '">' + escapeHtml(statusLabelText(order.status)) + '</span>' +
      '</div>' +
      '<div class="order-detail"><strong>' + escapeHtml(order.customer_name) + '</strong></div>' +
      '<div class="order-detail">🟢 ' + escapeHtml(order.pickup_address || '-') + '</div>' +
      '<div class="order-detail">🔴 ' + escapeHtml(order.dropoff_address || '-') + '</div>' +
      (order.amount ? '<div class="order-detail" style="color:var(--gold);font-weight:600;">💰 $' + escapeHtml(String(order.amount)) + '</div>' : '') +
      etaSpan +
      mainActionHtml +
      (order.status !== 'delivered' ? '<div class="order-secondary-actions">' + navBtn + contactBtns + '</div>' : '<span class="badge badge-delivered" style="margin-top:0.5rem;">✅ Completado</span>');

    driverOrders.appendChild(card);

    // Bind main action button
    var btn = card.querySelector('[data-order-id][data-next-status]');
    if (btn) {
      btn.addEventListener('click', function () { updateOrderStatus(btn.dataset.orderId, btn.dataset.nextStatus); });
    }

    // FEATURE 9: Swipe to change status
    if (action) {
      initSwipeOnCard(card, order.id, action.next);
    }
  }


  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 9: SWIPE TO CHANGE STATUS
  // If user swipes right >100px on a card, trigger next status change
  // ═══════════════════════════════════════════════════════════════════════════════
  function initSwipeOnCard(card, orderId, nextStatus) {
    var startX = 0;
    var startY = 0;
    var swiping = false;

    card.addEventListener('touchstart', function (e) {
      var touch = e.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      swiping = true;
    }, { passive: true });

    card.addEventListener('touchmove', function (e) {
      if (!swiping) return;
      var touch = e.touches[0];
      var dx = touch.clientX - startX;
      var dy = Math.abs(touch.clientY - startY);
      // If vertical scroll is more dominant, cancel swipe
      if (dy > 30 && dy > Math.abs(dx)) { swiping = false; card.style.transform = ''; return; }
      if (dx > 0) {
        card.style.transform = 'translateX(' + Math.min(dx, 150) + 'px)';
        card.style.transition = 'none';
      }
    }, { passive: true });

    card.addEventListener('touchend', function (e) {
      if (!swiping) { card.style.transform = ''; return; }
      var touch = e.changedTouches[0];
      var dx = touch.clientX - startX;
      swiping = false;
      if (dx > 100) {
        // Green flash + slide out
        card.style.transition = 'transform 0.3s, background 0.3s';
        card.style.transform = 'translateX(300px)';
        card.style.background = 'rgba(34,197,94,0.3)';
        setTimeout(function () {
          updateOrderStatus(orderId, nextStatus);
        }, 300);
      } else {
        card.style.transition = 'transform 0.2s';
        card.style.transform = '';
      }
    }, { passive: true });
  }


  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 2: DISTANCE/TIME ON ORDER CARDS
  // Calculate ETA from driver's position to pickup/dropoff using OSRM. Cache 30s.
  // ═══════════════════════════════════════════════════════════════════════════════
  async function computeETAsForOrders(activeOrders) {
    if (!lastPos) return;
    for (var i = 0; i < activeOrders.length; i++) {
      var order = activeOrders[i];
      var toPickup = order.status === 'assigned';
      var tLat = toPickup ? order.pickup_lat : order.dropoff_lat;
      var tLng = toPickup ? order.pickup_lng : order.dropoff_lng;
      if (!tLat || !tLng) continue;

      var cacheKey = order.id + '_' + lastPos.lat.toFixed(3) + '_' + lastPos.lng.toFixed(3);
      var cached = etaCache[cacheKey];
      var now = Date.now();

      var result = null;
      if (cached && (now - cached.ts < 30000)) {
        result = cached;
      } else {
        var route = await osrmRoute(lastPos.lat, lastPos.lng, tLat, tLng);
        if (route) {
          result = { ts: now, distanceKm: route.distanceKm, minutes: route.minutes };
          etaCache[cacheKey] = result;
        }
      }

      if (result) {
        document.querySelectorAll('[data-eta-order="' + order.id + '"]').forEach(etaEl => {
          etaEl.textContent = '~' + result.distanceKm.toFixed(1) + ' km · ~' + Math.round(result.minutes) + ' min';
        });
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 11: URGENT ORDER PULSING RED
  // If order created_at >15 min ago and still assigned/picked_up, add pulse class
  // ═══════════════════════════════════════════════════════════════════════════════
  function markUrgentOrders() {
    var now = Date.now();
    orders.forEach(function (order) {
      if (!['assigned', 'picked_up'].includes(order.status)) return;
      if (!order.created_at) return;
      var created = new Date(order.created_at).getTime();
      if (isNaN(created)) return;
      var elapsedMin = (now - created) / 60000;
      if (elapsedMin > 15) {
        var card = document.querySelector('.driver-order-card[data-order-id="' + order.id + '"]');
        if (card) card.classList.add('order-urgent');
      }
    });
  }


  // ─── Upload Proof (photo) ───────────────────────────────────────────────────
  function uploadProof(orderId) {
    return new Promise(function (resolve, reject) {
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.capture = 'environment';
      input.onchange = function () {
        var file = input.files && input.files[0];
        if (!file) { reject(new Error('No file')); return; }
        var reader = new FileReader();
        reader.onload = function (e) {
          var img = new Image();
          img.onload = async function () {
            var max = 800;
            var w = img.width, h = img.height;
            if (w > max) { h = Math.round(h * max / w); w = max; }
            var canvas = document.createElement('canvas');
            canvas.width = w; canvas.height = h;
            canvas.getContext('2d').drawImage(img, 0, 0, w, h);
            var dataUrl = canvas.toDataURL('image/jpeg', 0.6);
            try {
              var res = await apiFetch('/api/orders/' + orderId + '/proof', {
                method: 'POST',
                body: JSON.stringify({ image: dataUrl }),
              });
              if (res.ok) { showToast('Foto de entrega subida', 'success'); resolve(true); }
              else { var er = await res.json(); showToast(er.error || 'Error al subir', 'error'); reject(new Error('Upload failed')); }
            } catch (err) { showToast('Error de conexion', 'error'); reject(err); }
          };
          img.src = e.target.result;
        };
        reader.readAsDataURL(file);
      };
      // If user cancels the file picker
      input.addEventListener('cancel', function () { reject(new Error('Cancelled')); });
      input.click();
    });
  }


  // ═══════════════════════════════════════════════════════════════════════════════
  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 12: PHOTO OPTIONAL BEFORE DELIVERED
  // ═══════════════════════════════════════════════════════════════════════════════
  async function updateOrderStatus(orderId, status) {
    try {
      var res = await apiFetch('/api/orders/' + orderId + '/status', {
        method: 'POST',
        body: JSON.stringify({ status: status }),
      });
      if (res.ok) {
        showToast('Estado actualizado: ' + statusLabelText(status), 'success');
        loadOrders();
        loadEarnings();
      } else {
        var err = await res.json();
        showToast(err.error || 'Error al actualizar', 'error');
      }
    } catch (e) {
      showToast('Error de conexion', 'error');
    }
  }


  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 3: AUTO-START GPS WHEN GOING ONLINE
  // ═══════════════════════════════════════════════════════════════════════════════
  toggleOnline.addEventListener('change', function () {
    if (toggleOnline.checked) {
      if (!consentLocation.checked) {
        toggleOnline.checked = false;
        statusLabel.textContent = "Activa el permiso GPS";
        statusLabel.style.color = "var(--warning)";
        showToast("Activa el permiso de ubicacion para conectarte.", "warning");
        return;
      }
      statusLabel.textContent = "En linea";
      statusLabel.style.color = "var(--success)";
      if (!sharing) startSharing();
    } else {
      statusLabel.textContent = 'Desconectado';
      statusLabel.style.color = 'var(--text-muted)';
      stopSharing();
    }
  });

  // ─── Location Sharing ──────────────────────────────────────────────────────

  consentLocation.checked = false;
  consentLocation.addEventListener("change", function () {

    btnShareLocation.disabled = !consentLocation.checked;
    if (!consentLocation.checked && sharing) stopSharing();
  });
  btnShareLocation.disabled = !consentLocation.checked;

  btnShareLocation.addEventListener('click', startSharing);
  btnStopLocation.addEventListener('click', stopSharing);

  // ─── Wake Lock (keep screen on while sharing) ───────────────────────────────
  var wakeLock = null;
  async function acquireWakeLock() {
    try {
      if ('wakeLock' in navigator) {
        wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch (e) { /* ignore */ }
  }
  function releaseWakeLock() {
    try { if (wakeLock) { wakeLock.release(); wakeLock = null; } } catch (e) {}
  }
  // Re-acquire the wake lock when the app comes back to the foreground
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && sharing) {
      if (!bgPlugin()) acquireWakeLock();
      recoverGpsConnection();
    }
  });


  // ─── Capacitor (native Android) background geolocation, if available ─────────
  function bgPlugin() {
    return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.BackgroundGeolocation) || null;
  }

  // Notificaciones NATIVAS del APK
  function localNotifPlugin() {
    return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications) || null;
  }
  async function notifyDriverDevice(title, body) {
    var ln = localNotifPlugin();
    if (ln) {
      try {
        await ln.schedule({
          notifications: [{
            id: Math.floor(Math.random() * 100000) + 1,
            title: title || 'Servicio Ghost',
            body: body || '',
          }],
        });
        return;
      } catch (e) { /* sigue al fallback web */ }
    }
    if ('Notification' in window && Notification.permission === 'granted') {
      try { new Notification(title || 'Servicio Ghost', { body: body || '' }); } catch (e) {}
    }
  }

  function updateBgStatus() {
    // Removed - drivers already accept permissions and don't need this message
  }
  setTimeout(updateBgStatus, 1200);

  var gpsSession = 0, shiftId = null, lastSentAt = 0, lowBattery = false, retryAfter = 0, retryMs = 1000;
  var bgWatcherId = null;
  var lastPos = null;
  var heartbeat = null;
  var pendingGpsPoint = null, gpsSendTimer = null;
  var lastCaptureAt = 0;
  var watcherGeneration = 0, watcherStarting = false, watcherRetry = null, gpsWatchdog = null;
  var watcherStartedAt = 0, watcherRetryMs = 5000;

  function setGpsReadout(message, state) {
    if (!gpsReadout) return;
    var statusText = document.getElementById("gps-status-text");
    if (statusText) statusText.textContent = message;
    else gpsReadout.textContent = message;
    gpsReadout.dataset.state = state || "idle";
    gpsReadout.setAttribute("aria-live", "polite");
  }

  function makeLocationEvent(lat, lng, speed, heading, accuracy) {
    var eventId = (window.crypto && typeof window.crypto.randomUUID === "function")
      ? window.crypto.randomUUID()
      : "gps-" + Date.now() + "-" + Math.random().toString(36).slice(2, 12);
    return {
      event_id: eventId, session_id:shiftId, owner_id:currentUser.id,
      captured_at: new Date().toISOString(),
      lat: lat,
      lng: lng,
      speed: Number.isFinite(speed) && speed >= 0 ? speed : 0,
      heading: Number.isFinite(heading) ? heading : null,
      accuracy: Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : null,
    };
  }

  function nativeGpsHttp() {
    const cap=window.Capacitor;
    if (!cap || typeof cap.isNativePlatform!=='function' || !cap.isNativePlatform()) return null;
    if (typeof cap.isPluginAvailable==='function' && !cap.isPluginAvailable('CapacitorHttp')) return null;
    return cap.Plugins?.CapacitorHttp || null;
  }

  async function gpsHttpPost(path,data) {
    const native=nativeGpsHttp();
    if (native && typeof native.post==='function') {
      // Explicit native HTTP only for GPS, not for the rest of the web app.
      const r=await native.post({url:new URL(path,window.location.origin).href,headers:apiHeaders(),data,connectTimeout:5000,readTimeout:8000,disableRedirects:true,responseType:'json'});
      const result=typeof r.data==='string' ? JSON.parse(r.data) : r.data;
      if(r.status<200 || r.status>=300 || !result?.ok) throw Error(result?.error || 'GPS HTTP '+r.status);
      return result;
    }
    const response=await fetch(path,{method:'POST',headers:apiHeaders(),body:JSON.stringify(data),keepalive:true});
    const result=await response.json().catch(()=>({}));
    if(!response.ok || !result.ok) throw Error(result.error || 'GPS confirmation failed');
    return result;
  }

  async function transmitLocation(event) {
    function sendHttp() {
      if (!sharing || event.session_id !== shiftId) return Promise.reject(new Error("Turno cerrado"));
      return gpsHttpPost('/api/location/ping',event);
    }

    // Native transport avoids Android WebView network throttling in background.
    if (nativeGpsHttp()) return sendHttp();
    if (socket && socket.connected && typeof socket.timeout === "function") {
      return new Promise(function (resolve, reject) {
        socket.timeout(5000).emit("driver:update", event, function (error, acknowledgement) {
          if (error) return reject(error);
          if (!acknowledgement || !acknowledgement.ok) return reject(new Error(acknowledgement && acknowledgement.error || "GPS acknowledgement missing"));
          resolve(acknowledgement);
        });
      }).catch(function () { return sendHttp(); });
    }
    return sendHttp();
  }

  var flushingLocationOutbox = false;
  async function flushLocationOutbox() {
    if (!sharing || flushingLocationOutbox || !window.LocationOutbox || (!nativeGpsHttp() && !navigator.onLine)) return;
    const session = gpsSession;
    flushingLocationOutbox = true;
    try {
      if (Date.now()<retryAfter) return;
      var pending = (await window.LocationOutbox.list()).filter(p=>p.owner_id===currentUser?.id && p.session_id===shiftId);
      for (var i = 0; i < pending.length; i++) {
        if (!sharing || session !== gpsSession) break;
        try {
          await transmitLocation(pending[i]);
          retryMs=1000;retryAfter=0;
          await window.LocationOutbox.remove(pending[i].event_id);
        } catch (_) {
          retryAfter=Date.now()+retryMs+Math.random()*500;retryMs=Math.min(60000,retryMs*2);
          break;
        }
      }
    } catch (_) {
      // GPS sending continues without a persistent queue if IndexedDB is unavailable.
    } finally {
      flushingLocationOutbox = false;
    }
  }

  async function postLocation(event) {
    const session = gpsSession;
    setGpsReadout("Ubicación recibida; esperando confirmacion", "pending");
    try {
      let queued = false;
      if (window.LocationOutbox) {
        try { await window.LocationOutbox.enqueue(event); queued = true; } catch { /* Send live if storage is unavailable. */ }
      }
      if (!sharing || session !== gpsSession) { if (queued) await window.LocationOutbox.remove(event.event_id); return; }
      const sent = performance.now();
      var result = await transmitLocation(event);
      if (window.LocationOutbox) await window.LocationOutbox.remove(event.event_id);
      if (!sharing || session !== gpsSession) return;
      var latency = Math.round(performance.now() - sent);
      setGpsReadout("GPS confirmado; precision " + (event.accuracy == null ? "no reportada" : Math.round(event.accuracy) + " m") + " - " + latency + " ms · " + (result.transport || "GPS"), "online");
      flushLocationOutbox();
      return result;
    } catch (error) {
      if (session === gpsSession) setGpsReadout("Sin confirmación del servidor", "error");
      throw error;
    }
  }

  function sendHeartbeat() {
    if (!sharing || !consentLocation.checked || !shiftId) return;
    const session=gpsSession;
    gpsHttpPost('/api/location/heartbeat',{session_id:shiftId}).then(function () {
      if (session === gpsSession && sharing) flushLocationOutbox();
    }).catch(function () {
      if (session === gpsSession && sharing) setGpsReadout("Conexión interrumpida; GPS sigue activo", "offline");
    });
  }

  function startHeartbeat() {
    stopHeartbeat();
    sendHeartbeat();
    heartbeat = setInterval(sendHeartbeat, 15000);
  }
  function stopHeartbeat() {
    if (heartbeat) { clearInterval(heartbeat); heartbeat = null; }
  }

  function sendLocation(latitude, longitude, speed, heading, accuracy, capturedAt) {
    if (!sharing || !consentLocation.checked) return;
    const captureMs = capturedAt == null ? Date.now() : new Date(capturedAt).getTime();
    if (!Number.isFinite(captureMs) || captureMs <= lastCaptureAt || Date.now()-captureMs > 60000 || captureMs-Date.now()>10000) return;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
    lastCaptureAt=captureMs;
    watcherRetryMs=5000;
    var speedKmh = ((speed || 0) * 3.6).toFixed(0);
    var speedEl = document.getElementById("gps-speed");
    if (speedEl) speedEl.textContent = speedKmh + " km/h";
    var point = {
      lat: latitude,
      lng: longitude,
      speed: speed || 0,
      heading: heading,
      accuracy: accuracy,
      captured_at: new Date(captureMs).toISOString(),
    };
    if (map) {
      var latlng = [latitude, longitude];
      if (positionMarker) positionMarker.setLatLng(latlng);
      else {
        positionMarker = L.marker(latlng, { icon: pinIcon("driver", "\u{1F6F5}") }).addTo(map);
        map.setView(latlng, 15);
      }
    }
    pendingGpsPoint = point;
    scheduleGpsSend();
  }

  // Send the newest actual capture, including when riding without a delivery.
  // Coalesce bursts without discarding the final fix or inventing coordinates.
  function scheduleGpsSend() {
    if (gpsSendTimer !== null) {clearTimeout(gpsSendTimer); gpsSendTimer=null;}
    if (!sharing || !consentLocation.checked || !pendingGpsPoint) return;
    const point = pendingGpsPoint;
    const metres = lastPos ? Math.hypot((point.lat-lastPos.lat)*111320, (point.lng-lastPos.lng)*111320*Math.cos(point.lat*Math.PI/180)) : Infinity;
    const moving = metres >= 5 || point.speed >= 1;
    const interval = moving ? (lowBattery ? 4000 : 2000) : (lowBattery ? 20000 : 10000);
    const remaining = interval - (Date.now()-lastSentAt);
    if (remaining > 0) {gpsSendTimer=setTimeout(scheduleGpsSend,remaining);return;}
    pendingGpsPoint=null;
    if (Date.now()-Date.parse(point.captured_at)>60000) return;
    lastSentAt=Date.now();
    lastPos=point;
    const event=makeLocationEvent(point.lat,point.lng,point.speed,point.heading,point.accuracy);
    event.captured_at=point.captured_at;
    postLocation(event).catch(function () {});
    updateDriverRoute(point.lat,point.lng);
  }

  function recoverGpsConnection() {
    if (!sharing || !consentLocation.checked) return;
    retryAfter=0;
    retryMs=1000;
    sendHeartbeat();
    flushLocationOutbox();
    if (!watcherStarting && bgWatcherId == null && watchId == null) scheduleWatcherRetry(0);
  }

  window.addEventListener('online', recoverGpsConnection);

  function scheduleWatcherRetry(delay) {
    if (!sharing || !consentLocation.checked || watcherRetry !== null) return;
    const session=gpsSession;
    watcherRetry=setTimeout(async () => {
      watcherRetry=null;
      if (session!==gpsSession || !sharing || !consentLocation.checked) return;
      await stopGpsWatcher();
      if (session===gpsSession && sharing && consentLocation.checked) startGpsWatcher(false);
    },delay);
  }

  async function stopGpsWatcher() {
    ++watcherGeneration;
    watcherStarting=false;
    const bg=bgPlugin();
    const nativeId=bgWatcherId;
    bgWatcherId=null;
    if (watchId !== null) {navigator.geolocation.clearWatch(watchId);watchId=null;}
    if (bg && nativeId != null) {
      try {await bg.removeWatcher({id:nativeId});} catch (_) {}
    }
  }

  function gpsPermissionDenied() {
    stopSharing();
    consentLocation.checked=false;
    btnShareLocation.disabled=true;
    setGpsReadout("Permiso GPS denegado; actívalo para volver a conectarte", "error");
    showToast("Activa el permiso de ubicación y vuelve a iniciar tu turno.", "warning");
  }

  function gpsWatcherError(message) {
    setGpsReadout(message + "; reintentando", "error");
    scheduleWatcherRetry(watcherRetryMs);
    watcherRetryMs=Math.min(60000,watcherRetryMs*2);
  }

  function startGpsWatcher(requestPermissions) {
    if (!sharing || !consentLocation.checked || watcherStarting || bgWatcherId != null || watchId != null) return;
    const session=gpsSession, generation=++watcherGeneration;
    const current=()=>session===gpsSession && generation===watcherGeneration && sharing && consentLocation.checked;
    const bg=bgPlugin();
    watcherStartedAt=Date.now();
    if (bg) {
      watcherStarting=true;
      Promise.resolve().then(()=>bg.addWatcher({
        backgroundMessage: "Compartiendo tu ubicación durante tu turno",
        backgroundTitle: "Servicios Ghost · GPS activo",
        requestPermissions:requestPermissions,
        stale:false,
        distanceFilter:5,
      },(location,error)=>{
        if(!current()) return;
        if(error) {
          if(error.code==='NOT_AUTHORIZED') gpsPermissionDenied();
          else gpsWatcherError("GPS temporalmente no disponible");
          return;
        }
        if(location) sendLocation(location.latitude,location.longitude,location.speed,location.bearing,location.accuracy,location.time);
      })).then(id=>{
        if(!current()) return bg.removeWatcher({id}).catch(()=>{});
        watcherStarting=false;
        bgWatcherId=id;
      }).catch(()=>{
        if(!current()) return;
        watcherStarting=false;
        gpsWatcherError("No se pudo iniciar el GPS");
      });
      return;
    }
    if(!navigator.geolocation){gpsPermissionDenied();return;}
    acquireWakeLock();
    watchId=navigator.geolocation.watchPosition(pos=>{
      if(!current())return;
      const c=pos.coords;
      sendLocation(c.latitude,c.longitude,c.speed,c.heading,c.accuracy,pos.timestamp);
    },err=>{
      if(!current())return;
      if(err.code===1)gpsPermissionDenied();
      else gpsWatcherError("GPS temporalmente no disponible");
    },{enableHighAccuracy:true,maximumAge:0,timeout:15000});
  }

  function checkGpsWatcher() {
    if(!sharing || !consentLocation.checked) return;
    if(Date.now()-Math.max(lastCaptureAt,watcherStartedAt)<45000) return;
    // No new measured fix: retry rather than marking the old coordinates as live.
    setGpsReadout("Sin captura GPS reciente; recuperando señal","pending");
    scheduleWatcherRetry(0);
  }

  function startSharing() {
    if (sharing || !consentLocation.checked || !currentUser) return;
    if (!bgPlugin() && !navigator.geolocation) {
      setGpsReadout("Geolocalización no disponible","error");
      return;
    }
    ++gpsSession;
    shiftId=window.crypto.randomUUID ? window.crypto.randomUUID() : 'shift-'+Date.now()+'-'+Math.random().toString(36).slice(2);
    lastSentAt=0;lastCaptureAt=0;pendingGpsPoint=null;retryMs=1000;retryAfter=0;watcherRetryMs=5000;
    sharing=true;
    toggleOnline.checked=true;
    btnShareLocation.classList.add('hidden');
    btnStopLocation.classList.remove('hidden');
    setGpsReadout("Buscando señal GPS","pending");
    startHeartbeat();
    startGpsWatcher(true);
    gpsWatchdog=setInterval(checkGpsWatcher,15000);
    if(!bgPlugin()) showToast("Para rastreo con pantalla bloqueada usa la APK.","warning");
  }

  function stopSharing() {
    const ended=shiftId; shiftId=null;
    gpsSession++;
    sharing=false;
    if (watcherRetry!==null) clearTimeout(watcherRetry);
    if (gpsWatchdog!==null) clearInterval(gpsWatchdog);
    watcherRetry=null;gpsWatchdog=null;
    if (gpsSendTimer !== null) clearTimeout(gpsSendTimer);
    gpsSendTimer=null;pendingGpsPoint=null;lastCaptureAt=0;
    lastPos = null;
    toggleOnline.checked = false;
    document.getElementById("online-toggle").classList.remove("active");
    statusLabel.textContent = "Conectarme";
    setGpsReadout("GPS detenido", "offline");
    stopGpsWatcher();
    releaseWakeLock();
    stopHeartbeat();
    sharing = false;
    if (window.LocationOutbox) window.LocationOutbox.clear(ended);
    btnShareLocation.classList.remove('hidden');
    btnStopLocation.classList.add('hidden');

    if (ended) gpsHttpPost('/api/location/offline',{session_id:ended}).catch(function () {});
  }


  // ─── Map ────────────────────────────────────────────────────────────────────

  function initMap() {
    if (map) return;
    map = L.map('driver-map').setView([1.33488, -74.84289], 13);
    window._driverMap = map; // Expose for invalidateSize from HTML
    var streetLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 19,
    });
    var satellite = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { attribution: 'Tiles &copy; Esri', maxZoom: 19 }
    );
    var igacOrtho = L.tileLayer.wms(
      'https://mapas2.igac.gov.co/image/services/orto/orto0colombia8b2024/ImageServer/WMSServer',
      {
        layers: 'orto0colombia8b2024',
        format: 'image/png',
        transparent: false,
        version: '1.3.0',
        maxZoom: 19,
        attribution: '&copy; IGAC - Ortoimagen Colombia 2024',
      }
    );
    satellite.addTo(map);
    let satelliteLoaded = false;
    satellite.once('tileload', () => { satelliteLoaded = true; });
    setTimeout(() => {
      if (!satelliteLoaded && map.hasLayer(satellite)) {
        map.removeLayer(satellite);
        streetLayer.addTo(map);
      }
    }, 5000);
    L.control.scale({imperial:false}).addTo(map);
    L.control.layers({ 'Calles': streetLayer, 'Satelital': satellite, 'IGAC 2024': igacOrtho }, null, { position: 'topright' }).addTo(map);

    // Center on me button
    var CenterControl = L.Control.extend({
      options: { position: 'topleft' },
      onAdd: function () {
        var btn = L.DomUtil.create('div', 'leaflet-bar leaflet-control');
        btn.innerHTML = '<a href="#" title="Centrar en mi ubicacion" style="display:flex;align-items:center;justify-content:center;width:34px;height:34px;font-size:1.2rem;text-decoration:none;background:var(--panel,#1a1e2b);color:#fff;border-radius:4px;">📍</a>';
        L.DomEvent.disableClickPropagation(btn);
        btn.querySelector('a').addEventListener('click', function (e) {
          e.preventDefault();
          if (lastPos && map) map.setView([lastPos.lat, lastPos.lng], 16);
          else showToast('Activa el GPS primero', 'warning');
        });
        return btn;
      }
    });
    map.addControl(new CenterControl());

    renderOrderMarkers();

    // Forzar que Leaflet recalcule el tamaño del contenedor
    setTimeout(function() { if (map) map.invalidateSize(); }, 100);
    setTimeout(function() { if (map) map.invalidateSize(); }, 500);
    setTimeout(function() { if (map) map.invalidateSize(); }, 1500);
  }

  // Show pickup (green) and dropoff (red) markers for active orders
  function renderOrderMarkers() {
    if (!map) return;
    orderMarkers.forEach(function (m) { map.removeLayer(m); });
    orderMarkers = [];
    var bounds = [];
    orders.forEach(function (o) {
      if (!['assigned', 'picked_up', 'on_the_way'].includes(o.status)) return;
      if (o.pickup_lat && o.pickup_lng) {
        var m = L.marker([o.pickup_lat, o.pickup_lng], { icon: pinIcon('pickup', '🟢') })
          .bindPopup('🟢 Recogida ' + escapeHtml(o.code) + '<br>' + escapeHtml(o.pickup_address || '')).addTo(map);
        orderMarkers.push(m); bounds.push([o.pickup_lat, o.pickup_lng]);
      }
      if (o.dropoff_lat && o.dropoff_lng) {
        var m2 = L.marker([o.dropoff_lat, o.dropoff_lng], { icon: pinIcon('dropoff', '🔴') })
          .bindPopup('🔴 Entrega ' + escapeHtml(o.code) + '<br>' + escapeHtml(o.dropoff_address || '')).addTo(map);
        orderMarkers.push(m2); bounds.push([o.dropoff_lat, o.dropoff_lng]);
      }
    });
    if (bounds.length) { try { map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 }); } catch (e) {} }
  }


  // ─── Socket.IO ──────────────────────────────────────────────────────────────

  // ─── Chat with dispatch ─────────────────────────────────────────────────────
  function dtime(ts) {
    if (!ts) return '';
    var d = new Date(ts.indexOf && ts.indexOf('T') === -1 ? ts.replace(' ', 'T') + 'Z' : ts);
    return isNaN(d.getTime()) ? '' : d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  }

  function renderDriverChat() {
    var box = document.getElementById('dchat-messages');
    if (!box) return;
    if (dchatMessages.length === 0) {
      box.innerHTML = '<div class="chat-empty">Escribe a tu central de despacho</div>';
      return;
    }
    box.innerHTML = dchatMessages.map(function (m) {
      var mine = m.sender_role === 'driver';
      return '<div class="chat-msg ' + (mine ? 'mine' : 'theirs') + '">' +
        escapeHtml(m.body) + '<span class="cm-time">' + dtime(m.created_at) + '</span></div>';
    }).join('');
    box.scrollTop = box.scrollHeight;
  }

  async function loadDriverChat() {
    if (!currentUser) return;
    try {
      var res = await fetch('/api/chat/' + currentUser.id, { headers: apiHeaders() });
      if (res.ok) {
        dchatMessages = await res.json();
        renderDriverChat();
      }
    } catch (e) {}
  }

  function sendDriverChat() {
    var input = document.getElementById('dchat-input');
    var body = input.value.trim();
    if (!body || !socket) return;
    socket.emit('chat:send', { body: body });
    input.value = '';
  }

  (function bindDriverChat() {
    var sendBtn = document.getElementById('dchat-send');
    var input = document.getElementById('dchat-input');
    if (sendBtn) sendBtn.addEventListener('click', sendDriverChat);
    if (input) input.addEventListener('keydown', function (e) { if (e.key === 'Enter') sendDriverChat(); });
  })();

  async function loadEarnings() {
    if (!currentUser) return;
    var today = new Date(Date.now()-5*3600000).toISOString().slice(0, 10);
    try {
      var res = await fetch('/api/reports/my-earnings?from=' + today + '&to=' + today, { headers: apiHeaders() });
      if (!res.ok) return;
      var e = await res.json();
      var v = document.getElementById('earn-today');
      var d = document.getElementById('earn-deliveries');
      var p = document.getElementById('earn-pct');
      if (v) v.textContent = '$' + Number(e.earning || 0).toLocaleString();
      if (d) d.textContent = e.deliveries || 0;
      if (p) p.textContent = 'Comision ' + (e.commission_pct || 0) + '%';
    } catch (err) {}
  }


  function initSocket() {
    if (socket) return;
    socket = io({ auth: { token: token } });
    window.attachDeskMedia(socket);
    socket.on('connect', function () {
      console.log('Socket conectado (repartidor)');
      // Initialize Walkie-Talkie
      if (window._initWalkie && currentUser) {
        window._initWalkie(socket, currentUser.id);
      }
      // Expose socket for walkie and SOS
      window._driverSocket = socket;
      recoverGpsConnection();
    });

    // ═══════════════════════════════════════════════════════════════════════════
    // FEATURE 1: VIBRATION + GHOST SOUND ON NEW ORDER (order:assigned)
    // ═══════════════════════════════════════════════════════════════════════════
    socket.on('order:assigned', function (order) {
      // Vibrate phone
      vibrateNewOrder();
      // Play ghost sound
      playGhostSound();

      if (window.ghostAlert) window.ghostAlert({ title: '👻 ¡Nuevo domicilio asignado!', body: order && order.code ? '📦 ' + order.code + ' - ¡A rodar!' : '¡Tienes un nuevo pedido!' });
      notifyDriverDevice('👻 ¡SERVICIOS GHOST!', order && order.code ? '📦 Nuevo domicilio: ' + order.code + ' - ¡A entregar!' : '¡Tienes un nuevo pedido asignado!');
      loadOrders();
    });

    // ═══════════════════════════════════════════════════════════════════════════
    // FEATURE: COMPETITIVE ORDER ACCEPTANCE (order:available)
    // All drivers get alerted, first to accept gets the order
    // ═══════════════════════════════════════════════════════════════════════════
    socket.on('order:available', function (order) {
      console.log('Nuevo pedido disponible:', order && order.code);
      // Vibrate + sound
      vibrateNewOrder();
      playGhostSound();
      // Show accept modal
      showAvailableOrderModal(order);
      // Browser notification
      notifyDriverDevice('🚨 ¡Pedido disponible!', order && order.code ? order.code + ' - ' + (order.dropoff_address || '¡Acepta rapido!') : '¡Hay un nuevo pedido!');
    });

    // Another driver took the order
    socket.on('order:taken', function (data) {
      // Remove from queue and dismiss modal if showing this order
      dismissAvailableOrderIfShowing(data.order_id);
      if (data.driver_name) {
        showToast(data.driver_name + ' tomo el pedido ' + (data.code || ''), 'info');
      }
    });

    // Cliente confirmo/envio su ubicacion
    socket.on('order:address', function (data) {
      showToast('📍 Cliente envio su ubicacion: ' + (data.dropoff_address || 'GPS'), 'success');
      if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
      // Recargar pedidos para ver la nueva direccion y recalcular ruta
      lastOrdersJSON = '';
      loadOrders();
    });

    socket.on('chat:message', function (msg) {
      dchatMessages.push(msg);
      renderDriverChat();
      if (msg.sender_role === 'admin') {
        if (window.ghostAlert) window.ghostAlert({ title: '💬 Mensaje de Central Ghost', body: msg.body || '' });
        notifyDriverDevice('💬 Central Ghost dice:', msg.body || 'Tienes un nuevo mensaje');
        var chatPanel = document.getElementById('panel-chat');
        if (chatPanel && chatPanel.classList.contains('hidden')) {
          var badge = document.getElementById('chat-badge');
          if (badge) {
            var count = parseInt(badge.textContent || '0') + 1;
            badge.textContent = count;
            badge.classList.add('show');
          }
        }
      }
    });

    // Orden actualizada (push en vez de polling)
    socket.on('order:status', function () {
      lastOrdersJSON = '';
      loadOrders();
      loadEarnings();
    });

    socket.on('notification', function (data) {
      var title = '👻 Servicios Ghost';
      var body = '';
      switch (data.type) {
        case 'order_assigned':
          title = '👻 ¡Nuevo domicilio asignado!';
          body = data.data && data.data.code ? '📦 ' + data.data.code + ' - ¡A rodar!' : '';
          break;
        case 'admin_message':
          if (data.data?.title === 'Ghost · Solicitud GPS') {
            // This authenticated admin request cannot start a shift or grant permission.
            if (sharing && consentLocation.checked) {
              recoverGpsConnection();
              scheduleWatcherRetry(0);
              title = 'Servicios Ghost · Recuperando GPS';
              body = 'La central solicitó una nueva ubicación durante tu turno.';
            } else {
              title = 'Servicios Ghost · Solicitud de ubicación';
              body = 'La central solicita tu ubicación. Si estás de turno, autoriza compartir y pulsa Conectarme.';
            }
            break;
          }
          title = '🔔 ' + ((data.data && data.data.title) || 'Aviso de Central Ghost');
          body = (data.data && data.data.body) || '';
          break;
        default:
          title = '👻 Servicios Ghost';
          body = data.type || '';
      }
      if (window.ghostAlert) window.ghostAlert({ title: title, body: body });
      notifyDriverDevice(title, body);
    });

    socket.on('disconnect', function () {
      console.log('Socket desconectado');
    });
  }


  // ─── Competitive Order Acceptance (modal + accept logic) ──────────────────

  var availableOrdersQueue = [];
  var currentAvailableOrder = null;
  var acceptingOrderId = null;

  function showAvailableOrderModal(order) {
    if (!order) return;
    availableOrdersQueue.push(order);
    // If no modal is showing, show this one
    if (!currentAvailableOrder) {
      displayNextAvailableOrder();
    }
  }

  function displayNextAvailableOrder() {
    if (availableOrdersQueue.length === 0) {
      currentAvailableOrder = null;
      var modal = document.getElementById('modal-available-order');
      if (modal) modal.classList.add('hidden');
      return;
    }
    currentAvailableOrder = availableOrdersQueue.shift();
    var modal = document.getElementById('modal-available-order');
    if (!modal) {
      // Create modal dynamically if not in HTML
      createAvailableOrderModal();
      modal = document.getElementById('modal-available-order');
    }

    document.getElementById('avail-order-code').textContent = currentAvailableOrder.code || '';
    document.getElementById('avail-order-customer').textContent = currentAvailableOrder.customer_name || '';
    document.getElementById('avail-order-pickup').textContent = currentAvailableOrder.pickup_address || '-';
    document.getElementById('avail-order-dropoff').textContent = currentAvailableOrder.dropoff_address || '-';
    document.getElementById('avail-order-items').textContent = currentAvailableOrder.items || '-';
    document.getElementById('avail-order-amount').textContent = currentAvailableOrder.amount ? ('$' + Number(currentAvailableOrder.amount).toLocaleString()) : '-';

    var btnAccept = document.getElementById('btn-accept-available');
    if (btnAccept) {
      btnAccept.disabled = false;
      btnAccept.textContent = '👻 ACEPTAR PEDIDO';
    }

    modal.classList.remove('hidden');

    // Auto-dismiss after 60 seconds
    if (modal._autoTimer) clearTimeout(modal._autoTimer);
    modal._autoTimer = setTimeout(function () {
      dismissAvailableOrderIfShowing(currentAvailableOrder && currentAvailableOrder.id);
      displayNextAvailableOrder();
    }, 60000);
  }

  function dismissAvailableOrderIfShowing(orderId) {
    // Remove from queue
    availableOrdersQueue = availableOrdersQueue.filter(function (o) { return o.id !== orderId; });
    // If currently showing this order, dismiss
    if (currentAvailableOrder && currentAvailableOrder.id === orderId) {
      currentAvailableOrder = null;
      var modal = document.getElementById('modal-available-order');
      if (modal) {
        if (modal._autoTimer) clearTimeout(modal._autoTimer);
        modal.classList.add('hidden');
      }
      // Show next if any
      setTimeout(displayNextAvailableOrder, 300);
    }
  }

  async function acceptAvailableOrder() {
    if (!currentAvailableOrder) return;
    var orderId = currentAvailableOrder.id;
    if (acceptingOrderId === orderId) return;
    acceptingOrderId = orderId;

    var btnAccept = document.getElementById('btn-accept-available');
    if (btnAccept) {
      btnAccept.disabled = true;
      btnAccept.textContent = 'Aceptando...';
    }

    try {
      var res = await apiFetch('/api/orders/' + orderId + '/accept', { method: 'POST' });
      if (res.ok) {
        showToast('👻 ¡Pedido aceptado! Es tuyo.', 'success');
        vibrateNewOrder();
        dismissAvailableOrderIfShowing(orderId);
        displayNextAvailableOrder();
        lastOrdersJSON = '';
        loadOrders();
        loadEarnings();
      } else {
        var err = await res.json();
        if (res.status === 409) {
          showToast('Otro repartidor ya tomo este pedido', 'warning');
          dismissAvailableOrderIfShowing(orderId);
          displayNextAvailableOrder();
        } else {
          showToast(err.error || 'Error al aceptar', 'error');
          if (btnAccept) { btnAccept.disabled = false; btnAccept.textContent = '👻 ACEPTAR PEDIDO'; }
        }
      }
    } catch (e) {
      showToast('Error de conexion', 'error');
      if (btnAccept) { btnAccept.disabled = false; btnAccept.textContent = '👻 ACEPTAR PEDIDO'; }
    } finally {
      acceptingOrderId = null;
    }
  }

  function createAvailableOrderModal() {
    var overlay = document.createElement('div');
    overlay.id = 'modal-available-order';
    overlay.className = 'avail-modal-overlay hidden';
    overlay.innerHTML = '<div class="avail-modal">' +
      '<div class="avail-modal-header"><span class="avail-pulse"></span><h3>🚨 Nuevo Pedido Disponible!</h3></div>' +
      '<div class="avail-modal-body">' +
        '<div class="avail-code" id="avail-order-code">ORD-XXXX</div>' +
        '<div class="avail-details">' +
          '<div class="avail-row"><span>Cliente:</span><span id="avail-order-customer">--</span></div>' +
          '<div class="avail-row"><span>Recoger:</span><span id="avail-order-pickup">--</span></div>' +
          '<div class="avail-row"><span>Entregar:</span><span id="avail-order-dropoff">--</span></div>' +
          '<div class="avail-row"><span>Articulos:</span><span id="avail-order-items">--</span></div>' +
          '<div class="avail-row"><span>Valor:</span><span id="avail-order-amount" style="color:#10b981;font-weight:700;">--</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="avail-modal-actions">' +
        '<button id="btn-accept-available" class="avail-btn-accept">👻 ACEPTAR PEDIDO</button>' +
        '<button id="btn-ignore-available" class="avail-btn-ignore">Ignorar</button>' +
      '</div>' +
      '<div style="text-align:center;font-size:0.7rem;color:#9ca3af;padding:0.5rem;">Se oculta en 60 segundos</div>' +
    '</div>';
    document.body.appendChild(overlay);

    // Add styles
    var style = document.createElement('style');
    style.textContent = '.avail-modal-overlay{position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.8);display:flex;align-items:center;justify-content:center;z-index:99999;padding:1rem;animation:avFadeIn .2s ease}' +
      '.avail-modal-overlay.hidden{display:none}' +
      '@keyframes avFadeIn{from{opacity:0}to{opacity:1}}' +
      '.avail-modal{background:#1a1d27;border-radius:16px;width:100%;max-width:380px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,0.5);animation:avSlideUp .3s ease;border:1px solid rgba(16,185,129,0.4)}' +
      '@keyframes avSlideUp{from{transform:translateY(30px);opacity:0}to{transform:translateY(0);opacity:1}}' +
      '.avail-modal-header{background:linear-gradient(135deg,#10b981,#059669);padding:1rem 1.2rem;display:flex;align-items:center;gap:0.7rem}' +
      '.avail-modal-header h3{margin:0;color:#fff;font-size:1.05rem;font-weight:700}' +
      '.avail-pulse{width:12px;height:12px;border-radius:50%;background:#fff;animation:avPulse 1.5s infinite;flex-shrink:0}' +
      '@keyframes avPulse{0%{box-shadow:0 0 0 0 rgba(255,255,255,0.7)}70%{box-shadow:0 0 0 10px rgba(255,255,255,0)}100%{box-shadow:0 0 0 0 rgba(255,255,255,0)}}' +
      '.avail-modal-body{padding:1.2rem}' +
      '.avail-code{font-size:1.3rem;font-weight:800;color:#3b82f6;text-align:center;margin-bottom:1rem;letter-spacing:1px}' +
      '.avail-details{display:flex;flex-direction:column;gap:0.5rem}' +
      '.avail-row{display:flex;justify-content:space-between;gap:0.5rem;font-size:0.85rem}' +
      '.avail-row span:first-child{color:#9ca3af;flex-shrink:0}' +
      '.avail-row span:last-child{text-align:right;word-break:break-word;color:#e5e7eb}' +
      '.avail-modal-actions{padding:0 1.2rem 1rem;display:flex;flex-direction:column;gap:0.5rem}' +
      '.avail-btn-accept{width:100%;padding:0.9rem;font-size:1.05rem;font-weight:700;background:linear-gradient(135deg,#10b981,#059669);color:#fff;border:none;border-radius:10px;cursor:pointer;letter-spacing:0.5px}' +
      '.avail-btn-accept:disabled{opacity:0.5;cursor:not-allowed}' +
      '.avail-btn-ignore{width:100%;padding:0.6rem;font-size:0.85rem;background:transparent;color:#9ca3af;border:1px solid #374151;border-radius:10px;cursor:pointer}';
    document.head.appendChild(style);

    // Bind events
    document.getElementById('btn-accept-available').addEventListener('click', acceptAvailableOrder);
    document.getElementById('btn-ignore-available').addEventListener('click', function () {
      showToast('Pedido ignorado', 'info');
      dismissAvailableOrderIfShowing(currentAvailableOrder && currentAvailableOrder.id);
      displayNextAvailableOrder();
    });
  }

  // ─── Auto Refresh (cada 30s como fallback — Socket.IO es la fuente principal) ──

  var syncDot = null;
  setInterval(async function () {
    if (currentUser) {
      syncDot = syncDot || document.getElementById('sync-dot');
      try {
        await loadOrders();
        await loadEarnings();
        if (syncDot) syncDot.style.background = '#22c55e';
      } catch (e) {
        if (syncDot) syncDot.style.background = '#ef4444';
      }
    }
  }, 30000);


  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 6: PERSISTENT ACTIVE ORDER BAR
  // A fixed bar below the header showing current active order code + status + dest
  // ═══════════════════════════════════════════════════════════════════════════════
  function initActiveOrderBar() {
    if (document.getElementById('active-order-bar')) return;
    var bar = document.createElement('div');
    bar.id = 'active-order-bar';
    bar.style.cssText = 'display:none;padding:0.4rem 0.8rem;background:var(--panel);border-bottom:1px solid var(--border);font-size:0.78rem;font-weight:600;color:var(--gold);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex-shrink:0;';
    // Insert after the header
    var header = document.querySelector('.drv-header');
    if (header && header.nextSibling) {
      header.parentNode.insertBefore(bar, header.nextSibling);
    }
  }

  function updateActiveOrderBar() {
    var bar = document.getElementById('active-order-bar');
    if (!bar) return;
    var active = orders.find(function (o) { return ['assigned', 'picked_up', 'on_the_way'].includes(o.status); });
    if (!active) {
      bar.style.display = 'none';
      return;
    }
    var dest = active.status === 'assigned' ? (active.pickup_address || 'Recogida') : (active.dropoff_address || 'Entrega');
    bar.textContent = '📦 ' + (active.code || '') + ' · ' + statusLabelText(active.status) + ' → ' + dest;
    bar.style.display = 'block';
  }


  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 7: SOS BUTTON (init)
  // Red circular button fixed at bottom-right of map, sends driver:sos event
  // ═══════════════════════════════════════════════════════════════════════════════
  function initSOSButton() {
    const dialog = document.getElementById('sos-dialog');
    document.getElementById('btn-sos').onclick = () => {
      document.getElementById('sos-result').textContent = '';
      dialog.showModal();
    };
    document.getElementById('sos-confirm').onclick = sendSOS;
  }


  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 8: BATTERY LOW INDICATOR
  // Use navigator.getBattery() to show warning when <20%
  // ═══════════════════════════════════════════════════════════════════════════════
  function initBatteryMonitor() {
    if (!navigator.getBattery) return;
    var warningEl = null;

    function ensureWarningEl() {
      if (warningEl) return warningEl;
      warningEl = document.createElement('div');
      warningEl.id = 'battery-warning';
      warningEl.style.cssText = 'display:none;padding:0.3rem 0.8rem;background:#fbbf24;color:#000;font-size:0.72rem;font-weight:600;text-align:center;flex-shrink:0;';
      var stats = document.querySelector('.drv-stats');
      if (stats && stats.nextSibling) {
        stats.parentNode.insertBefore(warningEl, stats.nextSibling);
      } else if (stats) {
        stats.parentNode.appendChild(warningEl);
      }
      return warningEl;
    }

    function checkBattery(battery) {
      lowBattery = !battery.charging && battery.level < .2;
      var el = ensureWarningEl();
      var level = Math.round(battery.level * 100);
      if (level < 20 && !battery.charging) {
        el.textContent = '⚡ Bateria baja: ' + level + '%';
        el.style.display = 'block';
      } else {
        el.style.display = 'none';
      }
    }

    navigator.getBattery().then(function (battery) {
      checkBattery(battery);
      battery.addEventListener('levelchange', function () { checkBattery(battery); });
      battery.addEventListener('chargingchange', function () { checkBattery(battery); });
      // Also check every 60s
      setInterval(function () { checkBattery(battery); }, 60000);
    }).catch(function () {});
  }


  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 4: WEEKLY HISTORY TAB ("📊 Mi Semana")
  // Third tab showing total earnings, deliveries, avg delivery time for the week
  // ═══════════════════════════════════════════════════════════════════════════════
  async function loadWeeklyEarnings() {
    const local = new Date(Date.now() - 5*3600000);
    const end = local.toISOString().slice(0,10);
    local.setUTCDate(local.getUTCDate() - (local.getUTCDay()+6)%7);
    try {
      const res = await apiFetch('/api/reports/my-earnings?from=' + local.toISOString().slice(0,10) + '&to=' + end);
      if (!res.ok) throw Error();
      const data = await res.json();
      document.getElementById('weekly-earnings').textContent = '$' + data.earning.toLocaleString('es-CO');
      document.getElementById('weekly-deliveries').textContent = data.deliveries;
      document.getElementById('weekly-avg-time').textContent = data.minutes == null ? 'Sin datos' : Math.round(data.minutes)+' min';
      document.getElementById('weekly-commission').textContent = data.commission_pct+' %';
    } catch { showToast('No se pudo cargar el resumen semanal','error'); }
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 13: END-OF-DAY SUMMARY
  // At 9PM (21:00) show a modal with today's stats if not already shown today
  // ═══════════════════════════════════════════════════════════════════════════════
  function scheduleEndOfDaySummary() {
    // Check every 60 seconds if it's 21:xx and hasn't shown yet today
    setInterval(function () {
      var now = new Date();
      if (now.getHours() !== 21) return;
      var dateKey = 'eod_shown_' + now.toISOString().slice(0, 10);
      if (localStorage.getItem(dateKey)) return;

      // Show the end-of-day modal
      localStorage.setItem(dateKey, 'true');
      showEndOfDaySummary();
    }, 60000);
  }

  async function showEndOfDaySummary() {
    var today = new Date().toISOString().slice(0, 10);
    var earning = '0';
    var deliveries = 0;
    var hoursOnline = 'N/A';

    try {
      var res = await fetch('/api/reports/my-earnings?from=' + today + '&to=' + today, { headers: apiHeaders() });
      if (res.ok) {
        var data = await res.json();
        earning = Number(data.earning || 0).toLocaleString();
        deliveries = data.deliveries || 0;
        hoursOnline = data.hours_online ? data.hours_online.toFixed(1) + 'h' : 'N/A';
      }
    } catch (e) {}

    // Create modal overlay
    var overlay = document.createElement('div');
    overlay.id = 'eod-modal';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.7);backdrop-filter:blur(4px);';
    overlay.innerHTML =
      '<div style="background:var(--panel);border:1px solid var(--border);border-radius:16px;padding:1.5rem;max-width:320px;width:90%;text-align:center;">' +
        '<h3 style="margin:0 0 0.8rem;color:var(--gold);">🌙 Resumen del Dia</h3>' +
        '<div style="display:flex;gap:0.6rem;margin-bottom:1rem;">' +
          '<div style="flex:1;padding:0.8rem;background:var(--bg-alt);border-radius:10px;"><div style="font-size:1.2rem;font-weight:700;color:var(--gold);">$' + earning + '</div><div style="font-size:0.65rem;color:var(--text-muted);">Ganancias</div></div>' +
          '<div style="flex:1;padding:0.8rem;background:var(--bg-alt);border-radius:10px;"><div style="font-size:1.2rem;font-weight:700;color:var(--success);">' + deliveries + '</div><div style="font-size:0.65rem;color:var(--text-muted);">Entregas</div></div>' +
          '<div style="flex:1;padding:0.8rem;background:var(--bg-alt);border-radius:10px;"><div style="font-size:1.2rem;font-weight:700;color:var(--primary);">' + hoursOnline + '</div><div style="font-size:0.65rem;color:var(--text-muted);">En linea</div></div>' +
        '</div>' +
        '<button id="eod-close" style="padding:0.6rem 1.5rem;border:none;border-radius:10px;background:var(--gold);color:#000;font-weight:700;font-size:0.9rem;cursor:pointer;">Cerrar</button>' +
      '</div>';
    document.body.appendChild(overlay);
    document.getElementById('eod-close').addEventListener('click', function () { overlay.remove(); });
  }


  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 14: FIRST-USE TUTORIAL
  // On first login show an overlay with 3 slides
  // ═══════════════════════════════════════════════════════════════════════════════
  function showTutorialIfNeeded() {
    if (localStorage.getItem('tutorial_done') === 'true') return;

    var slides = [
      { emoji: '📍', text: 'Activa tu GPS para que la central sepa donde estas en todo momento.' },
      { emoji: '👆', text: 'Desliza a la derecha sobre un pedido para cambiar su estado rapidamente.' },
      { emoji: '💬', text: 'Usa el Chat para comunicarte directamente con la central de despacho.' }
    ];
    var currentSlide = 0;

    var overlay = document.createElement('div');
    overlay.id = 'tutorial-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.85);backdrop-filter:blur(6px);';

    function renderSlide() {
      var s = slides[currentSlide];
      var isLast = currentSlide === slides.length - 1;
      overlay.innerHTML =
        '<div style="background:var(--panel);border:1px solid var(--border);border-radius:20px;padding:2rem 1.5rem;max-width:300px;width:85%;text-align:center;">' +
          '<div style="font-size:3rem;margin-bottom:0.8rem;">' + s.emoji + '</div>' +
          '<p style="color:var(--text);font-size:0.9rem;margin:0 0 1.5rem;line-height:1.4;">' + s.text + '</p>' +
          '<div style="display:flex;gap:0.6rem;justify-content:center;">' +
            '<button id="tut-skip" style="padding:0.5rem 1rem;border:1px solid var(--border);border-radius:10px;background:transparent;color:var(--text-muted);font-size:0.8rem;cursor:pointer;">Saltar</button>' +
            '<button id="tut-next" style="padding:0.5rem 1.2rem;border:none;border-radius:10px;background:var(--gold);color:#000;font-weight:700;font-size:0.8rem;cursor:pointer;">' + (isLast ? 'Empezar' : 'Siguiente →') + '</button>' +
          '</div>' +
          '<div style="margin-top:1rem;display:flex;gap:0.3rem;justify-content:center;">' +
            slides.map(function (_, i) {
              return '<span style="width:8px;height:8px;border-radius:50%;background:' + (i === currentSlide ? 'var(--gold)' : 'var(--border)') + ';"></span>';
            }).join('') +
          '</div>' +
        '</div>';

      overlay.querySelector('#tut-skip').addEventListener('click', closeTutorial);
      overlay.querySelector('#tut-next').addEventListener('click', function () {
        if (currentSlide < slides.length - 1) {
          currentSlide++;
          renderSlide();
        } else {
          closeTutorial();
        }
      });
    }

    function closeTutorial() {
      localStorage.setItem('tutorial_done', 'true');
      overlay.remove();
    }

    renderSlide();
    document.body.appendChild(overlay);
  }


  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 11: URGENT ORDER PULSING RED (CSS injection)
  // Inject CSS keyframes for order-urgent class
  // ═══════════════════════════════════════════════════════════════════════════════
  (function injectUrgentCSS() {
    var style = document.createElement('style');
    style.textContent =
      '@keyframes urgent-pulse { 0%,100% { background: transparent; } 50% { background: rgba(239,68,68,0.15); } }' +
      '.order-urgent { animation: urgent-pulse 1.5s infinite !important; border-left-color: #ef4444 !important; }';
    document.head.appendChild(style);
  })();

  // ═══════════════════════════════════════════════════════════════════════════════
  // AUTO-UPDATE: Verificar si hay nueva version de la APK
  // ═══════════════════════════════════════════════════════════════════════════════

  // La version instalada se guarda en localStorage del dispositivo.
  // Si no existe, asumimos v1.0.0 (la primera APK que se distribuyó).
  var APP_VERSION = localStorage.getItem('installed_apk_version') || '1.0.0';

  async function checkAppUpdate() {
    if (window.Capacitor?.getPlatform?.() !== 'android') return;
    try {
      var res = await fetch('/apk/version.json?t=' + Date.now());
      if (!res.ok) return;
      var data = await res.json();
      if (data.updateAvailable !== true || data.channel !== 'mapa' || data.apkUrl !== '/apk/ghost-repartidor-mapa.apk') return;

      // Comparar versiones
      if (isNewerVersion(data.version, APP_VERSION)) {
        showUpdateBanner(data);
      }
    } catch (e) {
      // Silently fail - no connection or server down
    }
  }

  function isNewerVersion(remote, local) {
    var r = remote.split('.').map(Number);
    var l = local.split('.').map(Number);
    for (var i = 0; i < 3; i++) {
      if ((r[i] || 0) > (l[i] || 0)) return true;
      if ((r[i] || 0) < (l[i] || 0)) return false;
    }
    return false;
  }

  function showUpdateBanner(data) {
    // No mostrar si ya se actualizó a esta version
    var installed = localStorage.getItem('installed_apk_version') || '1.0.0';
    if (!isNewerVersion(data.version, installed)) return;

    // Don't show if already dismissed this version (and not force)
    var dismissed = localStorage.getItem('update_dismissed_version');
    if (dismissed === data.version && !data.forceUpdate) return;

    // Si ya existe el banner, no duplicar
    if (document.getElementById('update-banner')) return;

    var banner = document.createElement('div');
    banner.id = 'update-banner';
    banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:linear-gradient(135deg,#d4af37,#b8942e);padding:0.8rem 1rem;display:flex;align-items:center;gap:0.7rem;box-shadow:0 4px 20px rgba(0,0,0,0.4);';
    
    var textDiv = document.createElement('div');
    textDiv.style.cssText = 'flex:1;';
    textDiv.innerHTML = '<div style="font-weight:800;font-size:0.9rem;color:#111;">Nueva version disponible (v' + data.version + ')</div>' +
      '<div style="font-size:0.75rem;color:#333;">' + (data.releaseNotes || 'Mejoras y correcciones') + '</div>';
    
    var btnUpdate = document.createElement('button');
    btnUpdate.textContent = 'Actualizar';
    btnUpdate.style.cssText = 'background:#111;color:#d4af37;border:none;border-radius:8px;padding:0.6rem 1rem;font-weight:700;font-size:0.82rem;cursor:pointer;white-space:nowrap;';
    btnUpdate.addEventListener('click', function() {
      // A download is not proof of installation. Only use the current server channel.
      window.location.href = '/apk/ghost-repartidor-mapa.apk';
    });

    banner.appendChild(textDiv);
    banner.appendChild(btnUpdate);

    // Close button (if not force update)
    if (!data.forceUpdate) {
      var btnClose = document.createElement('button');
      btnClose.textContent = '✕';
      btnClose.style.cssText = 'background:none;border:none;color:#111;font-size:1.2rem;cursor:pointer;padding:0.2rem;';
      btnClose.addEventListener('click', function() {
        banner.remove();
        localStorage.setItem('update_dismissed_version', data.version);
      });
      banner.appendChild(btnClose);
    }

    document.body.prepend(banner);
  }

  // Check for update on load and every 6 hours
  checkAppUpdate();
  setInterval(checkAppUpdate, 6 * 60 * 60 * 1000);

  // ─── Init ──────────────────────────────────────────────────────────────────

  checkAuth();
})();
