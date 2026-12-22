  function renderOrders() {
    ordersList.innerHTML = '';

    // Apply client-side search over the loaded orders
    let list = orders;
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      list = orders.filter((o) =>
        (o.code && o.code.toLowerCase().includes(q)) ||
        (o.customer_name && o.customer_name.toLowerCase().includes(q)) ||
        (o.pickup_address && o.pickup_address.toLowerCase().includes(q)) ||
        (o.dropoff_address && o.dropoff_address.toLowerCase().includes(q))
      );
    }

    if (list.length === 0) {
      ordersList.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:2rem;">No hay pedidos</p>';
      renderOrderPins();
      return;
    }
    list.forEach((order) => {
      const dName = getDriverName(order.driver_id);
      const card = document.createElement('div');
      card.className = 'order-card order-clickable status-' + order.status;
      card.dataset.orderId = order.id;
      card.title = 'Clic para ver este pedido en el mapa';
      const waBtn = order.customer_phone
        ? '<button class="btn btn-whatsapp btn-sm" data-wa="' + escapeHtml(order.code) + '" data-phone="' + escapeHtml(order.customer_phone) + '">WhatsApp</button>'
        : '';
      card.innerHTML = `
        <div>
          <span class="order-code">${escapeHtml(order.code)}</span>
          <span class="badge badge-${escapeHtml(order.status)}">${escapeHtml(statusLabel(order.status))}</span>
        </div>
        <div class="order-info">
          <div class="order-customer">${escapeHtml(order.customer_name)}</div>
          <div class="order-addresses">
            <strong>🟢 Recogida:</strong> ${escapeHtml(order.pickup_address || '-')} &rarr; <strong>🔴 Entrega:</strong> ${escapeHtml(order.dropoff_address || '-')}
          </div>
          ${order.status === 'pending' ? nearestHintHtml(order) : ''}
          <div class="order-meta">
            ${dName ? '<span>Repartidor: ' + escapeHtml(dName) + '</span>' : ''}
            <span>${escapeHtml(formatTime(order.created_at))}</span>
            ${order.amount ? '<span>$' + escapeHtml(String(order.amount)) + '</span>' : ''}
            ${order.estimated_distance_km ? '<span>📏 ' + escapeHtml(String(order.estimated_distance_km)) + ' km</span>' : ''}
            ${order.scheduled_at ? '<span title="Programado">📅 ' + escapeHtml(formatTime(order.scheduled_at)) + '</span>' : ''}
            ${order.branch_id ? '<span>🏢 ' + escapeHtml(branchName(order.branch_id)) + '</span>' : ''}
            ${order.restaurant_id ? '<span title="Enviado por restaurante">🍴 ' + escapeHtml(restaurantName(order.restaurant_id)) + '</span>' : ''}
          </div>
        </div>
        <div class="order-actions">
          ${order.status !== 'cancelled' ? '<button class="btn btn-outline btn-sm" data-edit="' + order.id + '">✏️ Editar</button>' : ''}
          ${order.status === 'pending' ? '<button class="btn btn-primary btn-sm" data-assign="' + order.id + '">Asignar</button>' : ''}
          ${order.status === 'pending' ? '<button class="btn btn-outline btn-sm" data-auto="' + order.id + '" title="Asignar al repartidor disponible mas cercano">⚡ Auto-asignar</button>' : ''}
          ${['assigned', 'picked_up', 'on_the_way'].includes(order.status) ? '<button class="btn btn-warning btn-sm" data-reassign="' + order.id + '">🔄 Reasignar</button>' : ''}
          ${['assigned', 'picked_up', 'on_the_way'].includes(order.status) ? '<button class="btn btn-outline btn-sm" data-route="' + order.id + '">Ver Ruta</button>' : ''}
          ${order.status === 'delivered' ? '<button class="btn btn-outline btn-sm proof-thumb-btn" data-proof="' + order.id + '">📸 Foto</button>' : ''}
          <button class="btn btn-outline btn-sm" data-copy-link="${escapeHtml(order.code)}">Copiar Link</button>
          ${waBtn}
          ${['pending', 'assigned'].includes(order.status) ? '<button class="btn btn-danger btn-sm" data-cancel="' + order.id + '">Cancelar</button>' : ''}
        </div>
        ${order.rating ? '<div class="review-box">⭐ ' + escapeHtml(String(order.rating)) + '/5' + (order.review ? ' — &ldquo;' + escapeHtml(order.review) + '&rdquo;' : '') + '</div>' : ''}
      `;
      ordersList.appendChild(card);
    });

    // Event delegation for order actions
    ordersList.querySelectorAll('[data-assign]').forEach((btn) => {
      btn.addEventListener('click', () => openAssignModal(parseInt(btn.dataset.assign)));
    });
    ordersList.querySelectorAll('[data-reassign]').forEach((btn) => {
      btn.addEventListener('click', () => openAssignModal(parseInt(btn.dataset.reassign)));
    });
    ordersList.querySelectorAll('[data-edit]').forEach((btn) => {
      btn.addEventListener('click', () => openEditOrder(parseInt(btn.dataset.edit)));
    });
    ordersList.querySelectorAll('[data-auto]').forEach((btn) => {
      btn.addEventListener('click', () => autoAssign(parseInt(btn.dataset.auto)));
    });
    ordersList.querySelectorAll('[data-proof]').forEach((btn) => {
      btn.addEventListener('click', () => viewProof(parseInt(btn.dataset.proof)));
    });
    ordersList.querySelectorAll('[data-cancel]').forEach((btn) => {
      btn.addEventListener('click', () => cancelOrder(parseInt(btn.dataset.cancel)));
    });
    ordersList.querySelectorAll('[data-route]').forEach((btn) => {
      btn.addEventListener('click', () => showOrderRoute(parseInt(btn.dataset.route)));
    });
    ordersList.querySelectorAll('[data-copy-link]').forEach((btn) => {
      btn.addEventListener('click', () => copyTrackingLink(btn.dataset.copyLink));
    });
    ordersList.querySelectorAll('[data-wa]').forEach((btn) => {
      btn.addEventListener('click', () => sendWhatsApp(btn.dataset.phone, btn.dataset.wa));
    });

    // Clic en la tarjeta (no en un boton) -> volar al pedido en el mapa
    ordersList.querySelectorAll('.order-card').forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('button, a, input, textarea, select')) return;
        focusOrderOnMap(parseInt(card.dataset.orderId));
      });
    });

    renderOrderPins();
  }

  // ─── Enfocar un pedido en el mapa (despacho rápido) ──────────────────────────
  let orderHighlight = null;
  function focusOrderOnMap(orderId) {
    const o = orders.find((x) => x.id === orderId);
    if (!o) return;

    // Marcar la tarjeta seleccionada
    ordersList.querySelectorAll('.order-card.selected').forEach((c) => c.classList.remove('selected'));
    const card = ordersList.querySelector('[data-order-id="' + orderId + '"]');
    if (card) card.classList.add('selected');

    if (!map) initMap();

    const pts = [];
    if (o.pickup_lat && o.pickup_lng) pts.push([o.pickup_lat, o.pickup_lng]);
    if (o.dropoff_lat && o.dropoff_lng) pts.push([o.dropoff_lat, o.dropoff_lng]);

    if (pts.length === 0) {
      showToast('Este pedido aun no tiene ubicacion en el mapa', 'warning');
      return;
    }

    // Anillo de resaltado sobre el punto de recogida (o entrega)
    if (orderHighlight) { map.removeLayer(orderHighlight); orderHighlight = null; }
    orderHighlight = L.circleMarker(pts[0], {
      radius: 24, color: '#f59e0b', weight: 3, fillColor: '#f59e0b', fillOpacity: 0.15,
    }).addTo(map);

    if (pts.length === 1) {
      map.setView(pts[0], 16);
    } else {
      try { map.fitBounds(pts, { padding: [60, 60], maxZoom: 16 }); } catch (e) {}
    }
  }

  // ─── WhatsApp notify ─────────────────────────────────────────────────────
  function sendWhatsApp(phone, code) {
    const digits = String(phone).replace(/[^0-9]/g, '');
    const url = location.origin + '/customer.html?code=' + encodeURIComponent(code);
    const msg = [
      '*SERVICIOS GHOST*',
      '',
      'En Servicios Ghost no nos detenemos y seguimos evolucionando para ti! Queremos contarte que hemos activado un nuevo sistema de seguimiento de pedidos.',
      '',
      'A partir de ahora, tendras el control total de tus entregas:',
      '- Mayor tranquilidad: Sabras exactamente el estado de tu domicilio.',
      '- Maxima seguridad: Todo monitoreado directamente por nuestra central logistica.',
      '- Rapidez garantizada: Rompemos las barreras del tiempo con tecnologia premium.',
      '',
      'Sigue tu pedido *' + code + '* en tiempo real aqui:',
      url,
      '',
      'Tienes un antojo o necesitas despachar en tu negocio? Pruebalo ya mismo! Tu entrega esta en las mejores manos.',
      '',
      'Guarda nuestro contacto y pide al instante: 321 428 6626',
    ].join('\n');
    window.open('https://wa.me/' + digits + '?text=' + encodeURIComponent(msg), '_blank');
  }

  // ─── Order search ─────────────────────────────────────────────────────────
  (function bindSearch() {
    const input = document.getElementById('order-search');
    if (input) {
      input.addEventListener('input', () => {
        searchTerm = input.value.trim();
        renderOrders();
      });
    }
  })();

  function getDriverName(driverId) {
    if (!driverId) return '';
    const d = drivers.find((dr) => dr.id === driverId);
    return d ? d.name : 'Repartidor #' + driverId;
  }

  // Sugiere el repartidor disponible mas cercano al punto de recogida (eficiencia)
  function nearestHintHtml(order) {
    if (order.pickup_lat == null || order.pickup_lng == null) return '';
    let best = null, bestKm = Infinity;
    drivers.forEach((d) => {
      if (d.status === 'offline' || d.lat == null || d.lng == null) return;
      const km = haversineKm(order.pickup_lat, order.pickup_lng, d.lat, d.lng);
      if (km < bestKm) { bestKm = km; best = d; }
    });
    if (!best) return '<div class="near-driver none">⚠️ Sin repartidores en linea</div>';
    return '<div class="near-driver">🛵 Mas cercano: <strong>' + escapeHtml(best.name) +
      '</strong> · ' + bestKm.toFixed(1) + ' km</div>';
  }

  // ─── Filter ─────────────────────────────────────────────────────────────────

  document.querySelectorAll('.filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      currentFilter = btn.dataset.filter;
      loadOrders();
    });
  });

  // ─── Create Order ──────────────────────────────────────────────────────────

  function haversineKm(a, b, c, d) {
    const R = 6371, toR = (x) => x * Math.PI / 180;
    const dLat = toR(c - a), dLng = toR(d - b);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a)) * Math.cos(toR(c)) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  }

  function setPickerField(kind, lat, lng) {
    document.getElementById(kind + '_lat').value = lat;
    document.getElementById(kind + '_lng').value = lng;
  }

  // Fetch fastest driving route geometry from OSRM (free, no key)
  async function osrmRoute(lat1, lng1, lat2, lng2) {
    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${lng1},${lat1};${lng2},${lat2}?overview=full&geometries=geojson`;
      const res = await fetch(url);
      if (!res.ok) return null;
      const data = await res.json();
      const r = data.routes && data.routes[0];
      if (!r) return null;
      const latlngs = r.geometry.coordinates.map((c) => [c[1], c[0]]); // [lng,lat] -> [lat,lng]
      return { distanceKm: r.distance / 1000, minutes: r.duration / 60, latlngs };
    } catch (e) {
      return null;
    }
  }

  /**
   * Tarifa fija de domicilio por horario:
   * - $3000 hasta las 9:00 PM (21:00)
   * - $4000 después de las 9:00 PM
   */
  function getDeliveryFare() {
    const hour = new Date().getHours();
    return hour >= 21 ? 4000 : 3000;
  }

