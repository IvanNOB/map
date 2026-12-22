  function setGpsReadout(message, state) {
    if (!gpsReadout) return;
    var statusText = document.getElementById("gps-status-text");
    if (statusText) statusText.textContent = message;
    else gpsReadout.textContent = message;
    gpsReadout.dataset.state = state || "idle";
    gpsReadout.setAttribute("aria-live", "polite");
  }

  function makeLocationEvent(lat, lng, speed, heading, accuracy) {
    var eventId = (window.crypto && typeof window.crypto.randomUUID === "function")
      ? window.crypto.randomUUID()
      : "gps-" + Date.now() + "-" + Math.random().toString(36).slice(2, 12);
    return {
      event_id: eventId, session_id:shiftId, owner_id:currentUser.id,
      captured_at: new Date().toISOString(),
      lat: lat,
      lng: lng,
      speed: Number.isFinite(speed) && speed >= 0 ? speed : 0,
      heading: Number.isFinite(heading) ? heading : null,
      accuracy: Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : null,
    };
  }

  async function transmitLocation(event) {
    function sendHttp() {
      if (!sharing || event.session_id !== shiftId) return Promise.reject(new Error("Turno cerrado"));
      return fetch("/api/location/ping", {
        method: "POST",
        headers: apiHeaders(),
        body: JSON.stringify(event),
        keepalive: true,
      }).then(async function (response) {
        var result = await response.json().catch(function () { return {}; });
        if (!response.ok || !result.ok) throw new Error(result.error || "GPS confirmation failed");
        return result;
      });
    }

    if (socket && socket.connected && typeof socket.timeout === "function") {
      return new Promise(function (resolve, reject) {
        socket.timeout(5000).emit("driver:update", event, function (error, acknowledgement) {
          if (error) return reject(error);
          if (!acknowledgement || !acknowledgement.ok) return reject(new Error(acknowledgement && acknowledgement.error || "GPS acknowledgement missing"));
          resolve(acknowledgement);
        });
      }).catch(function () { return sendHttp(); });
    }
    return sendHttp();
  }

  var flushingLocationOutbox = false;
  async function flushLocationOutbox() {
    if (!sharing || flushingLocationOutbox || !window.LocationOutbox || !navigator.onLine) return;
    const session = gpsSession;
    flushingLocationOutbox = true;
    try {
      if (Date.now()<retryAfter) return;
      var pending = (await window.LocationOutbox.list()).filter(p=>p.owner_id===currentUser?.id && p.session_id===shiftId);
      for (var i = 0; i < pending.length; i++) {
        if (!sharing || session !== gpsSession) break;
        try {
          await transmitLocation(pending[i]);
          retryMs=1000;retryAfter=0;
          await window.LocationOutbox.remove(pending[i].event_id);
        } catch (_) {
          retryAfter=Date.now()+retryMs+Math.random()*500;retryMs=Math.min(60000,retryMs*2);
          break;
        }
      }
    } catch (_) {
      // GPS sending continues without a persistent queue if IndexedDB is unavailable.
    } finally {
      flushingLocationOutbox = false;
    }
  }

  async function postLocation(event) {
    const session = gpsSession;
    setGpsReadout("Ubicación recibida; esperando confirmacion", "pending");
    try {
      let queued = false;
      if (window.LocationOutbox) {
        try { await window.LocationOutbox.enqueue(event); queued = true; } catch { /* Send live if storage is unavailable. */ }
      }
      if (!sharing || session !== gpsSession) { if (queued) await window.LocationOutbox.remove(event.event_id); return; }
      const sent = performance.now();
      var result = await transmitLocation(event);
      if (window.LocationOutbox) await window.LocationOutbox.remove(event.event_id);
      if (!sharing || session !== gpsSession) return;
      var latency = Math.round(performance.now() - sent);
      setGpsReadout("GPS confirmado; precision " + (event.accuracy == null ? "no reportada" : Math.round(event.accuracy) + " m") + " - " + latency + " ms · " + (result.transport || "GPS"), "online");
      flushLocationOutbox();
      return result;
    } catch (error) {
      if (session === gpsSession) setGpsReadout("Sin confirmación del servidor", "error");
      throw error;
    }
  }

  function sendHeartbeat() {
    fetch("/api/location/heartbeat", {
      method: "POST",
      headers: apiHeaders(),
      keepalive: true, body:JSON.stringify({session_id:shiftId}),
    }).then(function (r) {
      if (!r.ok) throw Error();
      flushLocationOutbox();
    }).catch(function () {
      setGpsReadout("Conexion con el servidor interrumpida", "offline");
    });
  }

  function startHeartbeat() {
    stopHeartbeat();
    sendHeartbeat();
    heartbeat = setInterval(sendHeartbeat, 15000);
  }
  function stopHeartbeat() {
    if (heartbeat) { clearInterval(heartbeat); heartbeat = null; }
  }

  function sendLocation(latitude, longitude, speed, heading, accuracy, capturedAt) {
    var now = new Date().toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });
    var speedKmh = ((speed || 0) * 3.6).toFixed(0);
    var speedEl = document.getElementById("gps-speed");
    if (speedEl) speedEl.textContent = speedKmh + " km/h";
    var point = {
      lat: latitude,
      lng: longitude,
      speed: speed || 0,
      heading: heading,
      accuracy: accuracy,
      captured_at: capturedAt ? new Date(capturedAt).toISOString() : new Date().toISOString(),
    };
    setGpsReadout("Precision: " + (accuracy || 0).toFixed(0) + " m | " + now, "pending");
    if (map) {
      var latlng = [latitude, longitude];
      if (positionMarker) positionMarker.setLatLng(latlng);
      else {
        positionMarker = L.marker(latlng, { icon: pinIcon("driver", "\u{1F6F5}") }).addTo(map);
        map.setView(latlng, 15);
      }
    }
    const moved = lastPos && (Math.abs(lastPos.lat-latitude)+Math.abs(lastPos.lng-longitude) > .00008);
    const active = orders.some(o => ['assigned','picked_up','on_the_way'].includes(o.status));
    const interval = lowBattery ? 45000 : active ? (moved || speed>1 ? 3000 : 15000) : 30000;
    if (Date.now()-lastSentAt < interval) return;
    lastSentAt=Date.now();
    lastPos = point;
    var event = makeLocationEvent(point.lat, point.lng, point.speed, point.heading, point.accuracy);
    event.captured_at = point.captured_at;
    postLocation(event).catch(function () {});
    updateDriverRoute(latitude, longitude);
  }

  function startSharing() {
    if (sharing) return;
    if (!consentLocation.checked) return;

    var bg = bgPlugin();
    if (!bg && !navigator.geolocation) {
      setGpsReadout("Geolocalizacion no disponible", "error");
      showToast("Geolocalizacion no disponible en este dispositivo.", "error");
      return;
    }
    var session = ++gpsSession;
    shiftId = window.crypto.randomUUID ? window.crypto.randomUUID() : 'shift-'+Date.now()+'-'+Math.random().toString(36).slice(2);
    lastSentAt=0;retryMs=1000;retryAfter=0;
    sharing = true;
    btnShareLocation.classList.add('hidden');
    btnStopLocation.classList.remove('hidden');
    startHeartbeat();
    updateBgStatus();

    if (bg) {
      bg.addWatcher({
        backgroundMessage: "Compartiendo tu ubicacion con la central",
        backgroundTitle: "Repartidor en linea",
        requestPermissions: true,
        stale: false,
        distanceFilter: 20,
      }, function (location, error) {
        if (session !== gpsSession || !sharing) return;
        if (error) {
          if (error.code === 'NOT_AUTHORIZED') {
            setGpsReadout("Permiso GPS denegado", "error");
            showToast('Activa el permiso de ubicacion en "Permitir todo el tiempo"', 'warning');
          } else {
            setGpsReadout("GPS no disponible", "error");
          }
          return;
        }
        if (location) sendLocation(location.latitude, location.longitude, location.speed, location.bearing, location.accuracy, location.time);
      }).then(function (id) {
        if (session !== gpsSession || !sharing) return bg.removeWatcher({ id });
        bgWatcherId = id;
      }).catch(function () {
        if (session !== gpsSession) return;
        sharing = false;
        stopHeartbeat();
        btnShareLocation.classList.remove('hidden');
        btnStopLocation.classList.add('hidden');
        setGpsReadout("No se pudo iniciar el GPS", "error");
        showToast("No se pudo iniciar el rastreo GPS.", "error");
      });
      showToast('Rastreo en segundo plano activado. Permite la ubicacion "todo el tiempo".', 'success');
      return;
    }

    // Web fallback
    if (!navigator.geolocation) { showToast('Geolocalizacion no disponible', 'error'); return; }
    showToast('Atencion: en el navegador la ubicacion se detiene si sales de la app. Instala la APK para segundo plano.', 'warning');
    acquireWakeLock();
    watchId = navigator.geolocation.watchPosition(
      function (pos) {
        if (session !== gpsSession || !sharing) return;
        var coords = pos.coords;
        sendLocation(coords.latitude, coords.longitude, coords.speed, coords.heading, coords.accuracy, pos.timestamp);
      },
      function (err) {
        setGpsReadout(err.code === 1 ? "Permiso GPS denegado" : "GPS no disponible", "error");
        showToast('Error de geolocalizacion: ' + err.message, 'error');
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );
  }

  function stopSharing() {
    const ended=shiftId; shiftId=null;
    gpsSession++;
    lastPos = null;
    toggleOnline.checked = false;
    document.getElementById("online-toggle").classList.remove("active");
    statusLabel.textContent = "Conectarme";
    setGpsReadout("GPS detenido", "offline");
    var bg = bgPlugin();
    if (bg && bgWatcherId) {
      bg.removeWatcher({ id: bgWatcherId });
      bgWatcherId = null;
    }
    if (watchId !== null) {
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    }
    releaseWakeLock();
    stopHeartbeat();
    sharing = false;
    if (window.LocationOutbox) window.LocationOutbox.clear(ended);
    btnShareLocation.classList.remove('hidden');
    btnStopLocation.classList.add('hidden');

    if (ended) fetch('/api/location/offline', { method: 'POST', headers: apiHeaders(), body:JSON.stringify({session_id:ended}), keepalive: true }).catch(function () {});
  }


  // ─── Map ────────────────────────────────────────────────────────────────────

