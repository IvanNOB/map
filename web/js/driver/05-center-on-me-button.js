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
    streetLayer.addTo(map);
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
    socket.on('connect', function () {
      console.log('Socket conectado (repartidor)');
      // Initialize Walkie-Talkie
      if (window._initWalkie && currentUser) {
        window._initWalkie(socket, currentUser.id);
      }
      // Expose socket for walkie and SOS
      window._driverSocket = socket;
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

