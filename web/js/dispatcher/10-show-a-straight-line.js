  let fareReqSeq = 0;
  async function updateFareHint() {
    const plat = parseFloat(document.getElementById('pickup_lat').value);
    const plng = parseFloat(document.getElementById('pickup_lng').value);
    const dlat = parseFloat(document.getElementById('dropoff_lat').value);
    const dlng = parseFloat(document.getElementById('dropoff_lng').value);
    const hint = document.getElementById('fare-hint');
    if (pickerLine) { pickerMap.removeLayer(pickerLine); pickerLine = null; }
    if (isNaN(plat) || isNaN(dlat)) { hint.textContent = ''; return; }

    const base = Number(appSettings.fare_base) || 3000;
    const perKm = Number(appSettings.fare_per_km) || 1500;
    const seq = ++fareReqSeq;

    // Show a straight-line estimate immediately
    let km = haversineKm(plat, plng, dlat, dlng);
    hint.innerHTML = `📏 Distancia: <strong>${km.toFixed(1)} km</strong> · 🛣️ calculando ruta...`;
    pickerLine = L.polyline([[plat, plng], [dlat, dlng]], { color: '#f59e0b', weight: 2, dashArray: '6,8' }).addTo(pickerMap);

    // Then fetch the real road route (fastest)
    const route = await osrmRoute(plat, plng, dlat, dlng);
    if (seq !== fareReqSeq) return; // a newer request superseded this one
    let minutesTxt = '';
    if (route) {
      km = route.distanceKm;
      minutesTxt = ` · ⏱️ <strong>${Math.round(route.minutes)} min</strong>`;
      if (pickerLine) pickerMap.removeLayer(pickerLine);
      pickerLine = L.polyline(route.latlngs, { color: '#3b82f6', weight: 5, opacity: 0.8 }).addTo(pickerMap);
      try { pickerMap.fitBounds(pickerLine.getBounds(), { padding: [30, 30] }); } catch (e) {}
    }

    const fare = getDeliveryFare();
    hint.innerHTML = `📏 Distancia: <strong>${km.toFixed(1)} km</strong>${minutesTxt} · 💰 Tarifa: <strong>$${fare.toLocaleString()}</strong>${new Date().getHours() >= 21 ? ' <span style="color:#f59e0b;">(nocturna)</span>' : ''}`;
    const amountInput = formNewOrder.querySelector('[name="amount"]');
    if (amountInput && (!amountInput.value || amountInput.value === '0')) amountInput.value = fare;
    if (!isWithinCoverage(dlat, dlng)) {
      hint.innerHTML += '<div style="color:var(--danger);margin-top:4px;">⚠️ La entrega esta fuera de las zonas de cobertura.</div>';
    }
  }

  function placePickerMarker(kind, lat, lng) {
    const icon = kind === 'pickup' ? ICON_PICKUP() : ICON_DROPOFF();
    const existing = kind === 'pickup' ? pickerPickup : pickerDropoff;
    if (existing) { existing.setLatLng([lat, lng]); }
    else {
      const m = L.marker([lat, lng], { icon, draggable: true }).addTo(pickerMap);
      m.on('dragend', () => { const p = m.getLatLng(); setPickerField(kind, p.lat, p.lng); updateFareHint(); });
      if (kind === 'pickup') pickerPickup = m; else pickerDropoff = m;
    }
    setPickerField(kind, lat, lng);
    updateFareHint();
  }

  function resetPicker() {
    if (pickerPickup) { pickerMap.removeLayer(pickerPickup); pickerPickup = null; }
    if (pickerDropoff) { pickerMap.removeLayer(pickerDropoff); pickerDropoff = null; }
    if (pickerLine) { pickerMap.removeLayer(pickerLine); pickerLine = null; }
    ['pickup_lat', 'pickup_lng', 'dropoff_lat', 'dropoff_lng'].forEach((id) => document.getElementById(id).value = '');
    document.getElementById('fare-hint').textContent = '';
    pickerStep = 'pickup';
  }

  async function geocode(address) {
    if (!address) return null;
    try {
      const res = await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(address));
      const data = await res.json();
      if (data && data[0]) return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
    } catch (e) { /* ignore */ }
    return null;
  }

  let editingOrderId = null;

  // ─── Order wizard: revelado progresivo de pasos ─────────────────────────────
  function revealOrderStep(step) {
    const el = document.querySelector('.order-step[data-step="' + step + '"]');
    if (el) el.classList.add('revealed');
  }
  function revealAllOrderSteps() {
    ['recogida', 'entrega', 'pago', 'mapa'].forEach(revealOrderStep);
    const toggle = document.getElementById('btn-toggle-map');
    if (toggle) toggle.classList.add('open');
  }
  function resetOrderWizard() {
    document.querySelectorAll('.order-step.revealed').forEach((el) => el.classList.remove('revealed'));
    const toggle = document.getElementById('btn-toggle-map');
    if (toggle) toggle.classList.remove('open');
  }
  (function bindOrderWizardReveal() {
    const nameInput = document.getElementById('customer_name');
    const pickupInput = document.getElementById('pickup_address');
    const pickupSelect = document.getElementById('order-place');
    const dropoffInput = document.getElementById('dropoff_address');
    const dropoffSelect = document.getElementById('order-dropoff-place');
    const mapToggle = document.getElementById('btn-toggle-map');

    if (nameInput) nameInput.addEventListener('input', () => {
      if (nameInput.value.trim()) revealOrderStep('recogida');
    });
    if (pickupInput) pickupInput.addEventListener('input', () => {
      if (pickupInput.value.trim()) revealOrderStep('entrega');
    });
    if (pickupSelect) pickupSelect.addEventListener('change', () => {
      if (pickupSelect.value) revealOrderStep('entrega');
    });
    if (dropoffInput) dropoffInput.addEventListener('input', () => {
      if (dropoffInput.value.trim()) revealOrderStep('pago');
    });
    if (dropoffSelect) dropoffSelect.addEventListener('change', () => {
      if (dropoffSelect.value) revealOrderStep('pago');
    });
    if (mapToggle) mapToggle.addEventListener('click', () => {
      const isOpen = mapToggle.classList.toggle('open');
      const mapStep = document.querySelector('.order-step[data-step="mapa"]');
      if (mapStep) {
        mapStep.classList.toggle('revealed', isOpen);
        if (isOpen) setTimeout(ensurePickerMap, 200);
      }
    });
  })();

  function ensurePickerMap() {
    if (!pickerMap) {
      pickerMap = L.map('picker-map').setView([1.33488, -74.84289], 12);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 19,
      }).addTo(pickerMap);
      pickerMap.on('click', (e) => {
        if (pickerStep === 'pickup') { placePickerMarker('pickup', e.latlng.lat, e.latlng.lng); pickerStep = 'dropoff'; }
        else { placePickerMarker('dropoff', e.latlng.lat, e.latlng.lng); pickerStep = 'pickup'; }
      });
    }
    pickerMap.invalidateSize();
  }

  function setOrderModalMode(editing) {
    const title = document.getElementById('order-modal-title');
    const btn = document.getElementById('btn-submit-order');
    if (title) {
      title.innerHTML = editing
        ? '<i data-lucide="pencil"></i> Editar Pedido'
        : '<i data-lucide="zap"></i> Nuevo Pedido';
    }
    if (btn) {
      btn.innerHTML = editing
        ? '<i data-lucide="check"></i> Guardar cambios'
        : '<i data-lucide="check"></i> Crear Pedido';
    }
    if (window.lucide) lucide.createIcons();
  }

  function openOrderModal() {
    const riderSelect = document.getElementById('initial-driver');
    riderSelect.length = 1;
    drivers.filter(d => d.status !== 'offline').forEach(d => riderSelect.add(new Option(d.name + (d.status === 'busy' ? ' · en entrega' : ''),d.id)));
    document.getElementById('initial-driver-label').hidden = false;
    document.getElementById('order-restaurant-label').hidden = false;
    editingOrderId = null;
    setOrderModalMode(false);
    formNewOrder.reset();
    modalNewOrder.classList.remove('hidden');
    resetPicker();
    resetOrderWizard();
    loadCustomers();
    setTimeout(ensurePickerMap, 200);
  }

  // Reutiliza el mismo formulario para EDITAR un pedido existente
  function openEditOrder(orderId) {
    const o = orders.find((x) => x.id === orderId);
    if (!o) return;
    document.getElementById('initial-driver-label').hidden = true;
    document.getElementById('order-restaurant-label').hidden = true;
    editingOrderId = orderId;
    setOrderModalMode(true);
    formNewOrder.reset();
    modalNewOrder.classList.remove('hidden');
    resetPicker();
    resetOrderWizard();
    revealAllOrderSteps();
    loadCustomers();

    const setVal = (name, val) => {
      const el = formNewOrder.querySelector('[name="' + name + '"]');
      if (el) el.value = (val == null ? '' : val);
    };
    setVal('customer_name', o.customer_name);
    setVal('customer_phone', o.customer_phone);
    setVal('pickup_address', o.pickup_address);
    setVal('dropoff_address', o.dropoff_address);
    setVal('items', o.items);
    setVal('notes', o.notes);
    setVal('amount', o.amount);
    setVal('payment_method', o.payment_method);
    document.getElementById('pickup_lat').value = o.pickup_lat != null ? o.pickup_lat : '';
    document.getElementById('pickup_lng').value = o.pickup_lng != null ? o.pickup_lng : '';
    document.getElementById('dropoff_lat').value = o.dropoff_lat != null ? o.dropoff_lat : '';
    document.getElementById('dropoff_lng').value = o.dropoff_lng != null ? o.dropoff_lng : '';

    setTimeout(() => {
      ensurePickerMap();
      if (o.pickup_lat && o.pickup_lng) placePickerMarker('pickup', o.pickup_lat, o.pickup_lng);
      if (o.dropoff_lat && o.dropoff_lng) placePickerMarker('dropoff', o.dropoff_lat, o.dropoff_lng);
    }, 250);
  }

  window.addEventListener('ghosty:draft',e=>{
    openOrderModal();
    const text=String(e.detail?.text || '').slice(0,500);
    document.getElementById('order-import').value=text;
    applyParsedOrder(text);
    for (const key of ['customer_name','customer_phone','pickup_address','dropoff_address','items','notes']){
      if(typeof e.detail?.fields?.[key]==='string') formNewOrder.elements[key].value=e.detail.fields[key];
    }
    revealAllOrderSteps();
  });
  btnNewOrder.addEventListener('click', openOrderModal);
  btnCancelOrderForm.addEventListener('click', () => {
    modalNewOrder.classList.add('hidden');
    editingOrderId = null;
    setOrderModalMode(false);
  });

