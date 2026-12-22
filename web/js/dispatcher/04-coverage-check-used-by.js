  const btnAddZone = document.getElementById('btn-add-zone');
  if (btnAddZone) {
    btnAddZone.addEventListener('click', async () => {
      const name = document.getElementById('zone-name').value.trim();
      const radius = parseFloat(document.getElementById('zone-radius').value);
      if (!name) { showToast('Escribe un nombre de zona', 'warning'); return; }
      if (!zoneNewCenter) { showToast('Haz clic en el mapa para fijar el centro', 'warning'); return; }
      if (!radius || radius <= 0) { showToast('Radio invalido', 'warning'); return; }
      try {
        const res = await apiFetch('/api/zones', {
          method: 'POST',
          body: JSON.stringify({ name, lat: zoneNewCenter.lat, lng: zoneNewCenter.lng, radius_km: radius }),
        });
        if (res.ok) {
          showToast('Zona agregada', 'success');
          document.getElementById('zone-name').value = '';
          if (zoneNewMarker) { zoneMap.removeLayer(zoneNewMarker); zoneNewMarker = null; }
          zoneNewCenter = null;
          loadZones();
        } else showToast('Error al agregar zona', 'error');
      } catch { showToast('Error de conexion', 'error'); }
    });
  }

  async function deleteZone(id) {
    try {
      const res = await apiFetch('/api/zones/' + id, { method: 'DELETE' });
      if (res.ok) { showToast('Zona eliminada', 'success'); loadZones(); }
    } catch {}
  }

  // Coverage check used by the order picker
  function isWithinCoverage(lat, lng) {
    if (zones.length === 0) return true; // no zones defined => no restriction
    return zones.some((z) => haversineKm(lat, lng, z.lat, z.lng) <= z.radius_km);
  }

  // ─── Branches (multi-sucursal) ──────────────────────────────────────────────
  let branches = [];
  async function loadBranches() {
    try {
      const res = await apiFetch('/api/branches');
      if (!res.ok) return;
      branches = await res.json();
      renderBranchList();
      populateBranchSelect();
    } catch {}
  }
  function renderBranchList() {
    const box = document.getElementById('branch-list');
    if (!box) return;
    if (branches.length === 0) { box.innerHTML = '<p style="color:var(--text-muted);font-size:0.83rem;">Sin sucursales.</p>'; return; }
    box.innerHTML = branches.map((b) =>
      '<div style="display:flex;justify-content:space-between;align-items:center;padding:0.4rem 0.6rem;border:1px solid var(--border);border-radius:8px;margin-bottom:0.3rem;">' +
      '<span>🏢 ' + escapeHtml(b.name) + (b.address ? ' — ' + escapeHtml(b.address) : '') + '</span>' +
      '<button class="btn btn-danger btn-sm" data-branch-del="' + b.id + '">Eliminar</button></div>'
    ).join('');
    box.querySelectorAll('[data-branch-del]').forEach((el) => {
      el.addEventListener('click', async () => {
        try { const r = await apiFetch('/api/branches/' + el.dataset.branchDel, { method: 'DELETE' }); if (r.ok) { showToast('Sucursal eliminada', 'success'); loadBranches(); } } catch {}
      });
    });
  }
  function populateBranchSelect() {
    const sel = document.getElementById('order-branch');
    if (!sel) return;
    sel.innerHTML = '<option value="">— Manual —</option>' +
      branches.map((b) => '<option value="' + b.id + '">' + escapeHtml(b.name) + '</option>').join('');
  }
  function branchName(id) {
    const b = branches.find((x) => x.id === id);
    return b ? b.name : 'Sucursal';
  }

  // ─── Restaurants (management) ───────────────────────────────────────────────
  let restaurants = [];
  async function loadRestaurants() {
    try {
      const res = await apiFetch('/api/restaurants');
      if (!res.ok) return;
      restaurants = await res.json();
      renderRestaurantList();
      for (const id of ['report-restaurant','order-restaurant']) {
        const select = document.getElementById(id), value = select.value;
        select.length = 1;
        restaurants.forEach(r => select.add(new Option(r.name, String(r.id))));
        select.value = value;
      }
      if (!document.getElementById('view-restaurantes').classList.contains('hidden')) showPartners();
    } catch {}
  }
  const partnerDetails = window.attachPartnerDetails(apiFetch);
  let selectedPartner = '', boardRequest = 0;
  const board = document.getElementById('partner-board');
  async function showPartners() {
    const request = ++boardRequest;
    const term = document.getElementById('partner-search').value.trim().toLocaleLowerCase();
    const visible = restaurants.filter(r => r.name.toLocaleLowerCase().includes(term));
    const partner = visible.find(r => String(r.id) === selectedPartner) || visible[0];
    const list = document.getElementById('partner-list');
    list.replaceChildren();
    selectedPartner = partner ? String(partner.id) : '';
    partnerDetails(selectedPartner);
    for (const r of visible) {
      const button = document.createElement('button');
      button.textContent = r.name;
      button.setAttribute('aria-pressed', String(r === partner));
      button.onclick = () => { selectedPartner = String(r.id); showPartners(); };
      list.append(button);
    }
    document.getElementById('partner-name').textContent = partner?.name || 'Sin establecimientos';
    document.getElementById('partner-address').textContent = partner?.address || '';
    const call = document.getElementById('partner-call');
    call.classList.toggle('hidden', !partner?.phone);
    call.href = 'tel:' + (partner?.phone || '').replace(/[^+\d]/g,'');
    board.textContent = partner ? 'Cargando pedidos…' : 'No hay restaurantes para esta búsqueda.';
    if (!partner) return;
    try {
      const response = await apiFetch('/api/restaurants/' + partner.id + '/board');
      if (!response.ok) throw new Error('board');
      const rows = await response.json();
      if (request !== boardRequest) return;
      board.replaceChildren();
      for (const [status,label] of Object.entries({pending:'Nuevos',assigned:'Asignados',picked_up:'Recogidos',on_the_way:'En camino'})) {
        const lane = document.createElement('section'), title = document.createElement('h3');
        const group = rows.filter(o => o.status === status);
        lane.dataset.status = status;
        title.textContent = label + ' · ' + group.length;
        lane.append(title);
        if (!group.length) lane.append('Sin pedidos');
        for (const order of group) {
          const card = document.createElement('article'), code = document.createElement('strong');
          code.textContent = order.code;
          card.append(code,document.createTextNode(order.items || 'Sin artículos detallados'));
          lane.append(card);
        }
        board.append(lane);
      }
    } catch { if (request === boardRequest) board.textContent = 'No se pudieron cargar los pedidos.'; }
  }
  document.getElementById('partner-search').addEventListener('input',showPartners);
  document.getElementById('restaurant-manage').onclick = () => {
    document.querySelector('[data-tab="config"]').click();
    document.getElementById('r-name').focus();
  };
  document.getElementById('order-restaurant').onchange = event => {
    const r = restaurants.find(r => String(r.id) === event.target.value);
    if (r) {
      const pickup = document.getElementById('pickup_address');
      pickup.value = r.address || r.name;
      pickup.dispatchEvent(new Event('input',{bubbles:true}));
      document.getElementById('pickup_lat').value = r.lat ?? '';
      document.getElementById('pickup_lng').value = r.lng ?? '';
    }
  };
  document.querySelectorAll('[data-quick-note]').forEach(button => button.onclick = () => {
    const field = formNewOrder.elements.notes;
    field.value = [field.value.trim(),button.dataset.quickNote].filter(Boolean).join(' · ');
  });
  function restaurantName(id) {
    const r = restaurants.find((x) => x.id === id);
    return r ? r.name : 'Restaurante';
  }
  function renderRestaurantList() {
    const box = document.getElementById('restaurant-list');
    if (!box) return;
    if (restaurants.length === 0) { box.innerHTML = '<p style="color:var(--text-muted);font-size:0.83rem;">Sin restaurantes registrados.</p>'; return; }
    box.innerHTML = restaurants.map((r) => {
      const phoneDigits = r.phone ? String(r.phone).replace(/[^\d]/g, '') : '';
      const waBtn = phoneDigits ? '<a class="btn btn-whatsapp btn-sm" href="https://wa.me/' + phoneDigits + '" target="_blank" rel="noopener">💬 WhatsApp</a>' : '';
      return '<div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;padding:0.4rem 0.6rem;border:1px solid var(--border);border-radius:8px;margin-bottom:0.3rem;">' +
      '<span style="flex:1;">🍴 ' + escapeHtml(r.name) + ' <span style="color:var(--text-muted);font-size:0.8rem;">(' + escapeHtml(r.email) + ')</span>' +
      (r.phone ? ' <span style="font-size:0.75rem;">📱 ' + escapeHtml(r.phone) + '</span>' : '') + '</span>' +
      waBtn +
      '<button class="btn btn-danger btn-sm" data-rest-del="' + r.id + '">Eliminar</button></div>';
    }).join('');
    box.querySelectorAll('[data-rest-del]').forEach((el) => {
      el.addEventListener('click', async () => {
        if (!confirm('¿Eliminar este restaurante?')) return;
        try { const res = await apiFetch('/api/restaurants/' + el.dataset.restDel, { method: 'DELETE' }); if (res.ok) { showToast('Restaurante eliminado', 'success'); loadRestaurants(); } } catch {}
      });
    });
  }
  const btnAddRestaurant = document.getElementById('btn-add-restaurant');
  if (btnAddRestaurant) {
    btnAddRestaurant.addEventListener('click', async () => {
      const body = {
        name: document.getElementById('r-name').value.trim(),
        email: document.getElementById('r-email').value.trim(),
        password: document.getElementById('r-password').value,
        phone: document.getElementById('r-phone').value.trim(),
        address: document.getElementById('r-address').value.trim(),
      };
      const lat = parseFloat(document.getElementById('r-lat').value);
      const lng = parseFloat(document.getElementById('r-lng').value);
      if (!isNaN(lat)) body.lat = lat;
      if (!isNaN(lng)) body.lng = lng;
      if (!body.name || !body.email || !body.password) { showToast('Nombre, email y contraseña son obligatorios', 'warning'); return; }
      try {
        const res = await apiFetch('/api/restaurants', { method: 'POST', body: JSON.stringify(body) });
        const data = await res.json();
        if (res.ok) {
          showToast('Restaurante creado', 'success');
          ['r-name', 'r-email', 'r-password', 'r-phone', 'r-address', 'r-lat', 'r-lng'].forEach((id) => { document.getElementById(id).value = ''; });
          loadRestaurants();
        } else showToast(data.error || 'Error al crear', 'error');
      } catch { showToast('Error de conexion', 'error'); }
    });
  }
  const btnRGeocode = document.getElementById('btn-r-geocode');
  if (btnRGeocode) {
    btnRGeocode.addEventListener('click', async () => {
      const addr = document.getElementById('r-address').value.trim();
      if (!addr) { showToast('Escribe una direccion primero', 'warning'); return; }
      showToast('Buscando direccion...', 'info');
      const r = await geocode(addr);
      if (r) {
        document.getElementById('r-lat').value = r.lat.toFixed(6);
        document.getElementById('r-lng').value = r.lng.toFixed(6);
        showToast('Coordenadas encontradas', 'success');
      } else showToast('No se encontro la direccion', 'warning');
    });
  }

