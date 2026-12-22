/* dispatcher-enhancements.js — 10 mejoras para el panel admin */
(function() {
  'use strict';

  // ═══════════════════════════════════════════════════════════════════════════
  // DATA INTERCEPTION — Cache orders and drivers from API responses
  // ═══════════════════════════════════════════════════════════════════════════
  var _orders = [];
  var _drivers = [];
  var _sosHistory = [];
  var _routeLayer = null;
  var _leafletMap = null;

  var originalFetch = window.fetch;
  window.fetch = function() {
    var args = arguments;
    var url = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
    return originalFetch.apply(this, args).then(function(res) {
      try {
        const pathname=new URL(url,location.href).pathname;
        const method=(args[1]?.method || args[0]?.method || 'GET').toUpperCase();
        if (method==='GET' && pathname==='/api/orders') {
          var clone = res.clone();
          clone.json().then(function(data) {
            _orders = data.orders || data || [];
            updateFilterCounters();
          }).catch(function() {});
        }
        if (method==='GET' && pathname==='/api/drivers') {
          var clone2 = res.clone();
          clone2.json().then(function(data) {
            _drivers = data || [];
          }).catch(function() {});
        }
      } catch(e) {}
      return res;
    });
  };


  // ═══════════════════════════════════════════════════════════════════════════
  // HELPER: Find the Leaflet map instance from the DOM
  // ═══════════════════════════════════════════════════════════════════════════
  function getLeafletMap() {
    if (_leafletMap) return _leafletMap;
    try {
      var el = document.getElementById('map');
      if (!el) return null;
      var keys = Object.keys(el);
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        if (key.indexOf('_leaflet') === 0 || key.indexOf('leaflet') === 0) {
          var val = el[key];
          if (val && typeof val === 'object' && typeof val.getZoom === 'function') {
            _leafletMap = val;
            return _leafletMap;
          }
        }
      }
      // Fallback: check _leaflet_id and lookup via L internal maps
      if (typeof L !== 'undefined' && L.Map && L.Map._instances) {
        var instances = Object.values(L.Map._instances);
        if (instances.length > 0) {
          _leafletMap = instances[0];
          return _leafletMap;
        }
      }
    } catch(e) {}
    return null;
  }


  // ═══════════════════════════════════════════════════════════════════════════
  // HELPER: Safe element query with retry
  // ═══════════════════════════════════════════════════════════════════════════
  function waitForElement(selector, callback, maxAttempts) {
    maxAttempts = maxAttempts || 20;
    var attempts = 0;
    var interval = setInterval(function() {
      var el = document.querySelector(selector);
      if (el) {
        clearInterval(interval);
        callback(el);
      } else if (++attempts >= maxAttempts) {
        clearInterval(interval);
      }
    }, 500);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // FEATURE 1: FILTER COUNTERS
  // Update each .filter-btn text to include the count of orders by status
  // ═══════════════════════════════════════════════════════════════════════════
  var filterLabels = {
    '': 'Todos',
    'pending': 'Pendientes',
    'assigned': 'Asignados',
    'picked_up': 'Recogidos',
    'on_the_way': 'En Camino',
    'delivered': 'Entregados',
    'cancelled': 'Cancelados'
  };

  function updateFilterCounters() {
    try {
      var buttons = document.querySelectorAll('.filter-btn');
      if (!buttons.length || !_orders.length) return;
      var counts = {};
      for (var i = 0; i < _orders.length; i++) {
        var s = _orders[i].status || '';
        counts[s] = (counts[s] || 0) + 1;
      }
      for (var j = 0; j < buttons.length; j++) {
        var btn = buttons[j];
        var filter = btn.getAttribute('data-filter') || '';
        var label = filterLabels[filter] || filter;
        if (filter === '') {
          btn.textContent = label + ' (' + _orders.length + ')';
        } else {
          var count = counts[filter] || 0;
          btn.textContent = label + ' (' + count + ')';
        }
      }
    } catch(e) {}
  }


  // Also observe #orders-list for DOM updates to trigger counter refresh
  waitForElement('#orders-list', function(el) {
    var observer = new MutationObserver(function() {
      // Small delay to let _orders cache update from fetch
      setTimeout(updateFilterCounters, 300);
    });
    observer.observe(el, { childList: true, subtree: true });
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // FEATURE 2: ROUTE LINES FROM DRIVERS TO DESTINATIONS
  // Every 10s, draw dashed polylines from online drivers to their order dest
  // ═══════════════════════════════════════════════════════════════════════════
  function drawRouteLines() {
    try {
      var map = getLeafletMap();
      if (!map || typeof L === 'undefined') return;

      // Create or clear the route layer
      if (!_routeLayer) {
        _routeLayer = L.layerGroup().addTo(map);
      } else {
        _routeLayer.clearLayers();
      }

      if (!_orders.length || !_drivers.length) return;

      // Build lookup: driver_id -> driver with location
      var driverMap = {};
      for (var i = 0; i < _drivers.length; i++) {
        var d = _drivers[i];
        if (d.lat && d.lng) {
          driverMap[d._id || d.id] = d;
        }
      }


      // For each active order with an assigned driver, draw a line
      for (var j = 0; j < _orders.length; j++) {
        var order = _orders[j];
        var driverId = order.driver_id || order.driverId;
        if (!driverId) continue;
        var driver = driverMap[driverId];
        if (!driver) continue;

        var destLat, destLng;
        // If picked_up or on_the_way, destination is dropoff
        if (order.status === 'picked_up' || order.status === 'on_the_way') {
          destLat = order.dropoff_lat || (order.dropoff && order.dropoff.lat);
          destLng = order.dropoff_lng || (order.dropoff && order.dropoff.lng);
        } else if (order.status === 'assigned') {
          // Destination is pickup
          destLat = order.pickup_lat || (order.pickup && order.pickup.lat);
          destLng = order.pickup_lng || (order.pickup && order.pickup.lng);
        } else {
          continue;
        }

        if (!destLat || !destLng) continue;

        var line = L.polyline(
          [[driver.lat, driver.lng], [destLat, destLng]],
          {
            color: '#d4af37',
            weight: 2,
            opacity: 0.7,
            dashArray: '8, 6',
            className: 'route-line-animated'
          }
        );
        _routeLayer.addLayer(line);
      }
    } catch(e) {}
  }

  // Poll every 10 seconds
  setInterval(drawRouteLines, 10000);
  // Also draw once after initial load
  setTimeout(drawRouteLines, 3000);


  // ═══════════════════════════════════════════════════════════════════════════
  // FEATURE 3: ADMIN QUICK REPLIES
  // Add quick reply buttons above chat input
  // ═══════════════════════════════════════════════════════════════════════════
  var quickReplies = [
    '¿Llegaste?',
    'Apúrate',
    'Pedido listo',
    '¿Estás bien?',
    'Gracias'
  ];

  function initQuickReplies() {
    waitForElement('#chat-input', function(chatInput) {
      var inputRow = chatInput.closest('.chat-input-row');
      if (!inputRow) return;
      // Check if already added
      if (document.getElementById('quick-replies-row')) return;

      var row = document.createElement('div');
      row.id = 'quick-replies-row';
      row.style.cssText = 'display:flex;gap:4px;padding:4px 8px;flex-wrap:wrap;border-top:1px solid var(--border);';

      for (var i = 0; i < quickReplies.length; i++) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = quickReplies[i];
        btn.className = 'btn btn-outline';
        btn.style.cssText = 'font-size:0.7rem;padding:2px 8px;border-radius:12px;white-space:nowrap;';
        btn.setAttribute('data-reply', quickReplies[i]);
        btn.addEventListener('click', function() {
          var input = document.getElementById('chat-input');
          var sendBtn = document.getElementById('chat-send');
          if (input) {
            input.value = this.getAttribute('data-reply');
            input.dispatchEvent(new Event('input', { bubbles: true }));
          }
          if (sendBtn && !sendBtn.disabled) {
            sendBtn.click();
          }
        });
        row.appendChild(btn);
      }
      inputRow.parentNode.insertBefore(row, inputRow);
    });
  }


