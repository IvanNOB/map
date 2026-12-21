// Adapt the original map to the synthetic lab state. No production API calls.
(function () {
  let active = null;
  const center = [1.33452, -74.84141];
  const point = value => [value.lat, value.lng];
  const valid = value => value && Number.isFinite(value.lat) && Number.isFinite(value.lng);

  function label(text) {
    const node = document.createElement('span');
    node.textContent = text;
    return node;
  }

  function update({orders, fleet, selected, showDelivered}) {
    if (!active) return;
    const {map, markers} = active;
    markers.clearLayers();
    const bounds = [];
    const seen = new Set();

    function marker(position, name, color, radius, detail) {
      if (!valid(position)) return;
      const latlng = point(position);
      const pin = L.circleMarker(latlng, {
        color, fillColor: color, fillOpacity: .88, weight: 2, radius,
      }).addTo(markers);
      pin.bindTooltip(label(name), {direction:'top', offset:[0,-radius], permanent:true});
      pin.bindPopup(label(detail));
      bounds.push(latlng);
    }

    for (const o of orders) {
      if (o.status === 'delivered' && !showDelivered) continue;
      for (const stop of o.stops) {
        if (seen.has(stop.label)) continue;
        seen.add(stop.label);
        marker(stop, stop.label, '#2563eb', 8, 'Recogida de prueba · ' + stop.label);
      }
      if (valid(o.destination)) {
        marker(o.destination, o.code, '#dc2626', 8, 'Entrega ficticia · ' + o.address);
      }
      if (o.id === selected && valid(o.destination)) {
        const points = [...o.stops.filter(valid).map(point), point(o.destination)];
        if (points.length > 1) L.polyline(points, {
          color:'#b7790c', weight:3, dashArray:'8 7',
        }).bindTooltip('Tramos rectos de referencia').addTo(markers);
      }
    }
    for (const d of fleet) {
      marker(d, d.name, d.status === 'busy' ? '#d97706' : d.on && d.fresh ? '#16a34a' : '#64748b', 10,
        'Repartidor ficticio · ' + (d.status === 'busy' ? 'En reparto' : d.on && d.fresh ? 'Disponible' : 'Sin GPS fresco o fuera de turno'));
    }
    active.bounds = bounds;
  }

  function mount(host, state) {
    if (!host) return;
    const element = host.querySelector('.leaflet-canvas');
    const status = host.querySelector('.map-status');
    if (!window.L || !window.createGhostMap) {
      status.textContent = 'No se pudo cargar Leaflet. Comprueba la conexión a los recursos cartográficos y recarga.';
      return;
    }
    if (!active) {
      const {map, osm, igac} = window.createGhostMap(element, center, 15);
      active = {map, osm, igac, element, markers:L.layerGroup().addTo(map), bounds:[]};
      let tileLoaded = false;
      osm.on('tileload', ()=>{tileLoaded=true;status.textContent='OpenStreetMap · posiciones ficticias'});
      osm.on('tileerror', ()=>{if(!tileLoaded)status.textContent='No se pudieron cargar las teselas de OpenStreetMap.'});
      igac.on('tileerror', ()=>{host.querySelector('.map-status').textContent='IGAC no disponible. OpenStreetMap sigue activo.'});
      igac.on('tileload', ()=>{if(map.hasLayer(igac))host.querySelector('.map-status').textContent='Ortoimagen IGAC 2024 · posiciones ficticias'});
      map.on('overlayremove', ()=>{status.textContent='OpenStreetMap · posiciones ficticias'});
      update(state);
      fit();
    } else {
      element.replaceWith(active.element);
      update(state);
      active.map.invalidateSize({pan:false});
    }
    host.querySelector('[data-map-fit]').onclick=fit;
    host.querySelector('[data-map-fullscreen]').onclick=async ()=>{
      if(document.fullscreenElement) await document.exitFullscreen();
      else if(host.requestFullscreen) await host.requestFullscreen();
      active?.map.invalidateSize();
    };
  }

  function fit() {
    if (!active) return;
    if (active.bounds.length) active.map.fitBounds(active.bounds,{padding:[35,35],maxZoom:16});
    else active.map.setView(center,15);
  }

  function dispose() {
    active?.map.remove();
    active=null;
  }

  window.GhostLabMap = {mount, update, dispose};
})();
