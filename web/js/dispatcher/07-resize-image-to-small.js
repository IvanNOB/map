  // Resize image to small square for map markers
  function resizeImageToBase64(file, maxSize) {
    return new Promise(function(resolve) {
      const reader = new FileReader();
      reader.onload = function(e) {
        const img = new Image();
        img.onload = function() {
          const canvas = document.createElement('canvas');
          canvas.width = maxSize;
          canvas.height = maxSize;
          const ctx = canvas.getContext('2d');
          // Crop to square from center
          const size = Math.min(img.width, img.height);
          const sx = (img.width - size) / 2;
          const sy = (img.height - size) / 2;
          ctx.beginPath();
          ctx.arc(maxSize/2, maxSize/2, maxSize/2, 0, Math.PI*2);
          ctx.closePath();
          ctx.clip();
          ctx.drawImage(img, sx, sy, size, size, 0, 0, maxSize, maxSize);
          resolve(canvas.toDataURL('image/jpeg', 0.7));
        };
        img.src = e.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  const btnCancelPlace = document.getElementById('btn-cancel-place');
  if (btnCancelPlace) btnCancelPlace.addEventListener('click', resetPlaceForm);

  // Typing coordinates manually moves the marker
  ['place-lat', 'place-lng'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', () => {
      const lat = parseFloat(document.getElementById('place-lat').value);
      const lng = parseFloat(document.getElementById('place-lng').value);
      if (!isNaN(lat) && !isNaN(lng)) setPlaceCoords(lat, lng, false);
    });
  });

  // Find coordinates from the address (geocoding)
  const btnPlaceGeocode = document.getElementById('btn-place-geocode');
  if (btnPlaceGeocode) {
    btnPlaceGeocode.addEventListener('click', async () => {
      const addr = document.getElementById('place-address').value.trim();
      if (!addr) { showToast('Escribe una direccion primero', 'warning'); return; }
      showToast('Buscando direccion...', 'info');
      const r = await geocode(addr);
      if (r) { setPlaceCoords(r.lat, r.lng, false); showToast('Ubicacion encontrada', 'success'); }
      else showToast('No se encontro la direccion', 'warning');
    });
  }

  // When a saved place is chosen in the new-order form, fill pickup fields
  const orderPlaceSel = document.getElementById('order-place');
  if (orderPlaceSel) {
    orderPlaceSel.addEventListener('change', () => {
      const p = places.find((x) => String(x.id) === orderPlaceSel.value);
      if (!p) return;
      const pickAddr = document.getElementById('pickup_address');
      if (pickAddr) pickAddr.value = p.name || p.address;
      document.getElementById('pickup_lat').value = p.lat;
      document.getElementById('pickup_lng').value = p.lng;
      if (typeof placePickerMarker === 'function' && pickerMap) {
        placePickerMarker('pickup', p.lat, p.lng);
        pickerMap.setView([p.lat, p.lng], 14);
        pickerStep = 'dropoff';
      }
      showToast('Recogida fijada en ' + p.name, 'info');
    });
  }

  // When a saved place is chosen as DROPOFF destination, fill dropoff fields
  const orderDropoffPlaceSel = document.getElementById('order-dropoff-place');
  if (orderDropoffPlaceSel) {
    orderDropoffPlaceSel.addEventListener('change', () => {
      const p = places.find((x) => String(x.id) === orderDropoffPlaceSel.value);
      if (!p) return;
      const dropAddr = document.getElementById('dropoff_address');
      if (dropAddr) dropAddr.value = p.name || p.address || '';
      document.getElementById('dropoff_lat').value = p.lat;
      document.getElementById('dropoff_lng').value = p.lng;
      if (typeof placePickerMarker === 'function' && pickerMap) {
        placePickerMarker('dropoff', p.lat, p.lng);
        pickerMap.setView([p.lat, p.lng], 14);
      }
      showToast('Entrega fijada en ' + p.name, 'info');
    });
  }
  const btnAddBranch = document.getElementById('btn-add-branch');
  if (btnAddBranch) {
    btnAddBranch.addEventListener('click', async () => {
      const name = document.getElementById('branch-name').value.trim();
      const address = document.getElementById('branch-address').value.trim();
      if (!name) { showToast('Escribe un nombre', 'warning'); return; }
      try {
        const res = await apiFetch('/api/branches', { method: 'POST', body: JSON.stringify({ name, address }) });
        if (res.ok) { showToast('Sucursal agregada', 'success'); document.getElementById('branch-name').value = ''; document.getElementById('branch-address').value = ''; loadBranches(); }
        else showToast('Error al agregar', 'error');
      } catch { showToast('Error de conexion', 'error'); }
    });
  }

  // ─── Activity log ───────────────────────────────────────────────────────────
  async function loadActivity() {
    const box = document.getElementById('activity-list');
    if (!box) return;
    try {
      const res = await apiFetch('/api/activity?limit=150');
      if (!res.ok) return;
      const rows = await res.json();
      if (rows.length === 0) { box.innerHTML = '<p style="color:var(--text-muted);padding:1rem;">Sin actividad registrada.</p>'; return; }
      box.innerHTML = rows.map((r) =>
        '<div class="activity-item">' +
        '<span class="ai-action">' + escapeHtml(r.action) + '</span>' +
        '<span class="ai-detail">' + escapeHtml(r.detail || '') + '</span>' +
        '<span class="ai-meta">' + escapeHtml(r.user_name || '-') + ' · ' + formatTime(r.created_at) + '</span>' +
        '</div>'
      ).join('');
    } catch {}
  }
  const btnRefreshActivity = document.getElementById('btn-refresh-activity');
  if (btnRefreshActivity) btnRefreshActivity.addEventListener('click', loadActivity);

  // ─── Proof of delivery (view) ───────────────────────────────────────────────
  async function viewProof(orderId) {
    try {
      const res = await apiFetch('/api/orders/' + orderId + '/proof');
      if (!res.ok) { showToast('Este pedido no tiene foto de entrega', 'warning'); return; }
      const data = await res.json();
      document.getElementById('proof-image').src = data.image;
      document.getElementById('modal-proof').classList.remove('hidden');
    } catch { showToast('Error al cargar la foto', 'error'); }
  }
  const btnCloseProof = document.getElementById('btn-close-proof');
  if (btnCloseProof) btnCloseProof.addEventListener('click', () => document.getElementById('modal-proof').classList.add('hidden'));

  // ─── Settings / Config ──────────────────────────────────────────────────────
  let appSettings = { fare_base: 3000, fare_per_km: 1500, driver_commission_pct: 80, currency: '$', agency_name: 'Servicio Ghost' };

  async function loadSettings() {
    try {
      const res = await apiFetch('/api/settings');
      if (res.ok) appSettings = await res.json();
    } catch {}
  }

  async function loadConfig() {
    await loadSettings();
    ['agency_name', 'fare_base', 'fare_per_km', 'driver_commission_pct'].forEach((k) => {
      const el = document.getElementById('cfg-' + k);
      if (el) el.value = appSettings[k];
    });
  }

  const btnSaveConfig = document.getElementById('btn-save-config');
  if (btnSaveConfig) {
    btnSaveConfig.addEventListener('click', async () => {
      const body = {
        agency_name: document.getElementById('cfg-agency_name').value,
        fare_base: document.getElementById('cfg-fare_base').value,
        fare_per_km: document.getElementById('cfg-fare_per_km').value,
        driver_commission_pct: document.getElementById('cfg-driver_commission_pct').value,
      };
      try {
        const res = await apiFetch('/api/settings', { method: 'PUT', body: JSON.stringify(body) });
        if (res.ok) { appSettings = await res.json(); showToast('Configuracion guardada', 'success'); }
        else showToast('Error al guardar', 'error');
      } catch { showToast('Error de conexion', 'error'); }
    });
  }

  // ─── Change own password ────────────────────────────────────────────────────
  const btnChangePassword = document.getElementById('btn-change-password');
  if (btnChangePassword) {
    btnChangePassword.addEventListener('click', async () => {
      const current = document.getElementById('cfg-current-password').value;
      const next = document.getElementById('cfg-new-password').value;
      if (!current || !next) { showToast('Completa ambos campos', 'warning'); return; }
      if (next.length < 6) { showToast('La nueva contraseña debe tener al menos 6 caracteres', 'warning'); return; }
      try {
        const res = await apiFetch('/api/auth/change-password', {
          method: 'POST',
          body: JSON.stringify({ current_password: current, new_password: next }),
        });
        const data = await res.json();
        if (res.ok) {
          showToast('Contraseña cambiada correctamente', 'success');
          document.getElementById('cfg-current-password').value = '';
          document.getElementById('cfg-new-password').value = '';
        } else {
          showToast(data.error || 'Error al cambiar contraseña', 'error');
        }
      } catch { showToast('Error de conexion', 'error'); }
    });
  }

  // ─── Cierre de caja ─────────────────────────────────────────────────────────
  const btnLoadCash = document.getElementById('btn-load-cash');
  if (btnLoadCash) {
    const cashDate = document.getElementById('cash-date');
    if (cashDate) cashDate.value = new Date().toISOString().slice(0, 10);
    btnLoadCash.addEventListener('click', async () => {
      const date = cashDate.value || new Date().toISOString().slice(0, 10);
      try {
        const res = await apiFetch('/api/reports/cash?date=' + date);
        if (!res.ok) { showToast('Error al cargar caja', 'error'); return; }
        const data = await res.json();
        renderCash(data);
      } catch { showToast('Error de conexion', 'error'); }
    });
  }

  function money(n) { return (appSettings.currency || '$') + Number(n || 0).toLocaleString(); }

  function renderCash(data) {
    const box = document.getElementById('cash-table');
    if (!box) return;
    if (!data.drivers || data.drivers.length === 0) {
      box.innerHTML = '<p style="color:var(--text-muted);padding:1rem;">Sin entregas en esta fecha.</p>';
      return;
    }
    let html = '<table class="cash-table"><thead><tr>' +
      '<th>Repartidor</th><th>Entregas</th><th>Efectivo</th><th>Tarjeta</th><th>Total</th>' +
      '<th>Gana repartidor</th><th>Gana agencia</th></tr></thead><tbody>';
    data.drivers.forEach((d) => {
      html += '<tr><td>' + escapeHtml(d.driver_name) + '</td><td>' + d.deliveries + '</td>' +
        '<td>' + money(d.cash) + '</td><td>' + money(d.card) + '</td><td>' + money(d.total) + '</td>' +
        '<td>' + money(d.driver_earning) + '</td><td>' + money(d.agency_earning) + '</td></tr>';
    });
    const t = data.totals;
    html += '<tr class="total-row"><td>TOTAL (' + data.commission_pct + '% repartidor)</td><td>' + t.deliveries + '</td>' +
      '<td>' + money(t.cash) + '</td><td>' + money(t.card) + '</td><td>' + money(t.total) + '</td>' +
      '<td>' + money(t.driver_earning) + '</td><td>' + money(t.agency_earning) + '</td></tr>';
    html += '</tbody></table>';
    box.innerHTML = html;
  }

  // ─── Chat (admin <-> drivers) ───────────────────────────────────────────────
  let chatActiveDriver = null;
  const chatThreads = {}; // driverId -> [messages]
  const chatUnread = {};  // driverId -> count of unread messages

  function renderChatContacts() {
    const box = document.getElementById('chat-contacts');
    if (!box) return;
    if (drivers.length === 0) {
      box.innerHTML = '<div class="chat-empty">No hay repartidores</div>';
      return;
    }
    box.innerHTML = drivers.map((d) => {
      const online = d.status !== 'offline' ? 'online' : '';
      const active = chatActiveDriver === d.id ? 'active' : '';
      const unread = chatUnread[d.id] > 0
        ? '<span class="cc-unread">' + (chatUnread[d.id] > 9 ? '9+' : chatUnread[d.id]) + '</span>'
        : '';
      const hasUnread = chatUnread[d.id] > 0 ? ' has-unread' : '';
      return '<div class="chat-contact ' + active + hasUnread + '" data-driver="' + d.id + '">' +
        '<span class="cc-dot ' + online + '"></span>' + escapeHtml(d.name) + unread + '</div>';
    }).join('');
    box.querySelectorAll('[data-driver]').forEach((el) => {
      el.addEventListener('click', () => openChat(parseInt(el.dataset.driver)));
    });
  }

