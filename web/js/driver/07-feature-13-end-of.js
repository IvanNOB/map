  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 13: END-OF-DAY SUMMARY
  // At 9PM (21:00) show a modal with today's stats if not already shown today
  // ═══════════════════════════════════════════════════════════════════════════════
  function scheduleEndOfDaySummary() {
    // Check every 60 seconds if it's 21:xx and hasn't shown yet today
    setInterval(function () {
      var now = new Date();
      if (now.getHours() !== 21) return;
      var dateKey = 'eod_shown_' + now.toISOString().slice(0, 10);
      if (localStorage.getItem(dateKey)) return;

      // Show the end-of-day modal
      localStorage.setItem(dateKey, 'true');
      showEndOfDaySummary();
    }, 60000);
  }

  async function showEndOfDaySummary() {
    var today = new Date().toISOString().slice(0, 10);
    var earning = '0';
    var deliveries = 0;
    var hoursOnline = 'N/A';

    try {
      var res = await fetch('/api/reports/my-earnings?from=' + today + '&to=' + today, { headers: apiHeaders() });
      if (res.ok) {
        var data = await res.json();
        earning = Number(data.earning || 0).toLocaleString();
        deliveries = data.deliveries || 0;
        hoursOnline = data.hours_online ? data.hours_online.toFixed(1) + 'h' : 'N/A';
      }
    } catch (e) {}

    // Create modal overlay
    var overlay = document.createElement('div');
    overlay.id = 'eod-modal';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.7);backdrop-filter:blur(4px);';
    overlay.innerHTML =
      '<div style="background:var(--panel);border:1px solid var(--border);border-radius:16px;padding:1.5rem;max-width:320px;width:90%;text-align:center;">' +
        '<h3 style="margin:0 0 0.8rem;color:var(--gold);">🌙 Resumen del Dia</h3>' +
        '<div style="display:flex;gap:0.6rem;margin-bottom:1rem;">' +
          '<div style="flex:1;padding:0.8rem;background:var(--bg-alt);border-radius:10px;"><div style="font-size:1.2rem;font-weight:700;color:var(--gold);">$' + earning + '</div><div style="font-size:0.65rem;color:var(--text-muted);">Ganancias</div></div>' +
          '<div style="flex:1;padding:0.8rem;background:var(--bg-alt);border-radius:10px;"><div style="font-size:1.2rem;font-weight:700;color:var(--success);">' + deliveries + '</div><div style="font-size:0.65rem;color:var(--text-muted);">Entregas</div></div>' +
          '<div style="flex:1;padding:0.8rem;background:var(--bg-alt);border-radius:10px;"><div style="font-size:1.2rem;font-weight:700;color:var(--primary);">' + hoursOnline + '</div><div style="font-size:0.65rem;color:var(--text-muted);">En linea</div></div>' +
        '</div>' +
        '<button id="eod-close" style="padding:0.6rem 1.5rem;border:none;border-radius:10px;background:var(--gold);color:#000;font-weight:700;font-size:0.9rem;cursor:pointer;">Cerrar</button>' +
      '</div>';
    document.body.appendChild(overlay);
    document.getElementById('eod-close').addEventListener('click', function () { overlay.remove(); });
  }


  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 14: FIRST-USE TUTORIAL
  // On first login show an overlay with 3 slides
  // ═══════════════════════════════════════════════════════════════════════════════
  function showTutorialIfNeeded() {
    if (localStorage.getItem('tutorial_done') === 'true') return;

    var slides = [
      { emoji: '📍', text: 'Activa tu GPS para que la central sepa donde estas en todo momento.' },
      { emoji: '👆', text: 'Desliza a la derecha sobre un pedido para cambiar su estado rapidamente.' },
      { emoji: '💬', text: 'Usa el Chat para comunicarte directamente con la central de despacho.' }
    ];
    var currentSlide = 0;

    var overlay = document.createElement('div');
    overlay.id = 'tutorial-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.85);backdrop-filter:blur(6px);';

    function renderSlide() {
      var s = slides[currentSlide];
      var isLast = currentSlide === slides.length - 1;
      overlay.innerHTML =
        '<div style="background:var(--panel);border:1px solid var(--border);border-radius:20px;padding:2rem 1.5rem;max-width:300px;width:85%;text-align:center;">' +
          '<div style="font-size:3rem;margin-bottom:0.8rem;">' + s.emoji + '</div>' +
          '<p style="color:var(--text);font-size:0.9rem;margin:0 0 1.5rem;line-height:1.4;">' + s.text + '</p>' +
          '<div style="display:flex;gap:0.6rem;justify-content:center;">' +
            '<button id="tut-skip" style="padding:0.5rem 1rem;border:1px solid var(--border);border-radius:10px;background:transparent;color:var(--text-muted);font-size:0.8rem;cursor:pointer;">Saltar</button>' +
            '<button id="tut-next" style="padding:0.5rem 1.2rem;border:none;border-radius:10px;background:var(--gold);color:#000;font-weight:700;font-size:0.8rem;cursor:pointer;">' + (isLast ? 'Empezar' : 'Siguiente →') + '</button>' +
          '</div>' +
          '<div style="margin-top:1rem;display:flex;gap:0.3rem;justify-content:center;">' +
            slides.map(function (_, i) {
              return '<span style="width:8px;height:8px;border-radius:50%;background:' + (i === currentSlide ? 'var(--gold)' : 'var(--border)') + ';"></span>';
            }).join('') +
          '</div>' +
        '</div>';

      overlay.querySelector('#tut-skip').addEventListener('click', closeTutorial);
      overlay.querySelector('#tut-next').addEventListener('click', function () {
        if (currentSlide < slides.length - 1) {
          currentSlide++;
          renderSlide();
        } else {
          closeTutorial();
        }
      });
    }

    function closeTutorial() {
      localStorage.setItem('tutorial_done', 'true');
      overlay.remove();
    }

    renderSlide();
    document.body.appendChild(overlay);
  }


  // ═══════════════════════════════════════════════════════════════════════════════
  // FEATURE 11: URGENT ORDER PULSING RED (CSS injection)
  // Inject CSS keyframes for order-urgent class
  // ═══════════════════════════════════════════════════════════════════════════════
  (function injectUrgentCSS() {
    var style = document.createElement('style');
    style.textContent =
      '@keyframes urgent-pulse { 0%,100% { background: transparent; } 50% { background: rgba(239,68,68,0.15); } }' +
      '.order-urgent { animation: urgent-pulse 1.5s infinite !important; border-left-color: #ef4444 !important; }';
    document.head.appendChild(style);
  })();

  // ═══════════════════════════════════════════════════════════════════════════════
  // AUTO-UPDATE: Verificar si hay nueva version de la APK
  // ═══════════════════════════════════════════════════════════════════════════════

  // La version instalada se guarda en localStorage del dispositivo.
  // Si no existe, asumimos v1.0.0 (la primera APK que se distribuyó).
  var APP_VERSION = localStorage.getItem('installed_apk_version') || '1.0.0';

  async function checkAppUpdate() {
    try {
      var res = await fetch('/apk/version.json?t=' + Date.now());
      if (!res.ok) return;
      var data = await res.json();

      // Comparar versiones
      if (isNewerVersion(data.version, APP_VERSION)) {
        showUpdateBanner(data);
      }
    } catch (e) {
      // Silently fail - no connection or server down
    }
  }

  function isNewerVersion(remote, local) {
    var r = remote.split('.').map(Number);
    var l = local.split('.').map(Number);
    for (var i = 0; i < 3; i++) {
      if ((r[i] || 0) > (l[i] || 0)) return true;
      if ((r[i] || 0) < (l[i] || 0)) return false;
    }
    return false;
  }

  function showUpdateBanner(data) {
    // No mostrar si ya se actualizó a esta version
    var installed = localStorage.getItem('installed_apk_version') || '1.0.0';
    if (!isNewerVersion(data.version, installed)) return;

    // Don't show if already dismissed this version (and not force)
    var dismissed = localStorage.getItem('update_dismissed_version');
    if (dismissed === data.version && !data.forceUpdate) return;

    // Si ya existe el banner, no duplicar
    if (document.getElementById('update-banner')) return;

    var banner = document.createElement('div');
    banner.id = 'update-banner';
    banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:linear-gradient(135deg,#d4af37,#b8942e);padding:0.8rem 1rem;display:flex;align-items:center;gap:0.7rem;box-shadow:0 4px 20px rgba(0,0,0,0.4);';
    
    var textDiv = document.createElement('div');
    textDiv.style.cssText = 'flex:1;';
    textDiv.innerHTML = '<div style="font-weight:800;font-size:0.9rem;color:#111;">Nueva version disponible (v' + data.version + ')</div>' +
      '<div style="font-size:0.75rem;color:#333;">' + (data.releaseNotes || 'Mejoras y correcciones') + '</div>';
    
    var btnUpdate = document.createElement('button');
    btnUpdate.textContent = 'Actualizar';
    btnUpdate.style.cssText = 'background:#111;color:#d4af37;border:none;border-radius:8px;padding:0.6rem 1rem;font-weight:700;font-size:0.82rem;cursor:pointer;white-space:nowrap;';
    btnUpdate.addEventListener('click', function() {
      // Guardar la nueva version como instalada
      localStorage.setItem('installed_apk_version', data.version);
      // Quitar el banner inmediatamente
      var b = document.getElementById('update-banner');
      if (b) b.remove();
      // Download the APK
      window.location.href = data.apkUrl || '/apk/repartidor.apk';
    });

    banner.appendChild(textDiv);
    banner.appendChild(btnUpdate);

    // Close button (if not force update)
    if (!data.forceUpdate) {
      var btnClose = document.createElement('button');
      btnClose.textContent = '✕';
      btnClose.style.cssText = 'background:none;border:none;color:#111;font-size:1.2rem;cursor:pointer;padding:0.2rem;';
      btnClose.addEventListener('click', function() {
        banner.remove();
        localStorage.setItem('update_dismissed_version', data.version);
      });
      banner.appendChild(btnClose);
    }

    document.body.prepend(banner);
  }

  // Check for update on load and every 6 hours
  checkAppUpdate();
  setInterval(checkAppUpdate, 6 * 60 * 60 * 1000);

  // ─── Init ──────────────────────────────────────────────────────────────────

  checkAuth();
})();
