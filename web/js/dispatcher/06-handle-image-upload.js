  function renderPlacePicker(select, groups) {
    if (!select) return;
    let picker = select.nextElementSibling;
    if (!picker || !picker.classList.contains('place-picker')) {
      picker = document.createElement('div');
      picker.className = 'place-picker';

      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.className = 'place-picker-trigger';
      trigger.setAttribute('aria-expanded', 'false');
      trigger.setAttribute('aria-label', select.id === 'order-place'
        ? 'Seleccionar lugar de recogida'
        : 'Seleccionar lugar de entrega');

      const selectedText = document.createElement('span');
      selectedText.className = 'place-picker-selected';
      const chevron = document.createElement('span');
      chevron.className = 'place-picker-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      chevron.textContent = '▾';
      trigger.append(selectedText, chevron);

      const menu = document.createElement('div');
      menu.className = 'place-picker-menu';
      menu.id = select.id + '-menu';
      menu.hidden = true;
      trigger.setAttribute('aria-controls', menu.id);
      picker.append(trigger, menu);
      select.insertAdjacentElement('afterend', picker);
      select.classList.add('place-select-enhanced');
      select.setAttribute('aria-hidden', 'true');
      select.tabIndex = -1;

      trigger.addEventListener('click', () => {
        const opening = menu.hidden;
        closeOtherPlacePickers(picker);
        menu.hidden = !opening;
        picker.classList.toggle('open', opening);
        trigger.setAttribute('aria-expanded', String(opening));
      });
      trigger.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowDown') return;
        event.preventDefault();
        closeOtherPlacePickers(picker);
        menu.hidden = false;
        picker.classList.add('open');
        trigger.setAttribute('aria-expanded', 'true');
        const firstControl = menu.querySelector('button, summary');
        if (firstControl) firstControl.focus();
      });
      picker.addEventListener('keydown', (event) => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || menu.hidden) return;
        const controls = Array.from(menu.querySelectorAll('button, summary'))
          .filter((control) => control.getClientRects().length > 0);
        if (!controls.length) return;
        const currentIndex = controls.indexOf(document.activeElement);
        let nextIndex;
        if (event.key === 'Home') nextIndex = 0;
        else if (event.key === 'End') nextIndex = controls.length - 1;
        else if (event.key === 'ArrowDown') nextIndex = Math.min(controls.length - 1, currentIndex + 1);
        else nextIndex = Math.max(0, currentIndex < 0 ? 0 : currentIndex - 1);
        event.preventDefault();
        controls[nextIndex].focus();
      });
      select.addEventListener('change', () => syncPlacePicker(select, picker));
    }

    const menu = picker.querySelector('.place-picker-menu');
    menu.replaceChildren();

    const clearButton = document.createElement('button');
    clearButton.type = 'button';
    clearButton.className = 'place-picker-clear';
    clearButton.dataset.placePickerId = '';
    clearButton.textContent = '— Ninguno / entrada manual —';
    clearButton.addEventListener('click', () => {
      select.value = '';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      closePlacePicker(picker, true);
    });
    menu.appendChild(clearButton);

    groups.forEach((group) => {
      const details = document.createElement('details');
      details.className = 'place-picker-category';
      details.open = group.places.some((place) => String(place.id) === select.value);

      const summary = document.createElement('summary');
      const categoryName = document.createElement('span');
      categoryName.textContent = group.emoji + ' ' + group.label;
      const count = document.createElement('span');
      count.className = 'place-picker-count';
      count.textContent = String(group.places.length);
      summary.append(categoryName, count);
      details.appendChild(summary);

      const options = document.createElement('div');
      options.className = 'place-picker-options';
      group.places.forEach((place) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'place-picker-option';
        button.dataset.placePickerId = String(place.id);
        button.setAttribute('aria-pressed', 'false');

        const name = document.createElement('span');
        name.textContent = place.name;
        const check = document.createElement('span');
        check.className = 'place-picker-check';
        check.setAttribute('aria-hidden', 'true');
        check.textContent = '✓';
        button.append(name, check);
        button.addEventListener('click', () => {
          select.value = String(place.id);
          select.dispatchEvent(new Event('change', { bubbles: true }));
          closePlacePicker(picker);
        });
        options.appendChild(button);
      });
      details.appendChild(options);
      details.addEventListener('toggle', () => {
        if (!details.open) return;
        menu.querySelectorAll('.place-picker-category[open]').forEach((openDetails) => {
          if (openDetails !== details) openDetails.open = false;
        });
      });
      menu.appendChild(details);
    });

    syncPlacePicker(select, picker);
  }

  function populatePlaceSelect() {
    const groups = groupedPlaces();
    const pickupSelect = document.getElementById('order-place');
    const dropoffSelect = document.getElementById('order-dropoff-place');
    [pickupSelect, dropoffSelect].forEach((select) => {
      populateNativePlaceSelect(select, groups);
      renderPlacePicker(select, groups);
    });
  }

  function syncOrderPlacePickers() {
    ['order-place', 'order-dropoff-place'].forEach((id) => {
      const select = document.getElementById(id);
      const picker = select && select.nextElementSibling;
      if (select && picker && picker.classList.contains('place-picker')) syncPlacePicker(select, picker);
    });
  }

  if (formNewOrder) {
    formNewOrder.addEventListener('reset', () => setTimeout(() => {
      syncOrderPlacePickers();
      closeOtherPlacePickers(null);
    }, 0));
  }

  document.addEventListener('click', (event) => {
    if (!event.target.closest('.place-picker')) closeOtherPlacePickers(null);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeOtherPlacePickers(null, true);
  });

  function drawPlacesConfig() {
    if (!placeMap) return;
    placeMarkersConfig.forEach((m) => placeMap.removeLayer(m));
    placeMarkersConfig = [];
    places.forEach((p) => {
      const m = L.marker([p.lat, p.lng], { icon: placeIcon(p.category) }).bindPopup(escapeHtml(p.name)).addTo(placeMap);
      placeMarkersConfig.push(m);
    });
  }

  function drawPlacesOnMainMap() {
    if (!map) return;
    placeMarkersMain.forEach((m) => map.removeLayer(m));
    placeMarkersMain = [];
    places.forEach((p) => {
      // Use custom image marker if place has an image, otherwise emoji
      let icon;
      if (p.image) {
        icon = L.divIcon({
          className: '',
          html: '<div style="width:36px;height:36px;border-radius:50%;border:2px solid #d4af37;overflow:hidden;box-shadow:0 2px 6px rgba(0,0,0,0.4);"><img src="' + p.image + '" style="width:100%;height:100%;object-fit:cover;"></div>',
          iconSize: [36, 36],
          iconAnchor: [18, 18],
          popupAnchor: [0, -18],
        });
      } else {
        icon = placeIcon(p.category);
      }
      const tooltipText = escapeHtml(p.name) + (p.phone ? ' · ' + escapeHtml(p.phone) : '');
      const popupContent = '<strong>' + escapeHtml(p.name) + '</strong>' +
        (p.phone ? '<br>📱 ' + escapeHtml(p.phone) : '') +
        (!p.image ? '<br>' + (PLACE_EMOJI[p.category] || '') + ' ' + escapeHtml(p.category) : '') +
        (p.address ? '<br>📍 ' + escapeHtml(p.address) : '');
      const m = L.marker([p.lat, p.lng], { icon: icon })
        .bindTooltip(tooltipText, { direction: 'top', offset: [0, -10], className: 'place-tooltip' })
        .bindPopup(popupContent)
        .addTo(map);
      placeMarkersMain.push(m);
    });
  }

  const btnAddPlace = document.getElementById('btn-add-place');
  if (btnAddPlace) {
    btnAddPlace.addEventListener('click', async () => {
      const name = document.getElementById('place-name').value.trim();
      const category = document.getElementById('place-category').value;
      const address = document.getElementById('place-address').value.trim();
      const phone = document.getElementById('place-phone') ? document.getElementById('place-phone').value.trim() : '';
      // Prefer typed coordinates; otherwise use the marker placed on the map
      const latVal = parseFloat(document.getElementById('place-lat').value);
      const lngVal = parseFloat(document.getElementById('place-lng').value);
      let lat = !isNaN(latVal) ? latVal : (placeNewCenter ? placeNewCenter.lat : NaN);
      let lng = !isNaN(lngVal) ? lngVal : (placeNewCenter ? placeNewCenter.lng : NaN);
      if (!name) { showToast('Escribe un nombre', 'warning'); return; }
      if (isNaN(lat) || isNaN(lng)) { showToast('Indica la ubicacion: clic en el mapa, coordenadas o buscar direccion', 'warning'); return; }

      // Handle image upload
      let imageData = null;
      const imageInput = document.getElementById('place-image');
      if (imageInput && imageInput.files && imageInput.files[0]) {
        imageData = await resizeImageToBase64(imageInput.files[0], 120);
      }

      try {
        const editing = editingPlaceId != null;
        const body = { name, category, address, phone, lat, lng };
        if (imageData) body.image = imageData;
        const res = await apiFetch('/api/places' + (editing ? '/' + editingPlaceId : ''), {
          method: editing ? 'PUT' : 'POST',
          body: JSON.stringify(body),
        });
        if (res.ok) {
          showToast(editing ? 'Lugar actualizado' : 'Lugar agregado', 'success');
          resetPlaceForm();
          loadPlaces();
        } else showToast('Error al guardar lugar', 'error');
      } catch { showToast('Error de conexion', 'error'); }
    });
  }

