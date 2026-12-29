  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 9: SWIPE TO CHANGE STATUS
  // If user swipes right >100px on a card, trigger next status change
  // ═══════════════════════════════════════════════════════════════════════════════
  function initSwipeOnCard(card, orderId, nextStatus) {
    var startX = 0;
    var startY = 0;
    var swiping = false;

    card.addEventListener('touchstart', function (e) {
      var touch = e.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      swiping = true;
    }, { passive: true });

    card.addEventListener('touchmove', function (e) {
      if (!swiping) return;
      var touch = e.touches[0];
      var dx = touch.clientX - startX;
      var dy = Math.abs(touch.clientY - startY);
      // If vertical scroll is more dominant, cancel swipe
      if (dy > 30 && dy > Math.abs(dx)) { swiping = false; card.style.transform = ''; return; }
      if (dx > 0) {
        card.style.transform = 'translateX(' + Math.min(dx, 150) + 'px)';
        card.style.transition = 'none';
      }
    }, { passive: true });

    card.addEventListener('touchend', function (e) {
      if (!swiping) { card.style.transform = ''; return; }
      var touch = e.changedTouches[0];
      var dx = touch.clientX - startX;
      swiping = false;
      if (dx > 100) {
        // Green flash + slide out
        card.style.transition = 'transform 0.3s, background 0.3s';
        card.style.transform = 'translateX(300px)';
        card.style.background = 'rgba(34,197,94,0.3)';
        setTimeout(function () {
          updateOrderStatus(orderId, nextStatus);
        }, 300);
      } else {
        card.style.transition = 'transform 0.2s';
        card.style.transform = '';
      }
    }, { passive: true });
  }


  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 2: DISTANCE/TIME ON ORDER CARDS
  // Calculate ETA from driver's position to pickup/dropoff using OSRM. Cache 30s.
  // ═══════════════════════════════════════════════════════════════════════════════
  async function computeETAsForOrders(activeOrders) {
    if (!lastPos) return;
    for (var i = 0; i < activeOrders.length; i++) {
      var order = activeOrders[i];
      var toPickup = order.status === 'assigned';
      var tLat = toPickup ? order.pickup_lat : order.dropoff_lat;
      var tLng = toPickup ? order.pickup_lng : order.dropoff_lng;
      if (!tLat || !tLng) continue;

      var cacheKey = order.id + '_' + lastPos.lat.toFixed(3) + '_' + lastPos.lng.toFixed(3);
      var cached = etaCache[cacheKey];
      var now = Date.now();

      var result = null;
      if (cached && (now - cached.ts < 30000)) {
        result = cached;
      } else {
        var route = await osrmRoute(lastPos.lat, lastPos.lng, tLat, tLng);
        if (route) {
          result = { ts: now, distanceKm: route.distanceKm, minutes: route.minutes };
          etaCache[cacheKey] = result;
        }
      }

      if (result) {
        var etaEl = document.querySelector('[data-eta-order="' + order.id + '"]');
        if (etaEl) {
          etaEl.textContent = '~' + result.distanceKm.toFixed(1) + ' km · ~' + Math.round(result.minutes) + ' min';
        }
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 11: URGENT ORDER PULSING RED
  // If order created_at >15 min ago and still assigned/picked_up, add pulse class
  // ═══════════════════════════════════════════════════════════════════════════════
  function markUrgentOrders() {
    var now = Date.now();
    orders.forEach(function (order) {
      if (!['assigned', 'picked_up'].includes(order.status)) return;
      if (!order.created_at) return;
      var created = new Date(order.created_at).getTime();
      if (isNaN(created)) return;
      var elapsedMin = (now - created) / 60000;
      if (elapsedMin > 15) {
        var card = document.querySelector('.driver-order-card[data-order-id="' + order.id + '"]');
        if (card) card.classList.add('order-urgent');
      }
    });
  }


  // ─── Upload Proof (photo) ───────────────────────────────────────────────────
  function uploadProof(orderId) {
    return new Promise(function (resolve, reject) {
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.capture = 'environment';
      input.onchange = function () {
        var file = input.files && input.files[0];
        if (!file) { reject(new Error('No file')); return; }
        var reader = new FileReader();
        reader.onload = function (e) {
          var img = new Image();
          img.onload = async function () {
            var max = 800;
            var w = img.width, h = img.height;
            if (w > max) { h = Math.round(h * max / w); w = max; }
            var canvas = document.createElement('canvas');
            canvas.width = w; canvas.height = h;
            canvas.getContext('2d').drawImage(img, 0, 0, w, h);
            var dataUrl = canvas.toDataURL('image/jpeg', 0.6);
            try {
              var res = await apiFetch('/api/orders/' + orderId + '/proof', {
                method: 'POST',
                body: JSON.stringify({ image: dataUrl }),
              });
              if (res.ok) { showToast('Foto de entrega subida', 'success'); resolve(true); }
              else { var er = await res.json(); showToast(er.error || 'Error al subir', 'error'); reject(new Error('Upload failed')); }
            } catch (err) { showToast('Error de conexion', 'error'); reject(err); }
          };
          img.src = e.target.result;
        };
        reader.readAsDataURL(file);
      };
      // If user cancels the file picker
      input.addEventListener('cancel', function () { reject(new Error('Cancelled')); });
      input.click();
    });
  }


  // ═══════════════════════════════════════════════════════════════════════════════
  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 12: PHOTO OPTIONAL BEFORE DELIVERED
  // ═══════════════════════════════════════════════════════════════════════════════
  async function updateOrderStatus(orderId, status) {
    try {
      var res = await apiFetch('/api/orders/' + orderId + '/status', {
        method: 'POST',
        body: JSON.stringify({ status: status }),
      });
      if (res.ok) {
        showToast('Estado actualizado: ' + statusLabelText(status), 'success');
        loadOrders();
        loadEarnings();
      } else {
        var err = await res.json();
        showToast(err.error || 'Error al actualizar', 'error');
      }
    } catch (e) {
      showToast('Error de conexion', 'error');
    }
  }


  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 3: AUTO-START GPS WHEN GOING ONLINE
  // ═══════════════════════════════════════════════════════════════════════════════
  toggleOnline.addEventListener('change', function () {
    if (toggleOnline.checked) {
      if (!consentLocation.checked) {
        toggleOnline.checked = false;
        statusLabel.textContent = "Activa el permiso GPS";
        statusLabel.style.color = "var(--warning)";
        showToast("Activa el permiso de ubicacion para conectarte.", "warning");
        return;
      }
      statusLabel.textContent = "En linea";
      statusLabel.style.color = "var(--success)";
      if (!sharing) startSharing();
    } else {
      statusLabel.textContent = 'Desconectado';
      statusLabel.style.color = 'var(--text-muted)';
      stopSharing();
    }
  });

  // ─── Location Sharing ──────────────────────────────────────────────────────

  consentLocation.checked = false;
  consentLocation.addEventListener("change", function () {

    btnShareLocation.disabled = !consentLocation.checked;
    if (!consentLocation.checked && sharing) stopSharing();
  });
  btnShareLocation.disabled = !consentLocation.checked;

  btnShareLocation.addEventListener('click', startSharing);
  btnStopLocation.addEventListener('click', stopSharing);

  // ─── Wake Lock (keep screen on while sharing) ───────────────────────────────
  var wakeLock = null;
  async function acquireWakeLock() {
    try {
      if ('wakeLock' in navigator) {
        wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch (e) { /* ignore */ }
  }
  function releaseWakeLock() {
    try { if (wakeLock) { wakeLock.release(); wakeLock = null; } } catch (e) {}
  }
  // Re-acquire the wake lock when the app comes back to the foreground
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && sharing) {
      acquireWakeLock();
      sendHeartbeat();
    }
  });


  // ─── Capacitor (native Android) background geolocation, if available ─────────
  function bgPlugin() {
    return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.BackgroundGeolocation) || null;
  }

  // Notificaciones NATIVAS del APK
  function localNotifPlugin() {
    return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LocalNotifications) || null;
  }
  async function notifyDriverDevice(title, body) {
    var ln = localNotifPlugin();
    if (ln) {
      try {
        await ln.schedule({
          notifications: [{
            id: Math.floor(Math.random() * 100000) + 1,
            title: title || 'Servicio Ghost',
            body: body || '',
          }],
        });
        return;
      } catch (e) { /* sigue al fallback web */ }
    }
    if ('Notification' in window && Notification.permission === 'granted') {
      try { new Notification(title || 'Servicio Ghost', { body: body || '' }); } catch (e) {}
    }
  }

  function updateBgStatus() {
    // Removed - drivers already accept permissions and don't need this message
  }
  setTimeout(updateBgStatus, 1200);

  var gpsSession = 0, shiftId = null, lastSentAt = 0, lowBattery = false, retryAfter = 0, retryMs = 1000;
  var bgWatcherId = null;
  var lastPos = null;
  var heartbeat = null;

