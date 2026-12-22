  // ─── Places / Points of interest ────────────────────────────────────────────
  const PLACE_EMOJI = {
    local: '🏪', restaurante: '🍽️', farmacia: '💊', cliente: '🏠', otro: '📍',
    tienda: '🛒', cafe: '☕', bar: '🍺', panaderia: '🥐', heladeria: '🍦',
    hospital: '🏥', iglesia: '⛪', parque: '🌳', gym: '🏋️', banco: '🏦',
    gasolinera: '⛽', colegio: '🎓', oficina: '🏢', taller: '🔧', veterinaria: '🐾',
    peluqueria: '💇', lavanderia: '👔', ferreteria: '🔨', supermercado: '🏬',
    hotel: '🏨', estacion: '🚉', aeropuerto: '✈️', plaza: '🏛️', bodega: '📦',
    casa: '🏡', edificio: '🏗️', punto_encuentro: '🎯', favorito: '⭐'
  };
  const PLACE_CATEGORY_META = {
    favorito: { label: 'Favoritos', order: 0 },
    local: { label: 'Mis locales', order: 1 },
    restaurante: { label: 'Restaurantes', order: 2 },
    cafe: { label: 'Cafés', order: 3 },
    bar: { label: 'Bares', order: 4 },
    panaderia: { label: 'Panaderías', order: 5 },
    heladeria: { label: 'Heladerías', order: 6 },
    tienda: { label: 'Tiendas', order: 7 },
    supermercado: { label: 'Supermercados', order: 8 },
    farmacia: { label: 'Farmacias', order: 9 },
    cliente: { label: 'Clientes', order: 10 },
    casa: { label: 'Casas', order: 11 },
    edificio: { label: 'Edificios', order: 12 },
    oficina: { label: 'Oficinas', order: 13 },
    bodega: { label: 'Bodegas', order: 14 },
    gasolinera: { label: 'Gasolineras', order: 15 },
    estacion: { label: 'Estaciones', order: 16 },
    aeropuerto: { label: 'Aeropuertos', order: 17 },
    taller: { label: 'Talleres', order: 18 },
    hospital: { label: 'Hospitales', order: 19 },
    veterinaria: { label: 'Veterinarias', order: 20 },
    colegio: { label: 'Colegios / universidades', order: 21 },
    banco: { label: 'Bancos', order: 22 },
    ferreteria: { label: 'Ferreterías', order: 23 },
    lavanderia: { label: 'Lavanderías', order: 24 },
    peluqueria: { label: 'Peluquerías', order: 25 },
    gym: { label: 'Gimnasios', order: 26 },
    hotel: { label: 'Hoteles', order: 27 },
    parque: { label: 'Parques', order: 28 },
    iglesia: { label: 'Iglesias', order: 29 },
    plaza: { label: 'Plazas / centros', order: 30 },
    punto_encuentro: { label: 'Puntos de encuentro', order: 31 },
    otro: { label: 'Otros', order: 99 }
  };
  const placeNameCollator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });
  let places = [];
  let editingPlaceId = null;
  let placeMap = null;
  let placeNewMarker = null;
  let placeNewCenter = null;
  let placeMarkersConfig = [];
  let placeMarkersMain = [];

  function placeIcon(category) {
    const emoji = PLACE_EMOJI[category] || '📍';
    return L.divIcon({
      className: '',
      html: '<div style="font-size:22px;line-height:1;filter:drop-shadow(0 1px 2px rgba(0,0,0,.5));">' + emoji + '</div>',
      iconSize: [24, 24],
      iconAnchor: [12, 22],
      popupAnchor: [0, -20],
    });
  }

  function initPlaceMap() {
    if (placeMap) { placeMap.invalidateSize(); return; }
    placeMap = L.map('place-map').setView([1.33488, -74.84289], 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 19 }).addTo(placeMap);
    placeMap.on('click', (e) => {
      setPlaceCoords(e.latlng.lat, e.latlng.lng, true);
    });
    setTimeout(() => placeMap.invalidateSize(), 200);
  }

  // Set the place coordinates (from map click, typing, or geocoding) and move the marker
  function setPlaceCoords(lat, lng, fromMap) {
    placeNewCenter = { lat: lat, lng: lng };
    const latI = document.getElementById('place-lat');
    const lngI = document.getElementById('place-lng');
    if (latI) latI.value = Number(lat).toFixed(6);
    if (lngI) lngI.value = Number(lng).toFixed(6);
    if (placeMap) {
      if (placeNewMarker) placeNewMarker.setLatLng([lat, lng]);
      else placeNewMarker = L.marker([lat, lng]).addTo(placeMap);
      if (!fromMap) placeMap.setView([lat, lng], 15);
    }
  }

  async function loadPlaces() {
    try {
      const res = await apiFetch('/api/places');
      if (!res.ok) return;
      places = await res.json();
      renderPlaceList();
      populatePlaceSelect();
      drawPlacesConfig();
      drawPlacesOnMainMap();
    } catch {}
  }

  function renderPlaceList() {
    const box = document.getElementById('place-list');
    if (!box) return;
    if (places.length === 0) { box.innerHTML = '<p style="color:var(--text-muted);font-size:0.83rem;">Sin lugares guardados.</p>'; return; }
    box.innerHTML = places.map((p) =>
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:0.5rem;padding:0.4rem 0.6rem;border:1px solid var(--border);border-radius:8px;margin-bottom:0.3rem;">' +
      '<span style="flex:1;">' + (PLACE_EMOJI[p.category] || '📍') + ' ' + escapeHtml(p.name) + (p.address ? ' — ' + escapeHtml(p.address) : '') + '</span>' +
      '<button class="btn btn-outline btn-sm" data-place-edit="' + p.id + '">Editar</button>' +
      '<button class="btn btn-danger btn-sm" data-place-del="' + p.id + '">Eliminar</button></div>'
    ).join('');
    box.querySelectorAll('[data-place-del]').forEach((el) => {
      el.addEventListener('click', async () => {
        try { const r = await apiFetch('/api/places/' + el.dataset.placeDel, { method: 'DELETE' }); if (r.ok) { showToast('Lugar eliminado', 'success'); if (editingPlaceId === parseInt(el.dataset.placeDel)) resetPlaceForm(); loadPlaces(); } } catch {}
      });
    });
    box.querySelectorAll('[data-place-edit]').forEach((el) => {
      el.addEventListener('click', () => editPlace(parseInt(el.dataset.placeEdit)));
    });
  }

  // Load a place into the form for editing
  function editPlace(id) {
    const p = places.find((x) => x.id === id);
    if (!p) return;
    editingPlaceId = id;
    document.getElementById('place-name').value = p.name || '';
    document.getElementById('place-category').value = p.category || 'otro';
    document.getElementById('place-address').value = p.address || '';
    setPlaceCoords(p.lat, p.lng, false);
    const btn = document.getElementById('btn-add-place');
    if (btn) btn.textContent = 'Guardar cambios';
    const cancel = document.getElementById('btn-cancel-place');
    if (cancel) cancel.classList.remove('hidden');
    showToast('Editando: ' + p.name, 'info');
  }

  function resetPlaceForm() {
    editingPlaceId = null;
    document.getElementById('place-name').value = '';
    document.getElementById('place-address').value = '';
    document.getElementById('place-lat').value = '';
    document.getElementById('place-lng').value = '';
    document.getElementById('place-category').value = 'local';
    if (placeNewMarker && placeMap) { placeMap.removeLayer(placeNewMarker); placeNewMarker = null; }
    placeNewCenter = null;
    const btn = document.getElementById('btn-add-place');
    if (btn) btn.textContent = 'Agregar lugar';
    const cancel = document.getElementById('btn-cancel-place');
    if (cancel) cancel.classList.add('hidden');
  }

  function placeCategoryInfo(rawCategory) {
    const key = typeof rawCategory === 'string' && rawCategory.trim() ? rawCategory.trim() : 'otro';
    const meta = PLACE_CATEGORY_META[key];
    if (meta) return { key, label: meta.label, order: meta.order, emoji: PLACE_EMOJI[key] || '📍' };
    const label = key.replace(/_/g, ' ').replace(/^./, (letter) => letter.toUpperCase());
    return { key, label, order: 98, emoji: PLACE_EMOJI[key] || '📍' };
  }

  function groupedPlaces() {
    const groups = new Map();
    places.forEach((place) => {
      const category = placeCategoryInfo(place.category);
      if (!groups.has(category.key)) groups.set(category.key, { ...category, places: [] });
      groups.get(category.key).places.push(place);
    });
    return Array.from(groups.values())
      .map((group) => ({
        ...group,
        places: group.places.slice().sort((a, b) => placeNameCollator.compare(a.name || '', b.name || '')),
      }))
      .sort((a, b) => a.order - b.order || placeNameCollator.compare(a.label, b.label));
  }

  function populateNativePlaceSelect(select, groups) {
    if (!select) return;
    const previousValue = select.value;
    const emptyOption = document.createElement('option');
    emptyOption.value = '';
    emptyOption.textContent = '— Ninguno —';
    select.replaceChildren(emptyOption);

    groups.forEach((group) => {
      const optgroup = document.createElement('optgroup');
      optgroup.label = group.emoji + ' ' + group.label + ' (' + group.places.length + ')';
      group.places.forEach((place) => {
        const option = document.createElement('option');
        option.value = String(place.id);
        option.textContent = group.emoji + ' ' + place.name;
        optgroup.appendChild(option);
      });
      select.appendChild(optgroup);
    });

    if (previousValue && places.some((place) => String(place.id) === previousValue)) {
      select.value = previousValue;
    }
  }

  function closePlacePicker(picker, restoreFocus = false) {
    if (!picker) return;
    const trigger = picker.querySelector('.place-picker-trigger');
    const menu = picker.querySelector('.place-picker-menu');
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    if (menu) menu.hidden = true;
    picker.classList.remove('open');
    if (restoreFocus && trigger) trigger.focus();
  }

  function closeOtherPlacePickers(currentPicker, restoreFocus = false) {
    document.querySelectorAll('.place-picker.open').forEach((picker) => {
      if (picker !== currentPicker) closePlacePicker(picker, restoreFocus);
    });
  }

  function syncPlacePicker(select, picker) {
    if (!select || !picker) return;
    const selected = places.find((place) => String(place.id) === select.value);
    const selectedText = picker.querySelector('.place-picker-selected');
    const trigger = picker.querySelector('.place-picker-trigger');
    const category = selected ? placeCategoryInfo(selected.category) : null;
    const displayText = selected ? category.emoji + ' ' + selected.name : '— Ninguno —';
    selectedText.textContent = displayText;
    if (trigger) {
      const purpose = select.id === 'order-place' ? 'Lugar de recogida' : 'Lugar de entrega';
      trigger.setAttribute('aria-label', purpose + ': ' + (selected ? selected.name : 'ninguno'));
    }
    picker.querySelectorAll('[data-place-picker-id]').forEach((button) => {
      const active = button.dataset.placePickerId === select.value;
      button.classList.toggle('selected', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

