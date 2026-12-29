/* ─── Dispatcher (Admin Dashboard) JavaScript ────────────────────────────── */

(function () {
  'use strict';

  // ─── Icons ──────────────────────────────────────────────────────────────────
  if (window.lucide) lucide.createIcons();

  // ─── State ──────────────────────────────────────────────────────────────────
  let token = localStorage.getItem('token') || '';
  let currentUser = null;
  let orders = [];
  let drivers = [];
  let currentFilter = '';
  let map = null;
  let driverMarkers = {};
  let socket = null;
  let assigningOrderId = null;

  // Map layers / markers
  let orderLayerGroup = null;
  let pickerMap = null;
  let pickerPickup = null;
  let pickerDropoff = null;
  let pickerLine = null;
  let pickerStep = 'pickup';
  // Charts
  let chartStatus = null;
  let chartRevenue = null;
  let chartHours = null;
  let chartRanking = null;
  let searchTerm = '';

  // ─── Pin icon helpers (colored pickup/dropoff/driver markers) ───────────────
  function pinIcon(kind, emoji) {
    return L.divIcon({
      className: '',
      html: '<div class="pin pin-' + kind + '"><span>' + emoji + '</span></div>',
      iconSize: [28, 28],
      iconAnchor: [14, kind === 'driver' ? 14 : 28],
      popupAnchor: [0, kind === 'driver' ? -14 : -28],
    });
  }
  const ICON_PICKUP = () => pinIcon('pickup', '🟢');
  const ICON_DROPOFF = () => pinIcon('dropoff', '🔴');
  const ICON_DRIVER = () => pinIcon('driver', '🛵');

  // ─── Notification sound (Web Audio, no file needed) ─────────────────────────
  function playBeep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.connect(g); g.connect(ctx.destination);
      o.type = 'sine'; o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
      o.start(); o.stop(ctx.currentTime + 0.4);
    } catch (e) { /* ignore */ }
  }

  // ─── SOS Alert Sound (urgent siren-like) ────────────────────────────────────
  function playSOSSound() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      // Play 3 alternating tones like a siren
      for (let i = 0; i < 3; i++) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.connect(g); g.connect(ctx.destination);
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(800, ctx.currentTime + i * 0.4);
        o.frequency.linearRampToValueAtTime(400, ctx.currentTime + i * 0.4 + 0.2);
        o.frequency.linearRampToValueAtTime(800, ctx.currentTime + i * 0.4 + 0.4);
        g.gain.setValueAtTime(0.3, ctx.currentTime + i * 0.4);
        g.gain.setValueAtTime(0, ctx.currentTime + i * 0.4 + 0.4);
        o.start(ctx.currentTime + i * 0.4);
        o.stop(ctx.currentTime + i * 0.4 + 0.4);
      }
    } catch (e) {}
  }

  // ─── SOS Alert Modal ────────────────────────────────────────────────────────
  function showSOSAlert(data) {
    // Remove previous SOS modal if exists
    var prev = document.getElementById('sos-alert-modal');
    if (prev) prev.remove();

    var overlay = document.createElement('div');
    overlay.id = 'sos-alert-modal';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:rgba(239,68,68,0.15);backdrop-filter:blur(4px);animation:pulse 1s infinite;';
    overlay.innerHTML =
      '<div style="background:var(--panel);border:2px solid #ef4444;border-radius:16px;padding:1.5rem;max-width:360px;width:90%;text-align:center;box-shadow:0 0 40px rgba(239,68,68,0.4);">' +
        '<div style="font-size:3rem;margin-bottom:0.5rem;">🚨</div>' +
        '<h2 style="color:#ef4444;margin:0 0 0.5rem;font-size:1.3rem;">SOS — Emergencia</h2>' +
        '<p style="font-size:1rem;margin:0 0 0.3rem;"><strong>' + escapeHtml(data.name || 'Repartidor') + '</strong></p>' +
        '<p style="color:var(--text-muted);font-size:0.85rem;margin:0 0 1rem;">necesita ayuda urgente</p>' +
        (data.lat && data.lng ? '<p style="font-size:0.75rem;color:var(--text-muted);margin:0 0 0.5rem;">📍 ' + Number(data.lat).toFixed(5) + ', ' + Number(data.lng).toFixed(5) + '</p>' : '') +
        '<p style="font-size:0.75rem;color:var(--text-muted);margin:0 0 1rem;">' + new Date(data.timestamp || Date.now()).toLocaleTimeString('es-CO') + '</p>' +
        '<div style="display:flex;gap:0.5rem;justify-content:center;">' +
          (data.lat && data.lng ? '<a href="https://www.google.com/maps?q=' + data.lat + ',' + data.lng + '" target="_blank" rel="noopener" class="btn btn-primary" style="font-size:0.85rem;">🗺️ Ver en Google Maps</a>' : '') +
          '<button id="sos-dismiss" class="btn btn-outline" style="font-size:0.85rem;">Entendido</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);
    document.getElementById('sos-dismiss').addEventListener('click', function () { overlay.remove(); });
    // Auto-dismiss after 2 minutes
    setTimeout(function () { if (overlay.parentNode) overlay.remove(); }, 120000);
  }

  // ─── Theme toggle ───────────────────────────────────────────────────────────
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
    const btn = document.getElementById('btn-theme');
    if (btn) btn.textContent = theme === 'light' ? '☀️' : '🌙';
  }
  (function initTheme() {
    applyTheme(localStorage.getItem('theme') || 'dark');
    document.addEventListener('click', (e) => {
      if (e.target && e.target.id === 'btn-theme') {
        const cur = document.documentElement.getAttribute('data-theme');
        applyTheme(cur === 'light' ? 'dark' : 'light');
      }
    });
  })();

  // ─── DOM References ─────────────────────────────────────────────────────────
  const loginScreen = document.getElementById('login-screen');
  const app = document.getElementById('app');
  const loginForm = document.getElementById('login-form');
  const loginError = document.getElementById('login-error');
  const userName = document.getElementById('user-name');
  const btnLogout = document.getElementById('btn-logout');
  const toastContainer = document.getElementById('toast-container');
  const ghostWelcome = document.getElementById('ghost-welcome');

  // Monitoring assistant
  const btnAiAssistant = document.getElementById('btn-ai-assistant');
  const aiAssistant = document.getElementById('ai-assistant');
  const aiBackdrop = document.getElementById('ai-assistant-backdrop');
  const btnCloseAi = document.getElementById('btn-close-ai');
  const aiForm = document.getElementById('ai-assistant-form');
  const aiQuestion = document.getElementById('ai-question');
  const aiAnswer = document.getElementById('ai-answer');
  const btnAskAi = document.getElementById('btn-ask-ai');
  let aiRequestController = null;
  let aiRequestSequence = 0;
  let aiPreviousFocus = null;

  // Views
  const viewPedidos = document.getElementById('view-pedidos');
  const viewRepartidores = document.getElementById('view-repartidores');
  const viewReportes = document.getElementById('view-reportes');

  // Stats
  const statActive = document.getElementById('stat-active');
  const statDrivers = document.getElementById('stat-drivers');
  const statDeliveries = document.getElementById('stat-deliveries');
  const statRevenue = document.getElementById('stat-revenue');

  // Orders
  const ordersList = document.getElementById('orders-list');
  const btnNewOrder = document.getElementById('btn-new-order');
  const modalNewOrder = document.getElementById('modal-new-order');
  const formNewOrder = document.getElementById('form-new-order');
  const btnCancelOrderForm = document.getElementById('btn-cancel-order-form');

  // Drivers
  const driversGrid = document.getElementById('drivers-grid');
  const btnNewDriver = document.getElementById('btn-new-driver');
  const modalNewDriver = document.getElementById('modal-new-driver');
  const formNewDriver = document.getElementById('form-new-driver');
  const btnCancelDriverForm = document.getElementById('btn-cancel-driver-form');

  // Assign modal
  const modalAssign = document.getElementById('modal-assign-driver');
  const assignSelect = document.getElementById('assign-driver-select');
  const btnCancelAssign = document.getElementById('btn-cancel-assign');
  const btnConfirmAssign = document.getElementById('btn-confirm-assign');

  // Reports
  const btnExportCsv = document.getElementById('btn-export-csv');
  const btnExportPdf = document.getElementById('btn-export-pdf');
  const btnLoadSummary = document.getElementById('btn-load-summary');
  const reportsSummary = document.getElementById('reports-summary');
  const reportFrom = document.getElementById('report-from');
  const reportTo = document.getElementById('report-to');

  // Route polyline state
  let currentRoutePolyline = null;

  // ─── Helpers ────────────────────────────────────────────────────────────────

  function apiHeaders() {
    return {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + token,
    };
  }

  async function apiFetch(url, opts = {}) {
    opts.headers = { ...apiHeaders(), ...opts.headers };
    const res = await fetch(url, opts);
    if (res.status === 401) {
      logout();
      throw new Error('No autorizado');
    }
    return res;
  }

  function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = 'toast ' + type;
    toast.textContent = message;
    toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 4000);
  }

  // ─── Ghost Welcome ──────────────────────────────────────────────────────────

  let ghostTimeout = null;

  function showGhostWelcome() {
    if (!ghostWelcome) return;
    clearTimeout(ghostTimeout);
    ghostWelcome.classList.remove('hidden', 'leaving');
    ghostWelcome.style.animation = 'none';
    void ghostWelcome.offsetWidth;
    ghostWelcome.style.animation = '';

    const dismiss = () => {
      ghostWelcome.classList.add('leaving');
      setTimeout(() => ghostWelcome.classList.add('hidden'), 400);
    };

    ghostWelcome.onclick = dismiss;
    ghostTimeout = setTimeout(dismiss, 5000);
  }

  function statusLabel(status) {
    const labels = {
      pending: 'Pendiente',
      assigned: 'Asignado',
      picked_up: 'Recogido',
      on_the_way: 'En Camino',
      delivered: 'Entregado',
      cancelled: 'Cancelado',
    };
    return labels[status] || status;
  }

  function formatTime(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    return d.toLocaleString('es-CO', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' });
  }

