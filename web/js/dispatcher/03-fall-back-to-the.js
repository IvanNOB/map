  async function loadAssistantContext(signal) {
    let sourceOrders = orders;
    let sourceDrivers = drivers;
    try {
      const [ordersResponse, driversResponse] = await Promise.all([
        apiFetch('/api/orders', { signal }),
        apiFetch('/api/drivers', { signal }),
      ]);
      if (ordersResponse.ok) sourceOrders = await ordersResponse.json();
      if (driversResponse.ok) sourceDrivers = await driversResponse.json();
    } catch (error) {
      if (error && error.name === 'AbortError') throw error;
      /* Fall back to the current real-time dashboard state. */
    }
    return buildAssistantContext(sourceOrders, sourceDrivers);
  }

  function setAiAnswer(message, state) {
    if (!aiAnswer) return;
    aiAnswer.classList.toggle('is-loading', state === 'loading');
    aiAnswer.classList.toggle('is-error', state === 'error');
    aiAnswer.textContent = message;
  }

  function setAiBusy(busy) {
    if (btnAskAi) btnAskAi.disabled = busy;
    if (aiQuestion) aiQuestion.disabled = busy;
    document.querySelectorAll('[data-ai-question]').forEach((button) => { button.disabled = busy; });
  }

  async function consultAssistant(question) {
    const cleanQuestion = String(question || '').trim();
    if (cleanQuestion.length < 3) {
      showToast('Escribe una pregunta para el asistente', 'warning');
      return;
    }

    if (aiRequestController) aiRequestController.abort();
    const controller = new AbortController();
    const sequence = ++aiRequestSequence;
    aiRequestController = controller;
    const timeout = setTimeout(() => controller.abort(), 35000);
    setAiBusy(true);
    setAiAnswer('Analizando la operación actual', 'loading');

    try {
      const context = await loadAssistantContext(controller.signal);
      if (sequence !== aiRequestSequence) return;
      if (!context.orders.length && !context.drivers.length) {
        throw new Error('No hay datos operativos para analizar');
      }

      const res = await apiFetch('/api/assistant/consult', {
        method: 'POST',
        body: JSON.stringify({ question: cleanQuestion, context }),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (sequence !== aiRequestSequence) return;
      if (!res.ok) throw new Error(data.error || 'El asistente no pudo responder');
      setAiAnswer(data.answer, 'success');
      aiQuestion.value = '';
    } catch (error) {
      if (sequence !== aiRequestSequence) return;
      const message = error && error.name === 'AbortError'
        ? 'La consulta fue cancelada o tardó demasiado.'
        : (error.message || 'Error de conexión con el asistente');
      setAiAnswer(message, 'error');
    } finally {
      clearTimeout(timeout);
      if (sequence === aiRequestSequence) {
        aiRequestController = null;
        setAiBusy(false);
        if (!aiAssistant.classList.contains('hidden')) aiQuestion.focus();
      }
    }
  }

  if (btnAiAssistant) btnAiAssistant.addEventListener('click', openAiAssistant);
  if (btnCloseAi) btnCloseAi.addEventListener('click', closeAiAssistant);
  if (aiBackdrop) aiBackdrop.addEventListener('click', closeAiAssistant);
  if (aiForm) aiForm.addEventListener('submit', (event) => {
    event.preventDefault();
    consultAssistant(aiQuestion.value);
  });
  document.querySelectorAll('[data-ai-question]').forEach((button) => {
    button.addEventListener('click', () => {
      aiQuestion.value = button.dataset.aiQuestion || '';
      consultAssistant(aiQuestion.value);
    });
  });
  document.addEventListener('keydown', (event) => {
    if (!aiAssistant || aiAssistant.classList.contains('hidden')) return;
    if (event.key === 'Escape') {
      closeAiAssistant();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = Array.from(aiAssistant.querySelectorAll('button:not([disabled]), textarea:not([disabled])'));
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  // ─── Tab Navigation ─────────────────────────────────────────────────────────

  const fleetHistory = window.attachFleetHistory(apiFetch);
  document.getElementById('ops-health').ontoggle=async function () {
    if (!this.open) return;
    const info=this.querySelector('p'); info.textContent='Consultando…';
    try {
      const t=performance.now(), res=await apiFetch('/api/health');
      if(!res.ok)throw Error();
      const health=await res.json();
      info.textContent='Servidor '+(health.status==='healthy'?'en línea':'degradado')+' · '+health.database.type+
        ' · Base de datos '+(health.database.status==='connected'?'conectada':'sin conexión')+' ('+health.database.latency_ms+' ms) · Respuesta '+Math.round(performance.now()-t)+' ms · Última copia '+
        (health.backup?.last_backup_at ? new Date(health.backup.last_backup_at).toLocaleString('es-CO') : 'sin registro');
    } catch {info.textContent='Sin respuesta del servidor.';}
  };
  const tabBtns = document.querySelectorAll('.tab-btn');
  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      tabBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const tab = btn.dataset.tab;
      viewPedidos.classList.toggle('hidden', tab !== 'pedidos');
      viewRepartidores.classList.toggle('hidden', tab !== 'repartidores');
      viewReportes.classList.toggle('hidden', tab !== 'reportes');
      const viewConfig = document.getElementById('view-config');
      if (viewConfig) viewConfig.classList.toggle('hidden', tab !== 'config');
      const viewActividad = document.getElementById('view-actividad');
      if (viewActividad) viewActividad.classList.toggle('hidden', tab !== 'actividad');
      const viewContactos = document.getElementById('view-contactos');
      if (viewContactos) viewContactos.classList.toggle('hidden', tab !== 'contactos');
      document.getElementById('view-restaurantes').classList.toggle('hidden', tab !== 'restaurantes');
      if (tab !== 'repartidores') fleetHistory.stop();
      if (tab === 'restaurantes') loadRestaurants();
      if (tab === 'reportes') btnLoadSummary.click();
      if (tab === 'pedidos') {
        initMap();
        loadDrivers().then(() => { refreshDriverMarkers(); renderChatContacts(); });
      }
      if (tab === 'repartidores') {
        loadDrivers();
      }
      if (tab === 'config') {
        loadConfig();
        initZoneMap();
        loadZones();
        loadBranches();
        initPlaceMap();
        loadPlaces();
        loadRestaurants();
      }
      if (tab === 'actividad') {
        loadActivity();
      }
    });
  });

  const mobileMore=document.getElementById('mobile-more');
  const moreButton=document.querySelector('[data-mobile-target="mas"]');
  function setMobileMenu(open){mobileMore.hidden=!open;moreButton.setAttribute('aria-expanded',String(open));}
  function markMobileNav(key){
    for(const b of document.querySelectorAll('[data-mobile-target]')){
      if (b.dataset.mobileTarget===key) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');
    }
  }
  for(const b of document.querySelectorAll('[data-mobile-target]')){
    b.onclick=()=>{
      const key=b.dataset.mobileTarget;
      if(key==='mas'){setMobileMenu(mobileMore.hidden);return;}
      setMobileMenu(false);
      document.querySelector('[data-tab="'+(key==='repartidores'?key:'pedidos')+'"]').click();
      markMobileNav(key);
      const target={inicio:'.ops-title',ordenes:'.dispatch-side',chat:'.dispatch-chat',repartidores:'#view-repartidores'}[key];
      document.querySelector(target)?.scrollIntoView({block:'start'});
    };
  }
  for(const b of mobileMore.querySelectorAll('button')) b.onclick=()=>{
    document.querySelector('[data-tab="'+b.dataset.mobilePage+'"]').click();
    markMobileNav('mas');setMobileMenu(false);
  };
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!mobileMore.hidden){setMobileMenu(false);moreButton.focus();}});
  // ─── Coverage zones ─────────────────────────────────────────────────────────
  let zones = [];
  let zoneMap = null;
  let zoneNewMarker = null;
  let zoneNewCenter = null;
  let zoneCircles = [];

  function initZoneMap() {
    if (zoneMap) { zoneMap.invalidateSize(); return; }
    zoneMap = L.map('zone-map').setView([1.33488, -74.84289], 11);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 19 }).addTo(zoneMap);
    zoneMap.on('click', (e) => {
      zoneNewCenter = e.latlng;
      if (zoneNewMarker) zoneNewMarker.setLatLng(e.latlng);
      else zoneNewMarker = L.marker(e.latlng).addTo(zoneMap);
    });
    setTimeout(() => zoneMap.invalidateSize(), 200);
  }

  async function loadZones() {
    try {
      const res = await apiFetch('/api/zones');
      if (!res.ok) return;
      zones = await res.json();
      renderZoneList();
      drawZoneCircles();
      drawZonesOnMainMap();
    } catch {}
  }

  function renderZoneList() {
    const box = document.getElementById('zone-list');
    if (!box) return;
    if (zones.length === 0) { box.innerHTML = '<p style="color:var(--text-muted);font-size:0.83rem;">Sin zonas. La cobertura no se valida.</p>'; return; }
    box.innerHTML = zones.map((z) =>
      '<div style="display:flex;justify-content:space-between;align-items:center;padding:0.4rem 0.6rem;border:1px solid var(--border);border-radius:8px;margin-bottom:0.3rem;">' +
      '<span>📍 ' + escapeHtml(z.name) + ' (' + z.radius_km + ' km)</span>' +
      '<button class="btn btn-danger btn-sm" data-zone-del="' + z.id + '">Eliminar</button></div>'
    ).join('');
    box.querySelectorAll('[data-zone-del]').forEach((b) => {
      b.addEventListener('click', () => deleteZone(parseInt(b.dataset.zoneDel)));
    });
  }

  function drawZoneCircles() {
    if (!zoneMap) return;
    zoneCircles.forEach((c) => zoneMap.removeLayer(c));
    zoneCircles = [];
    zones.forEach((z) => {
      const c = L.circle([z.lat, z.lng], { radius: z.radius_km * 1000, color: '#22c55e', fillOpacity: 0.08 })
        .bindPopup(escapeHtml(z.name)).addTo(zoneMap);
      zoneCircles.push(c);
    });
  }

  let mainMapZoneCircles = [];
  function drawZonesOnMainMap() {
    if (!map) return;
    mainMapZoneCircles.forEach((c) => map.removeLayer(c));
    mainMapZoneCircles = [];
    zones.forEach((z) => {
      const c = L.circle([z.lat, z.lng], { radius: z.radius_km * 1000, color: '#22c55e', weight: 1, fillOpacity: 0.05, dashArray: '4,6' }).addTo(map);
      mainMapZoneCircles.push(c);
    });
  }

