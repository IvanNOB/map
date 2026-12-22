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
    document.getElementById('btn-sos').onclick = triggerSOS;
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

