  // ═══════════════════════════════════════════════════════════════════════════
  // FEATURE 4: BADGE ON TAB
  // When active orders > 0, show a gold badge on "Pedidos y Mapa" tab
  // ═══════════════════════════════════════════════════════════════════════════
  function initTabBadge() {
    waitForElement('#stat-active', function(statEl) {
      var tabBtn = document.querySelector('.tab-btn[data-tab="pedidos"]');
      if (!tabBtn) return;
      // Make tab button relative for positioning
      tabBtn.style.position = 'relative';

      var badge = document.createElement('span');
      badge.id = 'tab-badge-orders';
      badge.style.cssText = 'position:absolute;top:-4px;right:-4px;background:var(--gold, #d4af37);color:#000;' +
        'font-size:0.65rem;font-weight:bold;min-width:16px;height:16px;border-radius:50%;' +
        'display:none;align-items:center;justify-content:center;line-height:1;padding:0 3px;';
      tabBtn.appendChild(badge);

      var observer = new MutationObserver(function() {
        try {
          var val = parseInt(statEl.textContent, 10) || 0;
          if (val > 0) {
            badge.textContent = val;
            badge.style.display = 'flex';
          } else {
            badge.style.display = 'none';
          }
        } catch(e) {}
      });
      observer.observe(statEl, { childList: true, characterData: true, subtree: true });
    });
  }


  // ═══════════════════════════════════════════════════════════════════════════
  // FEATURE 5: ONLINE/OFFLINE INDICATOR ON CHAT CONTACTS
  // After contacts render, add green/gray dot based on driver online status
  // ═══════════════════════════════════════════════════════════════════════════
  function updateChatContactDots() {
    try {
      var contacts = document.querySelectorAll('#chat-contacts .chat-contact');
      if (!contacts.length) return;

      // Build set of online driver IDs
      var onlineIds = {};
      for (var i = 0; i < _drivers.length; i++) {
        var d = _drivers[i];
        var id = d._id || d.id;
        if (d.lat && d.lng && d.status !== 'offline') {
          onlineIds[id] = true;
        }
      }

      for (var j = 0; j < contacts.length; j++) {
        var contact = contacts[j];
        var driverId = contact.getAttribute('data-id') || contact.getAttribute('data-driver-id') || '';
        // Remove existing dot if any
        var existingDot = contact.querySelector('.enh-status-dot');
        if (existingDot) existingDot.remove();

        var dot = document.createElement('span');
        dot.className = 'enh-status-dot';
        var isOnline = onlineIds[driverId];
        dot.style.cssText = 'display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px;flex-shrink:0;' +
          'background:' + (isOnline ? '#22c55e' : '#6b7280') + ';';
        dot.title = isOnline ? 'En línea' : 'Desconectado';
        contact.insertBefore(dot, contact.firstChild);
      }
    } catch(e) {}
  }

  function initChatContactDots() {
    waitForElement('#chat-contacts', function(el) {
      var observer = new MutationObserver(function() {
        setTimeout(updateChatContactDots, 200);
      });
      observer.observe(el, { childList: true, subtree: true });
      // Initial run
      setTimeout(updateChatContactDots, 1000);
    });
    // Also update periodically since _drivers may update
    setInterval(updateChatContactDots, 5000);
  }


  // ═══════════════════════════════════════════════════════════════════════════
  // FEATURE 6: LIVE CLOCK
  // Prepend a live clock (HH:MM:SS) inside .navbar-right
  // ═══════════════════════════════════════════════════════════════════════════
  function initLiveClock() {
    waitForElement('.navbar-right', function(navRight) {
      if (document.getElementById('live-clock')) return;

      var clock = document.createElement('span');
      clock.id = 'live-clock';
      clock.style.cssText = 'font-size:0.8rem;color:var(--text-muted);font-family:monospace;margin-right:8px;';
      navRight.insertBefore(clock, navRight.firstChild);

      function tick() {
        var now = new Date();
        var h = String(now.getHours()).padStart(2, '0');
        var m = String(now.getMinutes()).padStart(2, '0');
        var s = String(now.getSeconds()).padStart(2, '0');
        clock.textContent = h + ':' + m + ':' + s;
      }
      tick();
      setInterval(tick, 1000);
    });
  }


  // ═══════════════════════════════════════════════════════════════════════════
  // FEATURE 7: DRIVERS SPLIT ONLINE/OFFLINE
  // After #drivers-grid renders, group cards into Online / Offline sections
  // ═══════════════════════════════════════════════════════════════════════════
  function splitDriversGrid() {
    try {
      var grid = document.getElementById('drivers-grid');
      if (!grid) return;
      var cards = grid.querySelectorAll('.driver-card');
      if (!cards.length) return;
      // Check if already split
      if (grid.querySelector('.enh-driver-section')) return;

      var onlineCards = [];
      var offlineCards = [];

      for (var i = 0; i < cards.length; i++) {
        var card = cards[i];
        // Detect online: look for a green status indicator or status text
        var statusDot = card.querySelector('.status-dot, .driver-status');
        var html = card.innerHTML.toLowerCase();
        var isOnline = false;
        if (statusDot) {
          var style = window.getComputedStyle(statusDot);
          isOnline = style.backgroundColor.indexOf('34, 197') !== -1 ||
                     style.backgroundColor.indexOf('22, 163') !== -1 ||
                     statusDot.classList.contains('online');
        }
        if (!isOnline && (html.indexOf('en línea') !== -1 || html.indexOf('online') !== -1)) {
          isOnline = true;
        }
        // Also check against _drivers data
        var cardId = card.getAttribute('data-id') || card.getAttribute('data-driver-id') || '';
        if (cardId) {
          for (var d = 0; d < _drivers.length; d++) {
            var drv = _drivers[d];
            if ((drv._id || drv.id) === cardId && drv.lat && drv.lng && drv.status !== 'offline') {
              isOnline = true;
              break;
            }
          }
        }
        if (isOnline) {
          onlineCards.push(card);
        } else {
          offlineCards.push(card);
        }
      }


      // Rebuild grid with sections
      grid.innerHTML = '';

      var onlineSection = document.createElement('div');
      onlineSection.className = 'enh-driver-section';
      onlineSection.innerHTML = '<h3 style="font-size:0.9rem;margin:0.5rem 0;color:var(--success, #22c55e);">' +
        '\uD83D\uDFE2 En l\u00EDnea (' + onlineCards.length + ')</h3>';
      var onlineGrid = document.createElement('div');
      onlineGrid.className = 'drivers-grid';
      onlineGrid.style.cssText = 'margin-bottom:1rem;';
      for (var k = 0; k < onlineCards.length; k++) {
        onlineGrid.appendChild(onlineCards[k]);
      }
      onlineSection.appendChild(onlineGrid);
      grid.appendChild(onlineSection);

      var offlineSection = document.createElement('div');
      offlineSection.className = 'enh-driver-section';
      offlineSection.innerHTML = '<h3 style="font-size:0.9rem;margin:0.5rem 0;color:var(--text-muted, #6b7280);">' +
        '\u26AB Offline (' + offlineCards.length + ')</h3>';
      var offlineGrid = document.createElement('div');
      offlineGrid.className = 'drivers-grid';
      for (var m = 0; m < offlineCards.length; m++) {
        offlineGrid.appendChild(offlineCards[m]);
      }
      offlineSection.appendChild(offlineGrid);
      grid.appendChild(offlineSection);
    } catch(e) {}
  }

  function initDriversSplit() {
    waitForElement('#drivers-grid', function(el) {
      var observer = new MutationObserver(function(mutations) {
        // Avoid re-triggering from our own changes
        for (var i = 0; i < mutations.length; i++) {
          if (mutations[i].target && mutations[i].target.classList &&
              mutations[i].target.classList.contains('enh-driver-section')) {
            return;
          }
        }
        setTimeout(splitDriversGrid, 300);
      });
      observer.observe(el, { childList: true });
    });
  }


  // ═══════════════════════════════════════════════════════════════════════════
  // FEATURE 8: SOS HISTORY IN ACTIVITY
  // Observe for SOS modal, save to history, display in Activity tab
  // ═══════════════════════════════════════════════════════════════════════════
  function initSOSHistory() {
    var bodyObserver = new MutationObserver(function(mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var added = mutations[i].addedNodes;
        for (var j = 0; j < added.length; j++) {
          var node = added[j];
          if (node.id === 'sos-alert-modal' || (node.nodeType === 1 && node.querySelector && node.querySelector('#sos-alert-modal'))) {
            // Extract SOS data from the modal content
            try {
              var modal = node.id === 'sos-alert-modal' ? node : node.querySelector('#sos-alert-modal');
              var nameEl = modal.querySelector('strong');
              var name = nameEl ? nameEl.textContent : 'Repartidor';
              var sosEntry = {
                name: name,
                time: new Date().toLocaleTimeString('es-CO'),
                date: new Date().toLocaleDateString('es-CO'),
                timestamp: Date.now()
              };
              _sosHistory.unshift(sosEntry);
              // Keep only last 50
              if (_sosHistory.length > 50) _sosHistory.pop();
              // If activity tab is visible, inject
              injectSOSInActivity();
            } catch(e) {}
          }
        }
      }
    });
    bodyObserver.observe(document.body, { childList: true, subtree: false });
  }

  function injectSOSInActivity() {
    try {
      var activityList = document.getElementById('activity-list');
      if (!activityList) return;
      // Remove previous SOS entries
      var prev = activityList.querySelectorAll('.enh-sos-entry');
      for (var i = 0; i < prev.length; i++) prev[i].remove();
      // Prepend SOS entries
      for (var j = _sosHistory.length - 1; j >= 0; j--) {
        var entry = _sosHistory[j];
        var div = document.createElement('div');
        div.className = 'activity-item enh-sos-entry';
        div.style.cssText = 'border-left:3px solid #ef4444;background:rgba(239,68,68,0.08);';
        div.innerHTML = '<span style="color:#ef4444;font-weight:bold;">\uD83D\uDEA8 SOS</span> ' +
          '<strong>' + escapeHtmlSafe(entry.name) + '</strong> — ' +
          '<span style="color:var(--text-muted);">' + entry.time + ' ' + entry.date + '</span>';
        activityList.insertBefore(div, activityList.firstChild);
      }
    } catch(e) {}
  }

