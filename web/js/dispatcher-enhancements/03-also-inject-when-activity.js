  // Also inject when Activity tab is clicked
  function hookActivityTab() {
    document.addEventListener('click', function(e) {
      if (e.target && e.target.classList && e.target.classList.contains('tab-btn') &&
          e.target.getAttribute('data-tab') === 'actividad') {
        setTimeout(injectSOSInActivity, 500);
      }
    });
  }


  // ═══════════════════════════════════════════════════════════════════════════
  // FEATURE 9: STATS FLASH ANIMATION
  // When .mini-val content changes, flash gold briefly
  // ═══════════════════════════════════════════════════════════════════════════
  function initStatsFlash() {
    // Inject the CSS keyframe
    var style = document.createElement('style');
    style.id = 'enh-flash-style';
    style.textContent =
      '@keyframes enh-flash-gold { 0% { background: var(--gold, #d4af37); color: #000; } 100% { background: transparent; color: inherit; } }' +
      '.enh-flash { animation: enh-flash-gold 1s ease-out; border-radius: 4px; }' +
      '@keyframes enh-route-dash { to { stroke-dashoffset: -20; } }' +
      '.route-line-animated { animation: enh-route-dash 1s linear infinite; }';
    document.head.appendChild(style);

    // Observe each .mini-val
    var statEls = document.querySelectorAll('.mini-val');
    for (var i = 0; i < statEls.length; i++) {
      (function(el) {
        var lastVal = el.textContent;
        var obs = new MutationObserver(function() {
          var newVal = el.textContent;
          if (newVal !== lastVal) {
            lastVal = newVal;
            el.classList.remove('enh-flash');
            // Force reflow
            void el.offsetWidth;
            el.classList.add('enh-flash');
            setTimeout(function() {
              el.classList.remove('enh-flash');
            }, 1000);
          }
        });
        obs.observe(el, { childList: true, characterData: true, subtree: true });
      })(statEls[i]);
    }
  }


  // ═══════════════════════════════════════════════════════════════════════════
  // FEATURE 10: BROADCAST MESSAGE
  // Add button next to "Aviso" to send a broadcast message to all drivers
  // ═══════════════════════════════════════════════════════════════════════════
  function initBroadcast() {
    waitForElement('#btn-notify', function(notifyBtn) {
      if (document.getElementById('btn-broadcast')) return;

      var btn = document.createElement('button');
      btn.id = 'btn-broadcast';
      btn.className = 'btn btn-outline btn-sm';
      btn.title = 'Enviar mensaje a todos los repartidores';
      btn.textContent = '\uD83D\uDCE2 Broadcast';
      btn.style.cssText = 'margin-left:4px;';
      notifyBtn.parentNode.insertBefore(btn, notifyBtn.nextSibling);

      btn.addEventListener('click', function() {
        showBroadcastModal();
      });
    });
  }

  function showBroadcastModal() {
    // Remove previous if exists
    var prev = document.getElementById('enh-broadcast-modal');
    if (prev) prev.remove();

    var overlay = document.createElement('div');
    overlay.id = 'enh-broadcast-modal';
    overlay.className = 'modal-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9998;display:flex;align-items:center;' +
      'justify-content:center;background:rgba(0,0,0,0.5);backdrop-filter:blur(2px);';
    overlay.innerHTML =
      '<div class="modal" style="max-width:400px;padding:1.5rem;">' +
        '<h2 style="font-size:1.1rem;margin:0 0 1rem;">\uD83D\uDCE2 Mensaje Broadcast</h2>' +
        '<p style="color:var(--text-muted);font-size:0.83rem;margin-bottom:0.8rem;">Este mensaje se enviará a todos los repartidores conectados.</p>' +
        '<div class="form-group">' +
          '<label>Mensaje</label>' +
          '<textarea id="broadcast-text" rows="3" placeholder="Escribe tu mensaje..." style="width:100%;resize:vertical;"></textarea>' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button type="button" class="btn btn-outline" id="broadcast-cancel">Cancelar</button>' +
          '<button type="button" class="btn btn-primary" id="broadcast-send">\uD83D\uDCE8 Enviar</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);


    document.getElementById('broadcast-cancel').addEventListener('click', function() {
      overlay.remove();
    });
    overlay.addEventListener('click', function(e) {
      if (e.target === overlay) overlay.remove();
    });

    document.getElementById('broadcast-send').addEventListener('click', function() {
      var text = document.getElementById('broadcast-text').value.trim();
      if (!text) return;
      sendBroadcast(text);
      overlay.remove();
    });

    // Focus textarea
    setTimeout(function() {
      var ta = document.getElementById('broadcast-text');
      if (ta) ta.focus();
    }, 100);
  }

  function sendBroadcast(message) {
    try {
      var token = localStorage.getItem('token') || '';
      if (!token) return;
      fetch('/api/chat/broadcast', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + token
        },
        body: JSON.stringify({ message: message })
      }).then(function(res) {
        if (res.ok) {
          showEnhToast('\u2705 Broadcast enviado', 'success');
        } else {
          // Fallback: try to use socket emit if available
          showEnhToast('\u26A0\uFE0F No se pudo enviar el broadcast', 'error');
        }
      }).catch(function() {
        showEnhToast('\u26A0\uFE0F Error de conexión', 'error');
      });
    } catch(e) {}
  }


  // ═══════════════════════════════════════════════════════════════════════════
  // UTILITY: Simple toast (uses existing toast container if available)
  // ═══════════════════════════════════════════════════════════════════════════
  function showEnhToast(message, type) {
    try {
      var container = document.getElementById('toast-container');
      if (!container) return;
      var toast = document.createElement('div');
      toast.className = 'toast ' + (type || 'info');
      toast.textContent = message;
      container.appendChild(toast);
      setTimeout(function() {
        if (toast.parentNode) toast.remove();
      }, 4000);
    } catch(e) {}
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // UTILITY: Safe HTML escape
  // ═══════════════════════════════════════════════════════════════════════════
  function escapeHtmlSafe(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // INITIALIZATION — Start all features when DOM is ready
  // ═══════════════════════════════════════════════════════════════════════════
  function initAll() {
    initQuickReplies();      // Feature 3
    initTabBadge();          // Feature 4
    initChatContactDots();   // Feature 5
    initLiveClock();         // Feature 6
    initDriversSplit();      // Feature 7
    initSOSHistory();        // Feature 8
    hookActivityTab();       // Feature 8 (tab hook)
    initBroadcast();         // Feature 10
    // Feature 9 needs mini-val elements to exist
    waitForElement('.mini-val', function() {
      initStatsFlash();      // Feature 9
    });
    // Features 1 & 2 are auto-triggered via fetch interception and intervals
  }

  // Start when DOM ready or immediately if already loaded
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAll);
  } else {
    // Small delay to ensure dispatcher.js has finished its initialization
    setTimeout(initAll, 500);
  }

})();
