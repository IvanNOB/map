/* ─── Customer Tracking Page JavaScript ───────────────────────────────────── */

(function () {
  'use strict';

  // ─── State ──────────────────────────────────────────────────────────────────
  let map = null;
  let driverMarker = null;
  let routePolyline = null;
  let routePoints = [];
  let socket = null;
  let currentOrder = null;
  let dropoffLat = null;
  let dropoffLng = null;
  let pickupMarker = null;
  let dropoffMarker = null;
  let currentCode = null;
  let confirmLat = null;
  let confirmLng = null;

  // Theme
  (function () {
    var t = localStorage.getItem('theme') || 'dark';
    document.documentElement.setAttribute('data-theme', t);
  })();

  function pinIcon(kind, emoji) {
    return L.divIcon({
      className: '',
      html: '<div class="pin pin-' + kind + '"><span>' + emoji + '</span></div>',
      iconSize: [28, 28],
      iconAnchor: [14, kind === 'driver' ? 14 : 28],
      popupAnchor: [0, kind === 'driver' ? -14 : -28],
    });
  }

  // Fastest driving route via OSRM (free, no key)
  var plannedPolyline = null;
  var routeReqSeq = 0;
  async function osrmRoute(lat1, lng1, lat2, lng2) {
    try {
      var url = 'https://router.project-osrm.org/route/v1/driving/' + lng1 + ',' + lat1 + ';' + lng2 + ',' + lat2 + '?overview=full&geometries=geojson';
      var res = await fetch(url);
      if (!res.ok) return null;
      var data = await res.json();
      var r = data.routes && data.routes[0];
      if (!r) return null;
      return { distanceKm: r.distance / 1000, minutes: r.duration / 60, latlngs: r.geometry.coordinates.map(function (c) { return [c[1], c[0]]; }) };
    } catch (e) { return null; }
  }

  // Draw the fastest route from the driver's current position to the dropoff
  async function updatePlannedRoute(driverLat, driverLng) {
    if (!map || dropoffLat == null || dropoffLng == null) return;
    var seq = ++routeReqSeq;
    var route = await osrmRoute(driverLat, driverLng, dropoffLat, dropoffLng);
    if (seq !== routeReqSeq || !map) return;
    if (route) {
      if (plannedPolyline) map.removeLayer(plannedPolyline);
      plannedPolyline = L.polyline(route.latlngs, { color: '#3b82f6', weight: 5, opacity: 0.8 }).addTo(map);
      var eta = document.getElementById('track-eta');
      if (eta) eta.textContent = Math.round(route.minutes) + ' min';
    }
  }

  // ─── DOM References ─────────────────────────────────────────────────────────
  const searchForm = document.getElementById('search-form');
  const orderCodeInput = document.getElementById('order-code-input');
  const trackingResults = document.getElementById('tracking-results');
  const trackingError = document.getElementById('tracking-error');
  const toastContainer = document.getElementById('toast-container');

  const trackCode = document.getElementById('track-code');
  const trackStatusBadge = document.getElementById('track-status-badge');
  const trackDropoff = document.getElementById('track-dropoff');
  const trackDriver = document.getElementById('track-driver');
  const trackEta = document.getElementById('track-eta');
  const trackEtaContainer = document.getElementById('track-eta-container');

  // ─── Helpers ────────────────────────────────────────────────────────────────

  function showToast(message, type) {
    type = type || 'info';
    var toast = document.createElement('div');
    toast.className = 'toast ' + type;
    toast.textContent = message;
    toastContainer.appendChild(toast);
    setTimeout(function () { toast.remove(); }, 4000);
  }

  function statusLabel(status) {
    var labels = {
      pending: 'Pendiente',
      assigned: 'Asignado',
      picked_up: 'Recogido',
      on_the_way: 'En Camino',
      delivered: 'Entregado',
      cancelled: 'Cancelado',
    };
    return labels[status] || status;
  }

  function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // Haversine formula: returns distance in km
  function haversineKm(lat1, lng1, lat2, lng2) {
    var R = 6371;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLng = (lng2 - lng1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  function calculateEta(driverLat, driverLng) {
    if (dropoffLat == null || dropoffLng == null) return null;
    var dist = haversineKm(driverLat, driverLng, dropoffLat, dropoffLng);
    var avgSpeed = 25; // km/h
    return Math.round((dist / avgSpeed) * 60);
  }

  // ─── Map ────────────────────────────────────────────────────────────────────

  function initMap() {
    if (map) return;
    map = L.map('tracking-map').setView([1.33488, -74.84289], 13);
    var streetLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', maxZoom: 19,
    });
    var satellite = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { attribution: 'Tiles &copy; Esri', maxZoom: 19 }
    );
    streetLayer.addTo(map);
    L.control.layers({ 'Calles': streetLayer, '🛰️ Satelital': satellite }, null, { position: 'topright' }).addTo(map);

    // Legend
    var legend = L.control({ position: 'bottomleft' });
    legend.onAdd = function () {
      var div = L.DomUtil.create('div', 'map-legend');
      div.innerHTML =
        '<div class="lg-row"><span class="lg-dot lg-pickup"></span> Recogida</div>' +
        '<div class="lg-row"><span class="lg-dot lg-dropoff"></span> Entrega</div>' +
        '<div class="lg-row"><span class="lg-dot lg-driver"></span> Repartidor</div>';
      return div;
    };
    legend.addTo(map);
  }

  function setStaticMarkers(order) {
    if (!map) return;
    var pts = [];
    if (order.pickup_lat && order.pickup_lng) {
      if (!pickupMarker) {
        pickupMarker = L.marker([order.pickup_lat, order.pickup_lng], { icon: pinIcon('pickup', '🟢') })
          .bindPopup('🟢 Recogida<br>' + escapeHtml(order.pickup_address || '')).addTo(map);
      }
      pts.push([order.pickup_lat, order.pickup_lng]);
    }
    if (order.dropoff_lat && order.dropoff_lng) {
      if (!dropoffMarker) {
        dropoffMarker = L.marker([order.dropoff_lat, order.dropoff_lng], { icon: pinIcon('dropoff', '🔴') })
          .bindPopup('🔴 Entrega<br>' + escapeHtml(order.dropoff_address || '')).addTo(map);
      }
      pts.push([order.dropoff_lat, order.dropoff_lng]);
    }
    if (pts.length) { try { map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 }); } catch (e) {} }
  }

  function setDriverMarker(lat, lng, name) {
    if (!map) return;
    var latlng = [lat, lng];
    if (driverMarker) {
      driverMarker.setLatLng(latlng);
    } else {
      driverMarker = L.marker(latlng, { icon: pinIcon('driver', '🛵') }).addTo(map);
    }
    driverMarker.bindPopup('<strong>' + escapeHtml(name || 'Repartidor') + '</strong>');
  }

  // The customer can only see the driver once the order is "Recogido" (picked_up)
  // and while it's on the way. Not during "assigned", and not after delivery.
  function isActiveStatus(status) {
    return status === 'picked_up' || status === 'on_the_way';
  }

  // Remove the driver from the customer map (e.g. once delivered/cancelled).
  function removeDriverMarker() {
    if (map && driverMarker) { map.removeLayer(driverMarker); }
    driverMarker = null;
  }

  function drawRoute(points) {
    if (!map || !points || points.length === 0) return;
    routePoints = points.map(function (p) { return [p.lat, p.lng]; });
    if (routePolyline) {
      routePolyline.setLatLngs(routePoints);
    } else {
      routePolyline = L.polyline(routePoints, {
        color: '#3b82f6',
        weight: 4,
        opacity: 0.7,
      }).addTo(map);
    }
    // Fit bounds to show entire route
    if (routePoints.length > 1) {
      map.fitBounds(routePolyline.getBounds(), { padding: [30, 30] });
    }
  }

  function appendRoutePoint(lat, lng) {
    if (!map) return;
    routePoints.push([lat, lng]);
    if (routePolyline) {
      routePolyline.addLatLng([lat, lng]);
    } else {
      routePolyline = L.polyline(routePoints, {
        color: '#3b82f6',
        weight: 4,
        opacity: 0.7,
      }).addTo(map);
    }
  }

  // ─── Display ────────────────────────────────────────────────────────────────

