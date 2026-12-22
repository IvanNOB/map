  // ─── Vibrar/alertar repartidor para que active ubicación ────────────────────
  async function vibrateDriver(driverId) {
    try {
      const res = await apiFetch('/api/push/notify', {
        method: 'POST',
        body: JSON.stringify({ driver_id: driverId, title: '📍 ACTIVA TU UBICACION', body: 'La central necesita tu ubicacion en tiempo real. Abre la app y activa el GPS.' }),
      });
      const data = await res.json();
      if (res.ok) {
        showToast('Alerta enviada al repartidor', 'success');
      } else {
        showToast(data.error || 'No se pudo enviar la alerta', 'error');
      }
    } catch { showToast('Error de conexion', 'error'); }
  }

  // ─── Historial de entregas del repartidor ───────────────────────────────────
  async function showDriverHistory(driverId) {
    const d = drivers.find((x) => x.id === driverId);
    if (!d) return;

    // Fetch orders for this driver
    try {
      const res = await apiFetch('/api/orders?driver_id=' + driverId + '&limit=200');
      if (!res.ok) { showToast('Error al cargar historial', 'error'); return; }
      const data = await res.json();
      const driverOrders = data.orders || data || [];

      // Build modal
      let overlay = document.getElementById('modal-driver-history');
      if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'modal-driver-history';
        overlay.className = 'modal-overlay';
        document.body.appendChild(overlay);
      }

      const delivered = driverOrders.filter(o => o.status === 'delivered');
      const cancelled = driverOrders.filter(o => o.status === 'cancelled');
      const active = driverOrders.filter(o => ['assigned','picked_up','on_the_way'].includes(o.status));

      const totalEarnings = delivered.reduce((s, o) => s + (o.amount || 0), 0);

      let historyHtml = delivered.slice(0, 50).map(o => 
        `<div style="display:flex;justify-content:space-between;align-items:center;padding:0.5rem 0;border-bottom:1px solid var(--border);">
          <div>
            <span style="font-weight:700;color:var(--primary);">${escapeHtml(o.code)}</span>
            <span style="font-size:0.75rem;color:var(--text-muted);margin-left:0.5rem;">${escapeHtml(o.delivered_at ? o.delivered_at.slice(0, 16) : o.created_at.slice(0, 16))}</span>
          </div>
          <div>
            <span style="font-weight:600;">$${(o.amount || 0).toLocaleString()}</span>
          </div>
        </div>`
      ).join('');

      if (delivered.length === 0) {
        historyHtml = '<p style="color:var(--text-muted);text-align:center;padding:2rem;">Sin entregas realizadas</p>';
      }

      overlay.innerHTML = `
        <div class="modal-content" style="max-width:500px;max-height:80vh;overflow-y:auto;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:1rem;">
            <h2 style="margin:0;">📊 ${escapeHtml(d.name)}</h2>
            <button class="btn btn-outline btn-sm" id="close-driver-history">✕</button>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:0.5rem;margin-bottom:1rem;">
            <div style="background:var(--bg-alt);border-radius:10px;padding:0.7rem;text-align:center;">
              <div style="font-size:1.4rem;font-weight:900;color:var(--success);">${delivered.length}</div>
              <div style="font-size:0.7rem;color:var(--text-muted);">Entregados</div>
            </div>
            <div style="background:var(--bg-alt);border-radius:10px;padding:0.7rem;text-align:center;">
              <div style="font-size:1.4rem;font-weight:900;color:var(--primary);">$${totalEarnings.toLocaleString()}</div>
              <div style="font-size:0.7rem;color:var(--text-muted);">Ingresos total</div>
            </div>
            <div style="background:var(--bg-alt);border-radius:10px;padding:0.7rem;text-align:center;">
              <div style="font-size:1.4rem;font-weight:900;color:var(--warning);">${active.length}</div>
              <div style="font-size:0.7rem;color:var(--text-muted);">Activos</div>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.5rem;margin-bottom:1rem;">
            <div style="background:var(--bg-alt);border-radius:10px;padding:0.7rem;text-align:center;">
              <div style="font-size:1.1rem;font-weight:800;">${d.deliveries_today || 0}</div>
              <div style="font-size:0.7rem;color:var(--text-muted);">Hoy</div>
            </div>
            <div style="background:var(--bg-alt);border-radius:10px;padding:0.7rem;text-align:center;">
              <div style="font-size:1.1rem;font-weight:800;">${d.deliveries_week || 0}</div>
              <div style="font-size:0.7rem;color:var(--text-muted);">Esta semana</div>
            </div>
          </div>
          <h4 style="margin:0.8rem 0 0.5rem;font-size:0.85rem;color:var(--text-muted);">Ultimas entregas</h4>
          <div style="font-size:0.85rem;">
            ${historyHtml}
          </div>
          ${delivered.length > 50 ? '<p style="text-align:center;color:var(--text-muted);font-size:0.75rem;">...y ' + (delivered.length - 50) + ' mas</p>' : ''}
        </div>
      `;
      overlay.classList.remove('hidden');
      overlay.style.display = 'flex';

      document.getElementById('close-driver-history').addEventListener('click', () => {
        overlay.style.display = 'none';
      });
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.style.display = 'none';
      });
    } catch (e) {
      showToast('Error al cargar historial', 'error');
    }
  }

  // ─── Edit / Delete driver ───────────────────────────────────────────────────
  function openEditDriver(id) {
    const d = drivers.find((x) => x.id === id);
    if (!d) return;
    document.getElementById('edit-driver-id').value = id;
    document.getElementById('edit-driver-name').value = d.name || '';
    document.getElementById('edit-driver-phone').value = d.phone || '';
    document.getElementById('edit-driver-vehicle').value = d.vehicle || '';
    document.getElementById('edit-driver-plate').value = d.plate || '';
    document.getElementById('edit-driver-password').value = '';
    document.getElementById('modal-edit-driver').classList.remove('hidden');
  }

  async function deleteDriver(id) {
    const d = drivers.find((x) => x.id === id);
    if (!confirm('¿Eliminar al repartidor ' + (d ? d.name : '') + '? Esta accion no se puede deshacer.')) return;
    try {
      const res = await apiFetch('/api/drivers/' + id, { method: 'DELETE' });
      if (res.ok) { showToast('Repartidor eliminado', 'success'); loadDrivers(); }
      else { const e = await res.json(); showToast(e.error || 'Error al eliminar', 'error'); }
    } catch { showToast('Error de conexion', 'error'); }
  }

  (function bindEditDriver() {
    const modal = document.getElementById('modal-edit-driver');
    if (!modal) return;
    document.getElementById('btn-cancel-edit-driver').addEventListener('click', () => modal.classList.add('hidden'));
    document.getElementById('btn-save-edit-driver').addEventListener('click', async () => {
      const id = document.getElementById('edit-driver-id').value;
      const body = {
        name: document.getElementById('edit-driver-name').value,
        phone: document.getElementById('edit-driver-phone').value,
        vehicle: document.getElementById('edit-driver-vehicle').value,
        plate: document.getElementById('edit-driver-plate').value,
      };
      const pwd = document.getElementById('edit-driver-password').value;
      if (pwd) body.password = pwd;
      try {
        const res = await apiFetch('/api/drivers/' + id, { method: 'PUT', body: JSON.stringify(body) });
        if (res.ok) { showToast('Repartidor actualizado', 'success'); modal.classList.add('hidden'); loadDrivers(); }
        else showToast('Error al actualizar', 'error');
      } catch { showToast('Error de conexion', 'error'); }
    });
  })();

  // ─── Create Driver ─────────────────────────────────────────────────────────

  btnNewDriver.addEventListener('click', () => modalNewDriver.classList.remove('hidden'));
  btnCancelDriverForm.addEventListener('click', () => modalNewDriver.classList.add('hidden'));

  formNewDriver.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(formNewDriver);
    const body = {
      name: fd.get('name'),
      email: fd.get('email'),
      password: fd.get('password'),
      phone: fd.get('phone'),
      vehicle: fd.get('vehicle'),
      plate: fd.get('plate'),
    };
    try {
      const res = await apiFetch('/api/drivers', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (res.ok) {
        showToast('Repartidor creado exitosamente', 'success');
        modalNewDriver.classList.add('hidden');
        formNewDriver.reset();
        loadDrivers();
      } else {
        const err = await res.json();
        showToast(err.error || 'Error al crear repartidor', 'error');
      }
    } catch {
      showToast('Error de conexion', 'error');
    }
  });

  // ─── Map ────────────────────────────────────────────────────────────────────

  function initMap() {
    if (map) {
      map.invalidateSize();
      renderOrderPins();
      refreshDriverMarkers();
      return;
    }
    map = L.map('map').setView([1.33488, -74.84289], 12);

    const streetLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 19,
    });
    const satellite = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { attribution: 'Tiles &copy; Esri', maxZoom: 19 }
    );
    const igacOrtho = L.tileLayer.wms(
      'https://mapas2.igac.gov.co/image/services/orto/orto0colombia8b2024/ImageServer/WMSServer',
      {
        layers: 'orto0colombia8b2024',
        format: 'image/png',
        transparent: false,
        version: '1.3.0',
        maxZoom: 19,
        attribution: '&copy; IGAC - Ortoimagen Colombia 2024',
      }
    );
    streetLayer.addTo(map);
    L.control.layers({ 'Calles': streetLayer, 'Satelital': satellite, 'IGAC 2024': igacOrtho }, null, { position: 'topright' }).addTo(map);

    // Legend
    const legend = L.control({ position: 'bottomleft' });
    legend.onAdd = function () {
      const div = L.DomUtil.create('div', 'map-legend');
      div.innerHTML =
        '<div class="lg-row"><span class="lg-dot lg-pickup"></span> Recogida</div>' +
        '<div class="lg-row"><span class="lg-dot lg-dropoff"></span> Entrega</div>' +
        '<div class="lg-row"><span class="lg-dot lg-driver"></span> Repartidor</div>';
      return div;
    };
    legend.addTo(map);

    orderLayerGroup = L.layerGroup().addTo(map);

    // Add existing driver markers
    drivers.forEach((d) => {
      if (d.lat != null && d.lng != null) {
        addDriverMarker(d);
      }
    });

    renderOrderPins();
    if (typeof drawZonesOnMainMap === 'function') drawZonesOnMainMap();
    if (typeof drawPlacesOnMainMap === 'function') drawPlacesOnMainMap();

    // Boton para proyectar mapa en ventana separada
    var PopoutControl = L.Control.extend({
      options: { position: 'topright' },
      onAdd: function () {
        var btn = L.DomUtil.create('div', 'leaflet-bar leaflet-control');
        btn.innerHTML = '<a href="#" title="Proyectar mapa en otra pantalla" style="display:flex;align-items:center;justify-content:center;width:34px;height:34px;font-size:1.2rem;text-decoration:none;color:#333;background:#fff;">⤢</a>';
        L.DomEvent.disableClickPropagation(btn);
        btn.querySelector('a').addEventListener('click', function (e) {
          e.preventDefault();
          var w = window.open('/map-fullscreen.html', 'ghost-map-proyeccion', 'width=1280,height=800,menubar=no,toolbar=no,location=no,status=no');
          if (!w) showToast('Permite ventanas emergentes para proyectar', 'warning');
        });
        return btn;
      }
    });
    map.addControl(new PopoutControl());

    // Ensure the map sizes correctly inside the flex console layout
    setTimeout(() => { if (map) map.invalidateSize(); }, 200);
  }

