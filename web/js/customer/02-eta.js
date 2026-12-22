  function displayTrackingData(data) {
    var order = data.order;
    var driver = data.driver;

    // If switching to a different order, clear previous markers/route
    if (map && currentCode && currentCode !== order.code) {
      [pickupMarker, dropoffMarker, driverMarker, routePolyline].forEach(function (m) {
        if (m) map.removeLayer(m);
      });
      pickupMarker = dropoffMarker = driverMarker = routePolyline = null;
      routePoints = [];
    }

    currentOrder = order;
    dropoffLat = order.dropoff_lat || null;
    dropoffLng = order.dropoff_lng || null;

    trackCode.textContent = order.code;
    trackStatusBadge.textContent = statusLabel(order.status);
    trackStatusBadge.className = 'badge badge-' + order.status;
    if (trackDropoff) trackDropoff.textContent = order.dropoff_address || 'Por confirmar';

    var rowDriver = document.getElementById('row-driver');
    if (driver) {
      var veh = [];
      if (driver.vehicle) veh.push(driver.vehicle);
      if (driver.plate) veh.push('(' + driver.plate + ')');
      trackDriver.textContent = (driver.name || 'Repartidor') + (veh.length ? ' · ' + veh.join(' ') : '');
      if (rowDriver) rowDriver.classList.remove('hidden');
    } else {
      if (rowDriver) rowDriver.classList.add('hidden');
    }

    // ETA
    if (data.eta_minutes != null) {
      trackEta.textContent = data.eta_minutes + ' min';
      trackEtaContainer.classList.remove('hidden');
    } else {
      trackEta.textContent = '--';
      trackEtaContainer.classList.remove('hidden');
    }

    // Show results, hide error
    trackingResults.classList.remove('hidden');
    trackingError.classList.add('hidden');

    // Init map and show driver marker
    initMap();
    currentCode = order.code;
    setStaticMarkers(order);
    // Only reveal the driver's live position while the order is active.
    if (isActiveStatus(order.status) && driver && driver.lat != null && driver.lng != null) {
      setDriverMarker(driver.lat, driver.lng, driver.name);
    } else {
      removeDriverMarker();
    }

    // Draw route from history
    if (data.route && data.route.length > 0) {
      drawRoute(data.route);
    }

    // Timeline + Rating
    renderTimeline(order);
    handleRating(order);
    renderConfirmAddress(order);
    renderStatusHint(order);
  }

  // ─── Mensaje guía según el estado (para que el cliente no se confunda) ────
  function renderStatusHint(order) {
    var el = document.getElementById('map-hint');
    if (!el || !order) return;
    var msg = '';
    var cls = 'map-hint';
    switch (order.status) {
      case 'pending':
        msg = '⏳ Estamos asignando un repartidor a tu pedido...';
        break;
      case 'assigned':
        msg = '📦 Tu repartidor ya fue asignado. Aparecerá en el mapa cuando recoja tu pedido.';
        break;
      case 'picked_up':
      case 'on_the_way':
        msg = '🛵 ¡Tu repartidor va en camino! Sigue su ubicación en el mapa.';
        cls += ' success';
        break;
      case 'delivered':
        msg = '✅ ¡Tu pedido fue entregado! Gracias por usar Servicio Ghost.';
        cls += ' success';
        break;
      case 'cancelled':
        msg = '❌ Este pedido fue cancelado.';
        cls += ' danger';
        break;
      default:
        msg = '';
    }
    if (!msg) { el.classList.add('hidden'); return; }
    el.textContent = msg;
    el.className = cls;
  }

  // ─── Confirmar dirección de entrega (cliente) ────────────────────────────
  function renderConfirmAddress(order) {
    var box = document.getElementById('confirm-address-box');
    if (!box) return;
    // Solo se puede confirmar mientras el pedido sigue en proceso.
    if (!order || order.status === 'delivered' || order.status === 'cancelled') {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');
    var input = document.getElementById('confirm-address-input');
    var statusEl = document.getElementById('confirm-address-status');
    if (input && document.activeElement !== input) {
      var addr = order.dropoff_address;
      input.value = (addr && addr !== 'Ubicacion compartida por el cliente') ? addr : '';
    }
    if (statusEl) {
      if (order.dropoff_confirmed) {
        statusEl.textContent = '✅ Dirección confirmada. Puedes actualizarla si lo necesitas.';
        statusEl.className = 'confirm-hint confirmed';
      } else {
        statusEl.textContent = 'Confirma tu dirección para que el repartidor llegue más rápido.';
        statusEl.className = 'confirm-hint';
      }
    }
  }

  function wireConfirmAddress() {
    var useBtn = document.getElementById('btn-use-location');
    var confirmBtn = document.getElementById('btn-confirm-address');
    var coordsEl = document.getElementById('confirm-coords');
    if (useBtn) useBtn.onclick = function () {
      if (!navigator.geolocation) { showToast('Tu dispositivo no permite ubicacion', 'warning'); return; }
      useBtn.disabled = true;
      var original = useBtn.textContent;
      useBtn.textContent = 'Obteniendo ubicacion...';
      navigator.geolocation.getCurrentPosition(function (pos) {
        confirmLat = pos.coords.latitude;
        confirmLng = pos.coords.longitude;
        if (coordsEl) { coordsEl.classList.remove('hidden'); coordsEl.textContent = '📍 Ubicación lista ✓'; }
        useBtn.disabled = false;
        useBtn.textContent = '📍 Actualizar mi ubicación';
        showToast('Ubicación obtenida', 'success');
      }, function () {
        useBtn.disabled = false;
        useBtn.textContent = original;
        showToast('No se pudo obtener tu ubicación. Activa el GPS y permite el acceso.', 'error');
      }, { enableHighAccuracy: true, timeout: 10000 });
    };
    if (confirmBtn) confirmBtn.onclick = submitConfirmAddress;
  }

  async function submitConfirmAddress() {
    if (!currentCode) return;
    var input = document.getElementById('confirm-address-input');
    var address = input ? input.value.trim() : '';
    if (!address && confirmLat == null) {
      showToast('Escribe tu dirección o comparte tu ubicación', 'warning');
      return;
    }
    var btn = document.getElementById('btn-confirm-address');
    if (btn) btn.disabled = true;
    try {
      var res = await fetch('/api/track/' + encodeURIComponent(currentCode) + '/address', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: address, lat: confirmLat, lng: confirmLng }),
      });
      var data = await res.json();
      if (res.ok) {
        showToast('¡Dirección confirmada! Gracias.', 'success');
        if (currentOrder) {
          currentOrder.dropoff_address = data.dropoff_address;
          currentOrder.dropoff_lat = data.dropoff_lat;
          currentOrder.dropoff_lng = data.dropoff_lng;
          currentOrder.dropoff_confirmed = true;
        }
        if (trackDropoff) trackDropoff.textContent = data.dropoff_address || '-';
        dropoffLat = data.dropoff_lat;
        dropoffLng = data.dropoff_lng;
        if (data.dropoff_lat != null && data.dropoff_lng != null) {
          updateDropoffMarker(data.dropoff_lat, data.dropoff_lng, data.dropoff_address);
        }
        renderConfirmAddress(currentOrder);
      } else {
        showToast(data.error || 'No se pudo confirmar la dirección', 'error');
      }
    } catch (e) {
      showToast('Error de conexión', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function updateDropoffMarker(lat, lng, address) {
    if (!map) return;
    if (dropoffMarker) {
      dropoffMarker.setLatLng([lat, lng]);
    } else {
      dropoffMarker = L.marker([lat, lng], { icon: pinIcon('dropoff', '🔴') }).addTo(map);
    }
    dropoffMarker.bindPopup('🔴 Entrega<br>' + escapeHtml(address || ''));
    try { map.setView([lat, lng], 15); } catch (e) {}
  }

  // ─── Timeline ─────────────────────────────────────────────────────────────
  function fmt(ts) {
    if (!ts) return '';
    var d = new Date(ts.indexOf('T') === -1 ? ts.replace(' ', 'T') + 'Z' : ts);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString('es', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  function renderTimeline(order) {
    var el = document.getElementById('timeline');
    if (!el) return;
    if (order.status === 'cancelled') {
      el.classList.remove('hidden');
      el.innerHTML = '<div class="tl-cancelled">Pedido cancelado</div>';
      return;
    }
    var steps = [
      { key: 'created', label: 'Pedido recibido', icon: '📝', at: order.created_at },
      { key: 'assigned', label: 'Repartidor asignado', icon: '🧑‍🦱', at: order.assigned_at },
      { key: 'picked_up', label: 'Pedido recogido', icon: '📦', at: order.picked_up_at },
      { key: 'on_the_way', label: 'En camino', icon: '🛵', at: order.on_the_way_at },
      { key: 'delivered', label: 'Entregado', icon: '✅', at: order.delivered_at },
    ];
    var order_idx = ['pending', 'assigned', 'picked_up', 'on_the_way', 'delivered'];
    var current = order_idx.indexOf(order.status);
    if (order.status === 'pending') current = 0;

    var html = '';
    steps.forEach(function (s, i) {
      var done = i <= current;
      var active = i === current;
      html += '<div class="tl-step ' + (done ? 'done' : '') + (active ? ' active' : '') + '">' +
        '<div class="tl-dot">' + s.icon + '</div>' +
        '<div class="tl-body"><div class="tl-label">' + s.label + '</div>' +
        (s.at ? '<div class="tl-time">' + fmt(s.at) + '</div>' : '') + '</div></div>';
    });
    el.innerHTML = html;
    el.classList.remove('hidden');
  }

  // ─── Rating ─────────────────────────────────────────────────────────────────
  let selectedRating = 0;

