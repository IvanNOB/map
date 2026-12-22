  async function rejectSuggestion(orderId, card) {
    try {
      const token = localStorage.getItem('token');
      await fetch('/api/ghosty/dispatch/reject', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ order_id: orderId }),
      });
    } catch {}
    card.innerHTML = '<div class="ghosty-suggest-done">↩️ Asignación manual</div>';
    setTimeout(() => { card.remove(); if (ghostySuggestions.children.length === 0) ghostySuggestions.classList.add('hidden'); }, 3000);
  }

  // ─── Helpers ────────────────────────────────────────────────────────────────

  function setStatus(text, state) {
    if (!ghostyStatus) return;
    ghostyStatus.textContent = text;
    ghostyStatus.className = 'ghosty-voice-status ' + state;
  }

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  function playGhostyAlert() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(1100, ctx.currentTime + 0.1);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.2);
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.4);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.4);
    } catch {}
  }

  // ─── Close panel ────────────────────────────────────────────────────────────

  function closePanel() {
    if (recognition && isListening) recognition.stop();
    ghostyPanel.classList.add('hidden');
  }

  // ─── Bind events ───────────────────────────────────────────────────────────

  btnGhostyVoice.addEventListener('click', () => {
    ghostyPanel.classList.remove('hidden'); document.getElementById('ghosty-text').focus();
  });
  document.getElementById('ghosty-mic').onclick=toggleListening;
  document.getElementById('ghosty-command').onsubmit=e=>{
    e.preventDefault();const field=document.getElementById('ghosty-text');
    processVoiceCommand(field.value.trim());
  };
  if (btnGhostyClose) btnGhostyClose.addEventListener('click', closePanel);

  // Keyboard shortcut: Ctrl+Shift+G to toggle Ghosty voice
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && e.key === 'G') {
      e.preventDefault();
      if (ghostyPanel.classList.contains('hidden')) {
        ghostyPanel.classList.remove('hidden');
      }
      toggleListening();
    }
  });

  // ─── Socket.IO integration ─────────────────────────────────────────────────
  // Wait for the global socket to be available (dispatcher.js creates it)

  function bindSocket() {
    if (window._ghostySocketBound) return;
    const checkSocket = setInterval(() => {
      if (typeof io !== 'undefined' && window._appSocket) {
        clearInterval(checkSocket);
        window._appSocket.on('ghosty:suggest', handleGhostySuggestion);
        window._appSocket.on('ghosty:confirmed', (data) => {
          // Remove card if still showing
          const card = ghostySuggestions?.querySelector('[data-order-id="' + data.order_id + '"]');
          if (card) card.remove();
        });
        window._ghostySocketBound = true;
      }
    }, 1000);
    // Stop checking after 30 seconds
    setTimeout(() => clearInterval(checkSocket), 30000);
  }

  bindSocket();
})();
