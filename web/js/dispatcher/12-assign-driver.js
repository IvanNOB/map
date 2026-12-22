  formNewOrder.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(formNewOrder);
    const num = (v) => { const n = parseFloat(v); return isNaN(n) ? undefined : n; };
    const body = {
      initial_driver_id: editingOrderId == null ? Number(document.getElementById('initial-driver').value) || undefined : undefined,
      restaurant_id: Number(fd.get('restaurant_id')) || undefined,
      customer_name: fd.get('customer_name'),
      customer_phone: fd.get('customer_phone'),
      pickup_address: fd.get('pickup_address'),
      dropoff_address: fd.get('dropoff_address'),
      pickup_lat: num(fd.get('pickup_lat')),
      pickup_lng: num(fd.get('pickup_lng')),
      dropoff_lat: num(fd.get('dropoff_lat')),
      dropoff_lng: num(fd.get('dropoff_lng')),
      items: fd.get('items'),
      notes: fd.get('notes'),
      amount: parseFloat(fd.get('amount')) || getDeliveryFare(),
      payment_method: fd.get('payment_method'),
      scheduled_at: fd.get('scheduled_at') ? fd.get('scheduled_at').replace('T', ' ') + ':00' : undefined,
      branch_id: fd.get('branch_id') ? parseInt(fd.get('branch_id')) : undefined,
    };
    try {
      const editing = editingOrderId != null;
      const res = await apiFetch(editing ? '/api/orders/' + editingOrderId : '/api/orders', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify(body),
      });
      if (res.ok) {
        showToast(editing ? 'Pedido actualizado' : 'Pedido creado exitosamente', 'success');
        modalNewOrder.classList.add('hidden');
        editingOrderId = null;
        setOrderModalMode(false);
        formNewOrder.reset();
        resetPicker();
        loadOrders();
        loadStats();
      } else {
        const err = await res.json();
        showToast(err.error || 'Error al guardar pedido', 'error');
      }
    } catch {
      showToast('Error de conexion', 'error');
    }
  });

  // ─── Assign Driver ─────────────────────────────────────────────────────────

  function openAssignModal(orderId) {
    assigningOrderId = orderId;
    assignSelect.innerHTML = '';
    drivers.forEach((d) => {
      const opt = document.createElement('option');
      opt.value = d.id;
      opt.textContent = d.name + (d.status ? ' (' + d.status + ')' : '');
      assignSelect.appendChild(opt);
    });
    modalAssign.classList.remove('hidden');
  }

  btnCancelAssign.addEventListener('click', () => modalAssign.classList.add('hidden'));

  btnConfirmAssign.addEventListener('click', async () => {
    const driverId = parseInt(assignSelect.value);
    if (!driverId || !assigningOrderId) return;
    const notifyWa = document.getElementById('notify-wa');
    const wantWa = notifyWa ? notifyWa.checked : false;
    const orderId = assigningOrderId;
    try {
      const res = await apiFetch('/api/orders/' + orderId + '/assign', {
        method: 'POST',
        body: JSON.stringify({ driver_id: driverId }),
      });
      if (res.ok) {
        const order = await res.json();
        const driver = drivers.find((d) => d.id === driverId);
        showToast('Repartidor asignado', 'success');
        modalAssign.classList.add('hidden');
        if (wantWa) notifyCustomerWhatsApp(order, driver ? driver.name : '');
        const notifyGroup = document.getElementById('notify-group-wa');
        if (notifyGroup && notifyGroup.checked) notifyGroupWhatsApp(order, driver ? driver.name : '');
        loadOrders();
        loadStats();
      } else {
        const err = await res.json();
        showToast(err.error || 'Error al asignar', 'error');
      }
    } catch {
      showToast('Error de conexion', 'error');
    }
  });

  // Auto-assign to nearest available driver
  async function autoAssign(orderId) {
    try {
      const res = await apiFetch('/api/orders/' + orderId + '/auto-assign', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        showToast('Asignado automaticamente a ' + (data.driver_name || 'repartidor'), 'success');
        notifyCustomerWhatsApp(data.order, data.driver_name || '');
        notifyGroupWhatsApp(data.order, data.driver_name || '');
        loadOrders();
        loadStats();
      } else {
        showToast(data.error || 'No se pudo auto-asignar', 'warning');
      }
    } catch {
      showToast('Error de conexion', 'error');
    }
  }

  // Open WhatsApp compose with tracking link (customer notification)
  function notifyCustomerWhatsApp(order, driverName) {
    if (!order || !order.customer_phone) return;
    const digits = String(order.customer_phone).replace(/[^0-9]/g, '');
    if (!digits) return;
    const url = location.origin + '/customer.html?code=' + encodeURIComponent(order.code);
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
      'Sigue tu pedido *' + order.code + '* en tiempo real aqui:',
      url,
      '',
      'Tienes un antojo o necesitas despachar en tu negocio? Pruebalo ya mismo! Tu entrega esta en las mejores manos.',
      '',
      'Guarda nuestro contacto y pide al instante: 321 428 6626',
    ].join('\n');
    window.open('https://wa.me/' + digits + '?text=' + encodeURIComponent(msg), '_blank');
  }

  // Enviar al grupo de WhatsApp de Servicio Ghost
  function notifyGroupWhatsApp(order, driverName) {
    if (!order) return;
    const today = new Date().toLocaleDateString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const phone = order.customer_phone ? String(order.customer_phone).replace(/[^0-9+]/g, '') : 'No registrado';
    // Buscar el nombre del lugar guardado si las coordenadas coinciden
    let negocio = order.pickup_address || 'No especificado';
    if (order.pickup_lat && order.pickup_lng && typeof places !== 'undefined') {
      const matchPlace = places.find(p => p.lat && p.lng && Math.abs(p.lat - order.pickup_lat) < 0.001 && Math.abs(p.lng - order.pickup_lng) < 0.001);
      if (matchPlace) negocio = matchPlace.name;
    }
    // Si parece coordenada (contiene ° o empieza con número y tiene N/S/E/W), buscar nombre
    if (/[\d°'"NSEW]/.test(negocio) && negocio.length > 15 && typeof places !== 'undefined' && places.length > 0) {
      const firstPlace = places.find(p => p.name);
      if (firstPlace && order.pickup_lat) {
        const matchP = places.find(p => p.lat && Math.abs(p.lat - order.pickup_lat) < 0.001);
        if (matchP) negocio = matchP.name;
      }
    }
    const dropoff = order.dropoff_address || 'No especificada';
    // Contar domicilios realizados hoy por este repartidor
    const driverId = order.driver_id;
    const todayStr = new Date().toISOString().slice(0, 10);
    const domiCount = orders.filter(o => o.driver_id === driverId && o.status !== 'cancelled' && o.created_at && o.created_at.slice(0, 10) === todayStr).length;
    const driverMention = driverName ? '@' + driverName : 'Por asignar';
    const msg = `⚡ SERVICIO GHOST ⚡\n${today}\n🛵 DOMI #${domiCount} del día\n👤 Repartidor: ${driverMention}\n🏢 Negocio: ${negocio}\n📍 Dirección: ${dropoff}\n📱 Celular: ${phone}`;
    // Copiar mensaje al portapapeles y abrir el grupo
    if (navigator.clipboard) {
      navigator.clipboard.writeText(msg).then(() => {
        showToast('Mensaje copiado. Pega en el grupo de WhatsApp.', 'success');
        window.open('https://chat.whatsapp.com/FO1HRzeU8YMGpsoJNyahlQ', '_blank');
      }).catch(() => {
        window.open('https://chat.whatsapp.com/FO1HRzeU8YMGpsoJNyahlQ', '_blank');
      });
    } else {
      window.open('https://chat.whatsapp.com/FO1HRzeU8YMGpsoJNyahlQ', '_blank');
    }
  }

  // ─── Cancel Order ──────────────────────────────────────────────────────────

  async function cancelOrder(orderId) {
    if (!confirm('Cancelar este pedido?')) return;
    try {
      const res = await apiFetch('/api/orders/' + orderId, { method: 'DELETE' });
      if (res.ok) {
        showToast('Pedido cancelado', 'warning');
        loadOrders();
        loadStats();
      } else {
        const err = await res.json();
        showToast(err.error || 'Error', 'error');
      }
    } catch {
      showToast('Error de conexion', 'error');
    }
  }

  // ─── Render Drivers ─────────────────────────────────────────────────────────

  for (const id of ['fleet-search','fleet-status']) document.getElementById(id).addEventListener('input', renderDrivers);
  function renderDrivers() {
    driversGrid.replaceChildren();
    const term = document.getElementById('fleet-search').value.trim().toLocaleLowerCase();
    const status = document.getElementById('fleet-status').value;
    const visible = drivers.filter(d => (!status || d.status === status) && [d.name,d.plate].join(' ').toLocaleLowerCase().includes(term));
    if (!visible.length) { driversGrid.textContent = 'Sin repartidores para esta selección.'; return; }
    visible.forEach((d) => {
      const statusClass = d.status === 'available' ? 'online' : d.status === 'busy' ? 'busy' : 'offline';
      const statusText = d.status === 'available' ? 'Disponible' : d.status === 'busy' ? 'Ocupado' : 'Desconectado';
      const statusBadge = d.status === 'available' ? 'delivered' : d.status === 'busy' ? 'assigned' : 'cancelled';
      const speed = Math.round((d.speed || 0) * 3.6);
      const isOnline = d.status !== 'offline';
      const connectionText = d.connection_state === 'online' ? 'App conectada' : 'Sin comunicacion reciente';
      const gpsText = d.gps_state === 'fresh' ? 'GPS reciente' : d.gps_state === 'stale' ? 'Ultimo GPS desactualizado' : 'Sin captura GPS';
      const gpsCapturedText = d.last_location_at
        ? new Date(d.last_location_at).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' })
        : 'Sin registro';

      const card = document.createElement('div');
      card.className = 'driver-card driver-card--' + statusClass;
      card.innerHTML = `
        <div class="driver-card-top">
          <div class="driver-card-identity">
            <span class="driver-avatar">${isOnline ? '🛵' : '👤'}</span>
            <div>
              <h3 class="driver-card-name">${escapeHtml(d.name)}</h3>
              <span class="badge badge-${statusBadge}"><span class="status-dot ${statusClass}"></span> ${statusText}</span>
            </div>
          </div>
          ${isOnline ? '<div class="driver-card-speed"><span class="driver-card-speed-value">' + speed + '</span><span class="driver-card-speed-unit">km/h</span></div>' : ''}
        </div>
        <div class="driver-card-stats">
          <div class="driver-stat-mini"><span class="driver-stat-num">${d.deliveries_today || 0}</span><span class="driver-stat-lbl">Hoy</span></div>
          <div class="driver-stat-mini"><span class="driver-stat-num">${d.deliveries_week || 0}</span><span class="driver-stat-lbl">Semana</span></div>
          <div class="driver-stat-mini"><span class="driver-stat-num">${d.deliveries || 0}</span><span class="driver-stat-lbl">Total</span></div>
          <div class="driver-stat-mini"><span class="driver-stat-num">$${(d.earnings_today || 0).toLocaleString()}</span><span class="driver-stat-lbl">$ Hoy</span></div>
        </div>
        <div class="driver-card-info">
          ${d.vehicle ? '<span>🛵 ' + escapeHtml(d.vehicle) + (d.plate ? ' · ' + escapeHtml(d.plate) : '') + '</span>' : ''}
          ${d.phone ? '<span>📱 ' + escapeHtml(d.phone) + '</span>' : ''}
          ${d.avg_rating ? '<span>⭐ ' + escapeHtml(String(d.avg_rating)) + '</span>' : ''}
        </div>
        <div class="driver-gps-status">
          <span>${escapeHtml(connectionText)}</span>
          <span>${escapeHtml(gpsText)}</span>
          <span>Captura: ${escapeHtml(gpsCapturedText)}</span>
        </div>
        <div class="driver-card-actions">
          <button class="btn btn-outline btn-sm" data-edit-driver="${d.id}">Editar</button>
          <button class="btn btn-outline btn-sm" data-history-driver="${d.id}">📊 Historial</button>
          <button class="btn btn-warning btn-sm" data-vibrate-driver="${d.id}" title="Enviar alerta para que active la ubicacion">📍 UBI</button>
          <button class="btn btn-danger btn-sm" data-del-driver="${d.id}">Eliminar</button>
        </div>
      `;
      driversGrid.appendChild(card);
    });

    driversGrid.querySelectorAll('[data-edit-driver]').forEach((b) => {
      b.addEventListener('click', () => openEditDriver(parseInt(b.dataset.editDriver)));
    });
    driversGrid.querySelectorAll('[data-del-driver]').forEach((b) => {
      b.addEventListener('click', () => deleteDriver(parseInt(b.dataset.delDriver)));
    });
    driversGrid.querySelectorAll('[data-vibrate-driver]').forEach((b) => {
      b.addEventListener('click', () => vibrateDriver(parseInt(b.dataset.vibrateDriver)));
    });
    driversGrid.querySelectorAll('[data-history-driver]').forEach((b) => {
      b.addEventListener('click', () => showDriverHistory(parseInt(b.dataset.historyDriver)));
    });
  }

