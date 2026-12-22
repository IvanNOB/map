/* ─── Driver App JavaScript ───────────────────────────────────────────────── */

(function () {
  'use strict';

  // ─── State ──────────────────────────────────────────────────────────────────
  let token = localStorage.getItem('driver_token') || '';
  let currentUser = null;
  let orders = [];
  let socket = null;
  let map = null;
  let positionMarker = null;
  let watchId = null;
  let sharing = false;
  let orderMarkers = [];
  let baseLayers = null;
  let dchatMessages = [];
  let driverRoutePolyline = null;
  let lastRouteTs = 0;

  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 2: DISTANCE/TIME ETA CACHE
  // ═══════════════════════════════════════════════════════════════════════════════
  const etaCache = {}; // key: "orderId_lat_lng" => { ts, distanceKm, minutes }

  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 10: ANIMATED DASHED ROUTE LINE STATE
  // ═══════════════════════════════════════════════════════════════════════════════
  let routeAnimInterval = null;
  let routeDashOffset = 0;


  // ─── OSRM Routing ──────────────────────────────────────────────────────────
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


  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 10: ANIMATED DASHED ROUTE LINE
  // Draw the fastest route with animated "marching ants" dashes
  // ═══════════════════════════════════════════════════════════════════════════════
  async function updateDriverRoute(curLat, curLng) {
    if (!map) return;
    const active = orders.find(function (o) { return ['assigned', 'picked_up', 'on_the_way'].includes(o.status); });
    if (!active) {
      if (driverRoutePolyline) { map.removeLayer(driverRoutePolyline); driverRoutePolyline = null; }
      if (routeAnimInterval) { clearInterval(routeAnimInterval); routeAnimInterval = null; }
      return;
    }
    const toPickup = active.status === 'assigned';
    const tLat = toPickup ? active.pickup_lat : active.dropoff_lat;
    const tLng = toPickup ? active.pickup_lng : active.dropoff_lng;
    if (tLat == null || tLng == null) return;

    // Throttle route recalculation to once every 20s
    const now = Date.now();
    if (now - lastRouteTs < 20000) return;
    lastRouteTs = now;

    const route = await osrmRoute(curLat, curLng, tLat, tLng);
    if (!route || !map) return;
    if (driverRoutePolyline) map.removeLayer(driverRoutePolyline);
    if (routeAnimInterval) { clearInterval(routeAnimInterval); routeAnimInterval = null; }

    driverRoutePolyline = L.polyline(route.latlngs, {
      color: toPickup ? '#22c55e' : '#3b82f6',
      weight: 5,
      opacity: 0.8,
      dashArray: '12, 8',
      dashOffset: '0'
    }).addTo(map);

    // Animate the dashes ("marching ants" effect)
    routeDashOffset = 0;
    routeAnimInterval = setInterval(function () {
      routeDashOffset -= 1;
      if (driverRoutePolyline && driverRoutePolyline._path) {
        driverRoutePolyline._path.style.strokeDashoffset = routeDashOffset + 'px';
      }
    }, 100);
  }


  // ─── Pin icons ──────────────────────────────────────────────────────────────
  function pinIcon(kind, emoji) {
    return L.divIcon({
      className: '',
      html: '<div class="pin pin-' + kind + '"><span>' + emoji + '</span></div>',
      iconSize: [28, 28],
      iconAnchor: [14, kind === 'driver' ? 14 : 28],
      popupAnchor: [0, kind === 'driver' ? -14 : -28],
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 5: AUTO DARK/LIGHT MODE
  // Apply theme based on time of day unless user manually set a preference.
  // ═══════════════════════════════════════════════════════════════════════════════
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
    var btn = document.getElementById('btn-theme');
    if (btn) btn.textContent = theme === 'light' ? '☀️ Cambiar tema' : '🌙 Cambiar tema';
  }

  function autoThemeCheck() {
    if (localStorage.getItem('theme_manual') === 'true') return;
    var hour = new Date().getHours();
    var autoTheme = (hour >= 6 && hour < 18) ? 'light' : 'dark';
    applyTheme(autoTheme);
  }

  // Apply on load
  if (localStorage.getItem('theme_manual') === 'true') {
    applyTheme(localStorage.getItem('theme') || 'dark');
  } else {
    autoThemeCheck();
  }
  // Re-check every 60 seconds
  setInterval(autoThemeCheck, 60000);

  document.addEventListener('click', function (e) {
    if (e.target && e.target.id === 'btn-theme') {
      var cur = document.documentElement.getAttribute('data-theme');
      var next = cur === 'light' ? 'dark' : 'light';
      applyTheme(next);
      // Mark as manual preference
      localStorage.setItem('theme_manual', 'true');
    }
  });


  // ─── DOM References ─────────────────────────────────────────────────────────
  var loginScreen = document.getElementById('login-screen');
  var app = document.getElementById('app');
  var loginForm = document.getElementById('login-form');
  var loginError = document.getElementById('login-error');
  var driverName = document.getElementById('driver-name');
  var btnLogout = document.getElementById('btn-logout');
  var toastContainer = document.getElementById('toast-container');
  var driverOrders = document.getElementById('driver-orders');
  var toggleOnline = document.getElementById('toggle-online');
  var statusLabel = document.getElementById('status-label');
  var consentLocation = document.getElementById('consent-location');
  var btnShareLocation = document.getElementById('btn-share-location');
  var btnStopLocation = document.getElementById('btn-stop-location');
  var gpsReadout = document.getElementById('gps-readout');

  // ─── Helpers ────────────────────────────────────────────────────────────────

  function apiHeaders() {
    return {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + token,
    };
  }

  async function apiFetch(url, opts) {
    opts = opts || {};
    opts.headers = Object.assign({}, apiHeaders(), opts.headers || {});
    var res = await fetch(url, opts);
    if (res.status === 401) {
      logout();
      throw new Error('No autorizado');
    }
    return res;
  }

  function showToast(message, type) {
    type = type || 'info';
    var toast = document.createElement('div');
    toast.className = 'toast ' + type;
    toast.textContent = message;
    toastContainer.appendChild(toast);
    setTimeout(function () { toast.remove(); }, 4000);
  }

  function statusLabelText(status) {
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

  function nextAction(status) {
    var actions = {
      assigned: { next: 'picked_up', label: 'Recogido' },
      picked_up: { next: 'on_the_way', label: 'En Camino' },
      on_the_way: { next: 'delivered', label: 'Entregado' },
    };
    return actions[status] || null;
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


  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 1: VIBRATION + GHOST SOUND ON NEW ORDER
  // Play a spooky descending tone (600Hz→300Hz) and vibrate on order:assigned
  // ═══════════════════════════════════════════════════════════════════════════════
  function playGhostSound() {
    try {
      var AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      var ctx = new AudioContext();
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(600, ctx.currentTime);
      osc.frequency.linearRampToValueAtTime(300, ctx.currentTime + 0.5);
      gain.gain.setValueAtTime(0.4, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.6);
    } catch (e) { /* Web Audio not supported */ }
  }

  function vibrateNewOrder() {
    if (navigator.vibrate) {
      navigator.vibrate([200, 100, 200, 100, 400]);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 7: SOS BUTTON
  // Sends driver:sos socket event with current position, vibrates long
  // ═══════════════════════════════════════════════════════════════════════════════
  function triggerSOS() {
    if (!socket?.connected) { showToast("Sin conexión con la central", "error"); return; }
    if (!confirm("¿Enviar una alerta SOS a la central?")) return;
    var pos = sharing && lastPos ? {lat:lastPos.lat,lng:lastPos.lng} : {};
    if (socket && socket.connected) {
      socket.emit('driver:sos', { ...pos, timestamp: new Date().toISOString() });
    }
    showToast('SOS enviado a la central', 'warning');
    if (navigator.vibrate) navigator.vibrate(1000);
  }


  // ─── Auth ───────────────────────────────────────────────────────────────────

