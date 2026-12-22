  async function openChat(driverId) {
    chatActiveDriver = driverId;
    chatUnread[driverId] = 0;
    renderChatContacts();
    const d = drivers.find((x) => x.id === driverId);
    document.getElementById('chat-header').textContent = d ? d.name : 'Repartidor';
    const input = document.getElementById('chat-input');
    const send = document.getElementById('chat-send');
    input.disabled = false; send.disabled = false;

    try {
      const res = await apiFetch('/api/chat/' + driverId);
      if (res.ok) {
        chatThreads[driverId] = await res.json();
        renderChatMessages(driverId);
      }
    } catch {}
  }

  function renderChatMessages(driverId) {
    const box = document.getElementById('chat-messages');
    const msgs = chatThreads[driverId] || [];
    if (msgs.length === 0) {
      box.innerHTML = '<div class="chat-empty">No hay mensajes. Saluda 👋</div>';
      return;
    }
    box.innerHTML = msgs.map((m) => {
      const mine = m.sender_role === 'admin';
      return '<div class="chat-msg ' + (mine ? 'mine' : 'theirs') + '">' +
        escapeHtml(m.body) +
        '<span class="cm-time">' + formatTime(m.created_at) + '</span></div>';
    }).join('');
    box.scrollTop = box.scrollHeight;
  }

  function sendChat() {
    const input = document.getElementById('chat-input');
    const body = input.value.trim();
    if (!body || !chatActiveDriver) return;
    socket.emit('chat:send', { driverId: chatActiveDriver, body });
    input.value = '';
  }

  document.getElementById('chat-send').addEventListener('click', sendChat);
  document.getElementById('chat-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendChat();
  });

  // ─── Walkie-Talkie (admin) ──────────────────────────────────────────────────
  const btnWalkieAdmin = document.getElementById('btn-walkie-admin');
  if (btnWalkieAdmin) {
    function adminStartTalk(e) {
      e.preventDefault();
      if (!chatActiveDriver) { showToast('Selecciona un repartidor primero', 'warning'); return; }
      btnWalkieAdmin.style.background = '#ef4444';
      btnWalkieAdmin.style.transform = 'scale(1.1)';
      if (window.WalkieTalkie) {
        window.WalkieTalkie.setTargetDriver(chatActiveDriver);
        window.WalkieTalkie.startTalking(chatActiveDriver);
      }
    }
    function adminStopTalk(e) {
      e.preventDefault();
      btnWalkieAdmin.style.background = '#dc2626';
      btnWalkieAdmin.style.transform = 'scale(1)';
      if (window.WalkieTalkie) window.WalkieTalkie.stopTalking();
    }
    btnWalkieAdmin.addEventListener('mousedown', adminStartTalk);
    btnWalkieAdmin.addEventListener('mouseup', adminStopTalk);
    btnWalkieAdmin.addEventListener('mouseleave', adminStopTalk);
    btnWalkieAdmin.addEventListener('touchstart', adminStartTalk, { passive: false });
    btnWalkieAdmin.addEventListener('touchend', adminStopTalk);
    btnWalkieAdmin.addEventListener('touchcancel', adminStopTalk);

    // Remote talking indicator
    window.addEventListener('walkie:remoteTalking', (e) => {
      const d = e.detail;
      if (d.talking) {
        showToast('🎙️ ' + (d.sender_name || 'Repartidor') + ' está hablando...', 'info');
      }
    });
    window.addEventListener('walkie:received', () => {
      if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
    });
  }

  // ─── Enviar notificacion (aviso) a repartidores ─────────────────────────────
  const btnNotify = document.getElementById('btn-notify');
  if (btnNotify) {
    btnNotify.addEventListener('click', async () => {
      const target = chatActiveDriver;
      const who = target ? (getDriverName(target) || 'el repartidor') : 'TODOS los repartidores';
      const msg = prompt('Escribe el aviso para ' + who + ':');
      if (msg == null) return;
      const body = msg.trim();
      if (!body) { showToast('Escribe un mensaje', 'warning'); return; }
      try {
        const res = await apiFetch('/api/push/notify', {
          method: 'POST',
          body: JSON.stringify({ driver_id: target || 'all', title: 'Aviso de Despacho', body }),
        });
        const data = await res.json();
        if (res.ok) showToast('Aviso enviado a ' + data.sent + ' repartidor(es)', 'success');
        else showToast(data.error || 'No se pudo enviar el aviso', 'error');
      } catch { showToast('Error de conexion', 'error'); }
    });
  }

  // ─── Data Loading ───────────────────────────────────────────────────────────

  async function loadData() {
    await Promise.all([loadOrders(), loadStats(), loadDrivers(), loadSettings(), loadZones(), loadBranches(), loadPlaces(), loadRestaurants()]);
    // The map now lives in the default "Pedidos y Mapa" console view, so init it on load.
    initMap();
    refreshDriverMarkers();
    renderChatContacts();
    renderRestaurantWaPanel();
  }

  // Render restaurant WhatsApp buttons in main panel
  function renderRestaurantWaPanel() {
    const box = document.getElementById('restaurant-wa-list');
    if (!box) return;
    if (!restaurants || restaurants.length === 0) {
      box.innerHTML = '<span style="color:var(--text-muted);font-size:0.75rem;">Sin restaurantes</span>';
      return;
    }
    box.innerHTML = restaurants.map(r => {
      const phoneDigits = r.phone ? String(r.phone).replace(/[^\d]/g, '') : '';
      if (!phoneDigits) return '<span style="font-size:0.75rem;color:var(--text-muted);">' + escapeHtml(r.name) + ' (sin tel)</span>';
      return '<a href="https://wa.me/' + phoneDigits + '" target="_blank" rel="noopener" style="display:flex;align-items:center;gap:0.4rem;padding:0.3rem 0.5rem;border:1px solid var(--border);border-radius:6px;text-decoration:none;color:var(--text);font-size:0.75rem;">' +
        '<span style="color:#25d366;">💬</span> ' + escapeHtml(r.name) + '</a>';
    }).join('');
  }

  async function loadStats() {
    try {
      const res = await apiFetch('/api/orders/stats');
      if (res.ok) {
        const s = await res.json();
        statActive.textContent = s.active_orders;
        statDrivers.textContent = s.available_drivers;
        statDeliveries.textContent = s.deliveries_today;
        statRevenue.textContent = '$' + (s.revenue_today || 0).toLocaleString();
      }
    } catch {}
  }

  async function loadOrders() {
    try {
      const url = currentFilter ? '/api/orders?status=' + currentFilter : '/api/orders';
      const res = await apiFetch(url);
      if (res.ok) {
        orders = await res.json();
        renderOrders();
      }
    } catch {}
  }

  async function loadDrivers() {
    try {
      const res = await apiFetch('/api/drivers');
      if (res.ok) {
        drivers = await res.json();
        fleetHistory.update(drivers);
        renderDrivers();
      }
    } catch {}
  }

  // ─── Render Orders ──────────────────────────────────────────────────────────

