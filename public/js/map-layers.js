// Shared map configuration for the dispatcher, projection and local lab.
(function () {
  'use strict';

  window.createGhostMap = function (container, center, zoom) {
    const map = L.map(container).setView(center, zoom);
    const osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    });
    const igac = L.tileLayer.wms('https://mapas2.igac.gov.co/image/services/orto/orto0colombia8b2024/ImageServer/WMSServer', {
      layers: '0',
      format: 'image/png',
      transparent: true,
      version: '1.3.0',
      attribution: '&copy; IGAC — <a href="https://www.colombiaenmapas.gov.co/" target="_blank" rel="noopener">Colombia en Mapas</a> · Ortoimagen 2024',
    });
    osm.addTo(map);
    L.control.layers(
      { 'OpenStreetMap': osm },
      { 'Ortoimagen IGAC 2024': igac },
      { collapsed: true }
    ).addTo(map);
    return { map, osm, igac };
  };
})();
