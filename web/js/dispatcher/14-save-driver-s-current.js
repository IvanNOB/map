  // Remove and re-add all driver markers from the current `drivers` array
  function refreshDriverMarkers() {
    if (!map) return;
    Object.keys(driverMarkers).forEach((id) => {
      map.removeLayer(driverMarkers[id]);
      delete driverMarkers[id];
    });
    drivers.forEach((d) => {
      if (d.lat != null && d.lng != null) addDriverMarker(d);
    });
    renderLivePeople();
    fitDriversBounds();
  }

  // Draw pickup (green) + dropoff (red) markers and a connecting line for active orders
  function renderOrderPins() {
    if (!map || !orderLayerGroup) return;
    orderLayerGroup.clearLayers();
    orders.forEach((o) => {
      if (!['pending', 'assigned', 'picked_up', 'on_the_way'].includes(o.status)) return;
      const hasPickup = o.pickup_lat && o.pickup_lng;
      const hasDropoff = o.dropoff_lat && o.dropoff_lng;
      if (hasPickup) {
        L.marker([o.pickup_lat, o.pickup_lng], { icon: ICON_PICKUP() })
          .bindPopup('<strong>' + escapeHtml(o.code) + '</strong><br>🟢 Recogida<br>' + escapeHtml(o.pickup_address || ''))
          .addTo(orderLayerGroup);
      }
      if (hasDropoff) {
        L.marker([o.dropoff_lat, o.dropoff_lng], { icon: ICON_DROPOFF() })
          .bindPopup('<strong>' + escapeHtml(o.code) + '</strong><br>🔴 Entrega<br>' + escapeHtml(o.dropoff_address || ''))
          .addTo(orderLayerGroup);
      }
      if (hasPickup && hasDropoff) {
        L.polyline([[o.pickup_lat, o.pickup_lng], [o.dropoff_lat, o.dropoff_lng]], {
          color: '#f59e0b', weight: 2, dashArray: '6,8', opacity: 0.7,
        }).addTo(orderLayerGroup);
      }
    });
  }

  function addDriverMarker(d) {
    if (!d.lat || !d.lng) return;
    const speedText = Math.round((d.speed || 0) * 3.6) + ' km/h';
    const captured = d.last_location_at ? new Date(d.last_location_at) : null;
    const capturedText = captured && !Number.isNaN(captured.getTime())
      ? captured.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })
      : 'sin captura confirmada';
    const accuracyText = d.gps_accuracy != null && Number.isFinite(Number(d.gps_accuracy)) ? Math.round(Number(d.gps_accuracy)) + ' m' : 'no reportada';
    const freshnessText = d.connection_state === 'offline' ? 'Última ubicación conocida · sin conexión' : d.gps_state === 'fresh' ? 'GPS reciente' : 'Última ubicación conocida';
    const tooltipContent = escapeHtml(d.name) + ' | ' + speedText + ' | ' + capturedText;
    const popupContent = '<strong>' + escapeHtml(d.name) + '</strong><br>Estado: ' + escapeHtml(freshnessText) +
      '<br>Vehiculo: ' + escapeHtml(d.vehicle || '-') + '<br>Velocidad: ' + speedText +
      '<br>GPS capturado: ' + escapeHtml(capturedText) + '<br>Precision: ' + escapeHtml(accuracyText) +
      '<br><button class="btn btn-primary btn-sm" style="margin-top:6px;font-size:0.7rem;" data-save-driver="1">Guardar como lugar</button>';
    const marker = L.marker([d.lat, d.lng], { icon: ICON_DRIVER() })
      .bindPopup(popupContent)
      .bindTooltip(tooltipContent, { permanent: true, direction: 'top', offset: [0, -16], className: 'driver-label' });
    marker.on('popupopen', function (event) {
      const button = event.popup.getElement().querySelector('[data-save-driver]');
      if (button) button.addEventListener('click', function () {
        window._saveDriverLocationAsPOI(d.lat, d.lng, d.name);
      }, { once: true });
    });
    marker.addTo(map);
    if (d.status === 'offline') marker.setOpacity(0.42);
    driverMarkers[d.id] = marker;
  }

  // Save driver's current location as a Point of Interest
  window._saveDriverLocationAsPOI = async function(lat, lng, driverName) {
    const name = prompt('Nombre del lugar:', 'Ubicacion de ' + driverName);
    if (!name || !name.trim()) return;
    try {
      const res = await apiFetch('/api/places', {
        method: 'POST',
        body: JSON.stringify({ name: name.trim(), category: 'otro', address: '', lat: lat, lng: lng }),
      });
      if (res.ok) {
        showToast('📍 Lugar guardado: ' + name.trim(), 'success');
        loadPlaces();
      } else {
        showToast('Error al guardar lugar', 'error');
      }
    } catch (e) { showToast('Error de conexion', 'error'); }
  };

  function updateDriverMarker(data) {
    if (!map) return;
    const speedText = Math.round((data.speed || 0) * 3.6) + ' km/h';
    const capturedText = data.captured_at
      ? new Date(data.captured_at).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })
      : 'sin captura confirmada';
    const accuracyText = data.accuracy != null && Number.isFinite(Number(data.accuracy)) ? Math.round(Number(data.accuracy)) + ' m' : 'no reportada';
    const tooltipContent = escapeHtml(data.name) + ' | ' + speedText + ' | ' + capturedText;
    const popupContent = '<strong>' + escapeHtml(data.name) + '</strong><br>GPS capturado: ' +
      escapeHtml(capturedText) + '<br>Precision: ' + escapeHtml(accuracyText) + '<br>' + speedText;
    if (driverMarkers[data.id]) {
      driverMarkers[data.id].setLatLng([data.lat, data.lng]);
      driverMarkers[data.id].setPopupContent(popupContent);
      if (driverMarkers[data.id].getTooltip()) driverMarkers[data.id].setTooltipContent(tooltipContent);
    } else {
      const marker = L.marker([data.lat, data.lng], { icon: ICON_DRIVER() })
        .bindPopup(popupContent)
        .bindTooltip(tooltipContent, { permanent: true, direction: 'top', offset: [0, -16], className: 'driver-label' });
      marker.addTo(map);
      driverMarkers[data.id] = marker;
    }
    renderLivePeople();
  }

  // ─── Live people panel (who is online right now) ────────────────────────────
  function renderLivePeople() {
    const box = document.getElementById('live-people-list');
    const countEl = document.getElementById('live-count');
    if (!box) return;
    const online = drivers.filter((d) => d.lat && d.lng && d.status !== 'offline');
    if (countEl) countEl.textContent = online.length;
    if (online.length === 0) {
      box.innerHTML = '<p class="live-empty">Nadie en línea por ahora.</p>';
      return;
    }
    box.innerHTML = online.map((d) => {
      const speed = Math.round((d.speed || 0) * 3.6);
      const speedClass = speed > 40 ? 'speed-fast' : speed > 0 ? 'speed-moving' : 'speed-stopped';
      return '<div class="live-person" data-center="' + d.id + '">' +
        '<span class="live-avatar">🛵</span>' +
        '<div class="live-info">' +
          '<span class="live-name">' + escapeHtml(d.name) + '</span>' +
          '<span class="live-meta">' + escapeHtml(d.vehicle || 'Repartidor') + '</span>' +
        '</div>' +
        '<span class="live-speed ' + speedClass + '">' + speed + ' km/h</span>' +
        '<button class="btn btn-outline btn-sm live-go" data-center="' + d.id + '">Ver</button>' +
      '</div>';
    }).join('');
    box.querySelectorAll('[data-center]').forEach((el) => {
      el.addEventListener('click', (e) => { e.stopPropagation(); centerOnDriver(parseInt(el.dataset.center)); });
    });
  }

  function centerOnDriver(id) {
    const m = driverMarkers[id];
    if (m && map) { map.setView(m.getLatLng(), 16); m.openPopup(); }
  }

  function fitDriversBounds() {
    if (!map) return;
    const ms = Object.values(driverMarkers);
    if (ms.length === 0) return;
    try { map.fitBounds(L.featureGroup(ms).getBounds().pad(0.3), { maxZoom: 15 }); } catch (e) {}
  }

  (function () {
    const btnFitPeople = document.getElementById('btn-fit-people');
    if (btnFitPeople) btnFitPeople.addEventListener('click', fitDriversBounds);
  })();

  function removeDriverMarker(data) {
    if (!map) return;
    if (driverMarkers[data.id]) {
      map.removeLayer(driverMarkers[data.id]);
      delete driverMarkers[data.id];
    }
  }

  // ─── Socket.IO ──────────────────────────────────────────────────────────────

