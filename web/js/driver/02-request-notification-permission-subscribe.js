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
    driverName.textContent = currentUser.name;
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


