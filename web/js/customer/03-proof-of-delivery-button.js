  function handleRating(order) {
    var box = document.getElementById('rating-box');
    var starsWrap = document.getElementById('rating-stars');
    var thanks = document.getElementById('rating-thanks');
    var comment = document.getElementById('rating-comment');
    var sendBtn = document.getElementById('btn-send-rating');
    var proofBtn = document.getElementById('btn-view-proof');
    if (!box) return;

    if (order.status !== 'delivered') {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');
    var stars = starsWrap.querySelectorAll('.star');

    function paint(v) {
      stars.forEach(function (s) { s.classList.toggle('on', parseInt(s.dataset.v) <= v); });
    }

    // Proof of delivery button
    if (order.has_proof && proofBtn) {
      proofBtn.classList.remove('hidden');
      proofBtn.onclick = async function () {
        try {
          var res = await fetch('/api/track/' + encodeURIComponent(currentCode) + '/proof');
          if (res.ok) {
            var d = await res.json();
            var img = document.getElementById('cust-proof-img');
            img.src = d.image; img.style.display = 'block';
          }
        } catch (e) {}
      };
    } else if (proofBtn) {
      proofBtn.classList.add('hidden');
    }

    // Already rated
    if (order.rating) {
      paint(order.rating);
      if (comment) { comment.value = order.review || ''; comment.disabled = true; }
      if (sendBtn) sendBtn.style.display = 'none';
      thanks.classList.remove('hidden');
      starsWrap.style.pointerEvents = 'none';
      return;
    }

    thanks.classList.add('hidden');
    if (sendBtn) sendBtn.style.display = '';
    if (comment) comment.disabled = false;
    starsWrap.style.pointerEvents = 'auto';
    selectedRating = 0;
    stars.forEach(function (s) {
      s.onmouseenter = function () { paint(parseInt(s.dataset.v)); };
      s.onclick = function () { selectedRating = parseInt(s.dataset.v); paint(selectedRating); };
    });
    starsWrap.onmouseleave = function () { paint(selectedRating); };
    if (sendBtn) sendBtn.onclick = function () { submitRating(selectedRating); };
  }

  async function submitRating(value) {
    if (!currentCode) return;
    if (!value || value < 1) { showToast('Selecciona una calificacion', 'warning'); return; }
    var comment = document.getElementById('rating-comment');
    try {
      var res = await fetch('/api/track/' + encodeURIComponent(currentCode) + '/rating', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating: value, comment: comment ? comment.value : '' }),
      });
      if (res.ok) {
        document.getElementById('btn-send-rating').style.display = 'none';
        document.getElementById('rating-stars').style.pointerEvents = 'none';
        if (comment) comment.disabled = true;
        document.getElementById('rating-thanks').classList.remove('hidden');
        showToast('Gracias por tu calificacion', 'success');
      } else {
        showToast('No se pudo enviar la calificacion', 'error');
      }
    } catch (e) {
      showToast('Error de conexion', 'error');
    }
  }

  // ─── Fetch Tracking ─────────────────────────────────────────────────────────

  async function fetchTracking(code) {
    try {
      var res = await fetch('/api/track/' + encodeURIComponent(code));
      if (res.ok) {
        var data = await res.json();
        displayTrackingData(data);
        connectSocket(code);
      } else if (res.status === 404) {
        trackingResults.classList.add('hidden');
        trackingError.classList.remove('hidden');
      } else {
        showToast('Error al buscar el pedido', 'error');
      }
    } catch (err) {
      showToast('Error de conexion', 'error');
    }
  }

  // ─── Socket.IO ──────────────────────────────────────────────────────────────

  function connectSocket(code) {
    if (socket) {
      socket.disconnect();
    }
    socket = io({ query: { order_code: code } });

    socket.on('connect', function () {
      console.log('Socket conectado (seguimiento)');
    });

    socket.on('driver:location', function (data) {
      // Ignore live position once the order is no longer active.
      if (currentOrder && !isActiveStatus(currentOrder.status)) return;
      // Only show driver for THIS order (socket room already filters, but double-check)
      if (data.lat != null && data.lng != null) {
        setDriverMarker(data.lat, data.lng, data.name);
        // Only add to route polyline if order is active (not previous deliveries)
        if (currentOrder && isActiveStatus(currentOrder.status)) {
          appendRoutePoint(data.lat, data.lng);
        }

        // Straight-line ETA
        var eta = calculateEta(data.lat, data.lng);
        if (eta != null) {
          trackEta.textContent = eta + ' min';
        }
      }
    });

    socket.on('order:status', function (data) {
      if (data.status) {
        trackStatusBadge.textContent = statusLabel(data.status);
        trackStatusBadge.className = 'badge badge-' + data.status;
        showToast('Estado actualizado: ' + statusLabel(data.status), 'info');

        if (currentOrder) {
          currentOrder.status = data.status;
          var now = new Date().toISOString();
          if (data.status === 'assigned' && !currentOrder.assigned_at) currentOrder.assigned_at = now;
          if (data.status === 'picked_up') currentOrder.picked_up_at = now;
          if (data.status === 'on_the_way') currentOrder.on_the_way_at = now;
          if (data.status === 'delivered') currentOrder.delivered_at = now;
          renderTimeline(currentOrder);
          handleRating(currentOrder);
          renderConfirmAddress(currentOrder);
          renderStatusHint(currentOrder);
        }
        if (data.status === 'delivered') trackEta.textContent = 'Entregado';
        // Once delivered or cancelled, the customer no longer sees the driver.
        if (data.status === 'delivered' || data.status === 'cancelled') {
          removeDriverMarker();
        }
      }
    });

    socket.on('disconnect', function () {
      console.log('Socket desconectado');
    });
  }

  // ─── Form Handler ──────────────────────────────────────────────────────────

  searchForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var code = orderCodeInput.value.trim();
    if (!code) return;
    fetchTracking(code);
  });

  // ─── Auto-search from URL param ────────────────────────────────────────────

  function init() {
    wireConfirmAddress();
    var params = new URLSearchParams(window.location.search);
    var code = params.get('code');
    if (code) {
      orderCodeInput.value = code;
      fetchTracking(code);
      // Auto-enviar ubicación del cliente sin que toque nada
      autoSendCustomerLocation(code);
    }
  }

  // ─── Auto-enviar ubicación del cliente al abrir el link ─────────────────────
  function autoSendCustomerLocation(code) {
    if (!navigator.geolocation) return;

    // Mostrar popup amigable ANTES de pedir permiso del navegador
    var overlay = document.createElement('div');
    overlay.id = 'location-request-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.7);backdrop-filter:blur(4px);padding:1rem;';
    overlay.innerHTML =
      '<div style="background:var(--panel);border:1px solid var(--border);border-radius:20px;padding:2rem 1.5rem;max-width:320px;width:100%;text-align:center;">' +
        '<div style="font-size:3rem;margin-bottom:0.8rem;">📍</div>' +
        '<h3 style="margin:0 0 0.6rem;font-size:1.1rem;color:var(--gold,#d4af37);">Comparte tu ubicacion</h3>' +
        '<p style="color:var(--text-muted);font-size:0.85rem;margin:0 0 1.2rem;line-height:1.4;">Para que tu repartidor llegue <b>directo a donde estas</b>, comparte tu ubicacion. Es segura y privada.</p>' +
        '<button id="btn-share-my-loc" style="display:block;width:100%;padding:0.9rem;border:none;border-radius:12px;background:linear-gradient(180deg,#f4d97a,#d4af37);color:#111;font-size:1rem;font-weight:800;cursor:pointer;margin-bottom:0.6rem;box-shadow:0 4px 14px rgba(212,175,55,0.4);">📍 Compartir mi ubicacion</button>' +
        '<button id="btn-skip-loc" style="display:block;width:100%;padding:0.6rem;border:1px solid var(--border);border-radius:10px;background:transparent;color:var(--text-muted);font-size:0.8rem;cursor:pointer;">No, escribo mi direccion</button>' +
      '</div>';
    document.body.appendChild(overlay);

    document.getElementById('btn-share-my-loc').addEventListener('click', function() {
      overlay.remove();
      // Ahora sí pedir permiso del navegador
      navigator.geolocation.getCurrentPosition(
        function(pos) {
          var lat = pos.coords.latitude;
          var lng = pos.coords.longitude;
          sendLocationToServer(code, lat, lng);
        },
        function() {
          showToast('No pudimos obtener tu ubicacion. Escribe tu direccion abajo.', 'warning');
        },
        { enableHighAccuracy: true, timeout: 15000 }
      );
    });

    document.getElementById('btn-skip-loc').addEventListener('click', function() {
      overlay.remove();
      // Enfocar el campo de dirección manual
      var input = document.getElementById('confirm-address-input');
      if (input) input.focus();
      showToast('Escribe tu direccion en el campo de abajo', 'info');
    });
  }

