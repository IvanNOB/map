  function initSocket() {
    if (socket) return;
    socket = io({ auth: { token } });
    window._appSocket = socket;

    socket.on('connect', () => {
      console.log('Socket conectado');
      const dot = document.getElementById('conn-dot');
      if (dot) dot.classList.add('online');
      // Initialize Walkie-Talkie for admin
      if (window.WalkieTalkie) {
        window.WalkieTalkie.init(socket, { role: 'admin' });
      }
    });

    for (const evt of ['order:new','order:assigned','order:status','order:cancelled']) {
      socket.on(evt, () => {
        if (!document.getElementById('view-restaurantes').classList.contains('hidden')) showPartners();
      });
    }
    socket.on('order:new', (order) => {
      showToast('Nuevo pedido: ' + order.code, 'info');
      if (window.ghostAlert) window.ghostAlert({ beeps: 3 });
      playBeep();
      loadOrders().then(() => { if (order && order.id) focusOrderOnMap(order.id); });
      loadStats();
    });

    socket.on('chat:message', (msg) => {
      if (!chatThreads[msg.driver_id]) chatThreads[msg.driver_id] = [];
      chatThreads[msg.driver_id].push(msg);
      if (chatActiveDriver === msg.driver_id) {
        renderChatMessages(msg.driver_id);
      } else if (msg.sender_role === 'driver') {
        chatUnread[msg.driver_id] = (chatUnread[msg.driver_id] || 0) + 1;
        renderChatContacts();
        playBeep();
        showToast('Mensaje de ' + (getDriverName(msg.driver_id) || 'repartidor'), 'info');
      }
    });

    socket.on('order:status', (order) => {
      showToast('Pedido ' + order.code + ': ' + statusLabel(order.status), 'info');
      loadOrders();
      loadStats();
    });

    socket.on('order:address', (data) => {
      showToast('Cliente confirmo direccion: ' + data.code, 'success');
      if (window.ghostAlert) window.ghostAlert({ beeps: 2 });
      loadOrders();
    });

    socket.on('order:assigned', (order) => {
      loadOrders();
    });

    socket.on('driver:location', (data) => {
      updateDriverMarker(data);
      // Reflect live online status in the drivers list
      const d = drivers.find((x) => x.id === data.id);
      if (d) {
        d.lat = data.lat;
        d.lng = data.lng;
        d.speed = data.speed;
        d.gps_accuracy = data.accuracy;
        d.heading = data.heading;
        d.last_location_at = data.captured_at;
        d.last_seen = data.received_at;
        d.location_transport = data.transport;
        d.connection_state = 'online';
        d.gps_state = 'fresh';
        if (data.status) d.status = data.status;
        if (driverMarkers[data.id]) driverMarkers[data.id].setOpacity(1);
      } else {
        // Driver came online after page load — refresh the list
        loadDrivers();
        return;
      }
      const viewRep = document.getElementById('view-repartidores');
      if (viewRep && !viewRep.classList.contains('hidden')) renderDrivers();
    });

    socket.on('driver:offline', (data) => {
      const d = drivers.find((x) => x.id === data.id);
      if (d) {
        d.status = 'offline';
        d.connection_state = 'offline';
      }
      if (driverMarkers[data.id]) driverMarkers[data.id].setOpacity(0.42);
      renderLivePeople();
      loadDrivers();
      const viewRep = document.getElementById('view-repartidores');
      if (viewRep && !viewRep.classList.contains('hidden')) renderDrivers();
    });

    socket.on('driver:sos', (data) => {
      // Strong vibration
      if (navigator.vibrate) navigator.vibrate([500, 200, 500, 200, 500]);
      // Sound alert
      playSOSSound();
      // Browser notification
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('🚨 SOS - ' + (data.name || 'Repartidor'), { body: 'Un repartidor necesita ayuda urgente!', requireInteraction: true });
      }
      // Toast
      showToast('🚨 SOS de ' + (data.name || 'Repartidor') + ' — Necesita ayuda!', 'error');
      // Show SOS modal
      showSOSAlert(data);
      // Mark on map
      if (map && data.lat && data.lng) {
        var sosMarker = L.circleMarker([data.lat, data.lng], {
          radius: 18, color: '#ef4444', fillColor: '#ef4444', fillOpacity: 0.4, weight: 3
        }).bindPopup('<strong>🚨 SOS</strong><br>' + escapeHtml(data.name || '') + '<br>' + new Date(data.timestamp).toLocaleTimeString('es-CO'));
        sosMarker.addTo(map);
        map.setView([data.lat, data.lng], 16);
        // Pulse the marker
        var pulseCount = 0;
        var pulseInterval = setInterval(function () {
          pulseCount++;
          sosMarker.setStyle({ fillOpacity: pulseCount % 2 === 0 ? 0.4 : 0.8 });
          if (pulseCount > 20) clearInterval(pulseInterval);
        }, 500);
        // Remove after 5 minutes
        setTimeout(function () { if (map) map.removeLayer(sosMarker); }, 300000);
      }
    });

    socket.on('notification', (data) => {
      // Show browser notification
      if ('Notification' in window && Notification.permission === 'granted') {
        let title = 'Notificacion';
        let body = '';
        switch (data.type) {
          case 'order_new':
            title = 'Nuevo Pedido';
            body = data.data && data.data.code ? data.data.code : '';
            break;
          case 'order_delivered':
            title = 'Pedido Entregado';
            body = data.data && data.data.code ? data.data.code : '';
            break;
          case 'driver_offline':
            title = 'Repartidor Desconectado';
            body = data.data && data.data.name ? data.data.name : '';
            break;
          default:
            title = 'Notificacion';
            body = data.type || '';
        }
        new Notification(title, { body: body });
      }
    });

    socket.on('disconnect', () => {
      console.log('Socket desconectado');
      const dot = document.getElementById('conn-dot');
      if (dot) dot.classList.remove('online');
    });
  }

  // ─── Route Polyline ──────────────────────────────────────────────────────

  async function showOrderRoute(orderId) {
    try {
      const res = await apiFetch('/api/orders/' + orderId + '/route');
      if (res.ok) {
        const points = await res.json();
        if (points.length === 0) {
          showToast('No hay datos de ruta para este pedido', 'warning');
          return;
        }
        // The map is in the "Pedidos y Mapa" console view
        tabBtns.forEach((b) => b.classList.remove('active'));
        document.querySelector('[data-tab="pedidos"]').classList.add('active');
        viewPedidos.classList.remove('hidden');
        viewRepartidores.classList.add('hidden');
        viewReportes.classList.add('hidden');
        const vChat = document.getElementById('view-chat'); if (vChat) vChat.classList.add('hidden');
        const vConfig = document.getElementById('view-config'); if (vConfig) vConfig.classList.add('hidden');
        const vAct = document.getElementById('view-actividad'); if (vAct) vAct.classList.add('hidden');
        initMap();

        // Remove previous route polyline
        if (currentRoutePolyline) {
          map.removeLayer(currentRoutePolyline);
        }

        const latlngs = points.map((p) => [p.lat, p.lng]);
        currentRoutePolyline = L.polyline(latlngs, {
          color: '#3b82f6',
          weight: 4,
          opacity: 0.8,
        }).addTo(map);

        map.fitBounds(currentRoutePolyline.getBounds(), { padding: [30, 30] });
      } else {
        showToast('Error al cargar la ruta', 'error');
      }
    } catch {
      showToast('Error de conexion', 'error');
    }
  }

  // ─── Copy Tracking Link ────────────────────────────────────────────────────

  function copyTrackingLink(code) {
    const url = location.origin + '/customer.html?code=' + encodeURIComponent(code);
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(() => {
        showToast('Link de seguimiento copiado', 'success');
      }).catch(() => {
        showToast('No se pudo copiar el link', 'error');
      });
    } else {
      // Fallback
      const ta = document.createElement('textarea');
      ta.value = url;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast('Link de seguimiento copiado', 'success');
    }
  }

  // ─── Reports ───────────────────────────────────────────────────────────────

  const reportRestaurant = document.getElementById('report-restaurant');
  const businessDate = daysAgo => new Date(Date.now()-5*3600000-daysAgo*86400000).toISOString().slice(0,10);
  reportFrom.value = businessDate(6);
  reportTo.value = businessDate(0);
  function reportParams() {
    const params = new URLSearchParams();
    if (reportFrom.value) params.set('from', reportFrom.value);
    if (reportTo.value) params.set('to', reportTo.value);
    if (reportRestaurant.value) params.set('restaurant_id', reportRestaurant.value);
    return params;
  }
  for (const [button, format] of [[btnExportCsv,'csv'],[btnExportPdf,'pdf']]) {
    button.addEventListener('click', () => downloadReport('/api/reports/orders?format=' + format + '&' + reportParams(),'reporte-pedidos.'+format));
  }
  for (const input of [reportFrom,reportTo,reportRestaurant]) input.addEventListener('change', () => btnLoadSummary.click());

  async function downloadReport(url, filename) {
    try {
      const res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + token } });
      if (res.ok) {
        const blob = await res.blob();
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(a.href);
        showToast('Reporte descargado', 'success');
      } else {
        showToast('Error al generar el reporte', 'error');
      }
    } catch {
      showToast('Error de conexion', 'error');
    }
  }

