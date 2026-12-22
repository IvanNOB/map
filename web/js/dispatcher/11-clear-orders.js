  // ─── Clear orders ───────────────────────────────────────────────────────────
  const btnClearOrders = document.getElementById('btn-clear-orders');
  const modalClear = document.getElementById('modal-clear');
  if (btnClearOrders && modalClear) {
    btnClearOrders.addEventListener('click', () => {
      modalClear.classList.remove('hidden');
      renderClearOrdersList();
    });
    document.getElementById('btn-cancel-clear').addEventListener('click', () => modalClear.classList.add('hidden'));
    modalClear.querySelectorAll('[data-clear]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const which = btn.dataset.clear;
        const labels = { delivered: 'entregados', cancelled: 'cancelados', old: 'de dias anteriores', all: 'TODOS los' };
        if (!confirm(`¿Eliminar ${labels[which]} pedidos de forma permanente?`)) return;
        try {
          const res = await apiFetch('/api/orders/clear', { method: 'POST', body: JSON.stringify({ which }) });
          const data = await res.json();
          if (res.ok) {
            showToast(`${data.deleted} pedido(s) eliminado(s)`, 'success');
            modalClear.classList.add('hidden');
            loadOrders();
            loadStats();
            if (map) renderOrderPins();
          } else {
            showToast(data.error || 'Error al limpiar', 'error');
          }
        } catch { showToast('Error de conexion', 'error'); }
      });
    });

    // Individual order selection
    const btnDeleteSelected = document.getElementById('btn-delete-selected');
    if (btnDeleteSelected) {
      btnDeleteSelected.addEventListener('click', async () => {
        const checkboxes = modalClear.querySelectorAll('.clear-order-check:checked');
        if (checkboxes.length === 0) { showToast('Selecciona al menos un pedido', 'warning'); return; }
        if (!confirm('¿Eliminar ' + checkboxes.length + ' pedido(s) seleccionados?')) return;
        const ids = Array.from(checkboxes).map(cb => cb.value);
        try {
          const res = await apiFetch('/api/orders/clear-selected', {
            method: 'POST',
            body: JSON.stringify({ ids })
          });
          if (res.ok) {
            const data = await res.json();
            showToast(data.deleted + ' pedido(s) eliminado(s)', 'success');
            modalClear.classList.add('hidden');
            loadOrders();
            loadStats();
            if (map) renderOrderPins();
          } else {
            showToast('Error al eliminar', 'error');
          }
        } catch { showToast('Error de conexion', 'error'); }
      });
    }
  }

  function renderClearOrdersList() {
    const box = document.getElementById('clear-orders-list');
    const btnDel = document.getElementById('btn-delete-selected');
    if (!box) return;
    if (orders.length === 0) {
      box.innerHTML = '<p style="color:var(--text-muted);font-size:0.8rem;">No hay pedidos</p>';
      if (btnDel) btnDel.style.display = 'none';
      return;
    }
    box.innerHTML = orders.slice(0, 50).map(o => {
      const statusLabel = { pending:'Pendiente', assigned:'Asignado', picked_up:'Recogido', on_the_way:'En camino', delivered:'Entregado', cancelled:'Cancelado' };
      return '<label style="display:flex;align-items:center;gap:0.5rem;padding:0.4rem 0.5rem;border-radius:6px;border:1px solid var(--border);cursor:pointer;font-size:0.8rem;">' +
        '<input type="checkbox" class="clear-order-check" value="' + o.id + '" style="width:16px;height:16px;accent-color:#d4af37;">' +
        '<span style="color:#f0c75e;font-weight:700;min-width:75px;">' + escapeHtml(o.code) + '</span>' +
        '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escapeHtml(o.customer_name || '') + '</span>' +
        '<span class="badge badge-' + o.status + '" style="font-size:0.6rem;">' + (statusLabel[o.status] || o.status) + '</span>' +
      '</label>';
    }).join('');

    // Show/hide delete button based on selection
    box.addEventListener('change', () => {
      const checked = box.querySelectorAll('.clear-order-check:checked');
      if (btnDel) btnDel.style.display = checked.length > 0 ? 'block' : 'none';
      if (btnDel && checked.length > 0) btnDel.textContent = '🗑️ Eliminar ' + checked.length + ' seleccionado(s)';
    });
  }

  // ─── Customer name suggestions (solo lista de nombres, sin autollenado) ─────
  let customersCache = [];
  async function loadCustomers() {
    try {
      const res = await apiFetch('/api/customers');
      if (!res.ok) return;
      customersCache = await res.json();
      const dl = document.getElementById('customers-list');
      if (dl) {
        dl.innerHTML = customersCache.map((c) =>
          '<option value="' + escapeHtml(c.name) + '"></option>'
        ).join('');
      }
    } catch {}
  }

  document.getElementById('btn-reset-pins').addEventListener('click', resetPicker);
  document.getElementById('btn-geocode').addEventListener('click', async () => {
    const pAddr = document.getElementById('pickup_address').value.trim();
    const dAddr = document.getElementById('dropoff_address').value.trim();
    showToast('Buscando direcciones...', 'info');
    const p = await geocode(pAddr);
    const d = await geocode(dAddr);
    if (p) placePickerMarker('pickup', p.lat, p.lng);
    if (d) placePickerMarker('dropoff', d.lat, d.lng);
    if (p || d) {
      const pts = [];
      if (p) pts.push([p.lat, p.lng]);
      if (d) pts.push([d.lat, d.lng]);
      pickerMap.fitBounds(pts, { padding: [40, 40], maxZoom: 15 });
      pickerStep = (p && d) ? 'pickup' : (p ? 'dropoff' : 'pickup');
    } else {
      showToast('No se encontraron las direcciones', 'warning');
    }
  });

  // ─── Importar datos desde mensaje de WhatsApp (admin) ────────────────────────

  function parseOrderMessage(text) {
    const res = { name: '', phone: '', address: '', items: '', payment: '', amount: '', notes: '' };
    if (!text) return res;
    const lines = text.split(/\n+/).map(l => l.trim()).filter(Boolean);
    
    // Detectar teléfono en cualquier parte del texto
    const phoneMatch = text.match(/(\+?\d[\d\s().-]{6,}\d)/);
    if (phoneMatch) res.phone = phoneMatch[1].replace(/[^\d+]/g, '');

    // Detectar si ya está pago
    if (/(ya\s*(est[aá])?\s*pago|pago\s*(anticipado|hecho|realizado)|transferencia\s*(hecha|realizada)|ya\s*pag[oó]|ya\s*cancel[oó])/i.test(text)) {
      res.payment = 'card';
    }

    // Detectar notas como "avisó apenas esté listo", "llamar antes", etc.
    const notePatterns = /(avis[oó]\s*apenas|llamar\s*antes|tocar\s*el\s*timbre|dejar\s*en\s*porter[ií]a|no\s*tiene\s*cambio|sin\s*cebolla|extra\s*salsa|urgente|r[aá]pido|por\s*favor)/i;

    // Etiquetas comunes en mensajes de clientes colombianos
    const labels = {
      name: /^(a\s*nombre\s*(de)?|nombre|cliente|name|para)\s*[:\-]\s*(.+)/i,
      phone: /^(n[uú]mero\s*(de\s*)?tel[eé]fono|tel[eé]fono|tel|cel(ular)?|whatsapp|wa|n[uú]mero|numero|contacto)\s*[:\-]\s*(.+)/i,
      address: /^(direcci[oó]n|direccion|dir|domicilio|barrio|entrega|destino|env[ií]o|entregar\s*en|llevar\s*a)\s*[:\-]\s*(.+)/i,
      items: /^(pedido|orden|productos?|art[ií]culos?|items?|llevar|enviar|descripci[oó]n|detalle)\s*[:\-]\s*(.+)/i,
      payment: /^(m[eé]todo\s*(de\s*)?pago|pago|forma\s*(de\s*)?pago|pagar\s*con)\s*[:\-]\s*(.+)/i,
      amount: /^(valor|monto|total|precio|costo)\s*[:\-]\s*(.+)/i,
    };

    const remaining = [];
    const noteLines = [];
    lines.forEach(line => {
      if (/^(reenviado|importante|anexar|siguientes datos)/i.test(line)) return;
      // Ignorar líneas que solo dicen "Domicilio" o similar
      if (/^domicilio\.?$/i.test(line)) return;
      // Detectar "ya está pago" como payment
      if (/(ya\s*(est[aá])?\s*pago|pago\s*anticipado)/i.test(line)) { res.payment = 'card'; return; }
      // Detectar notas
      if (notePatterns.test(line)) { noteLines.push(line); return; }

      let matched = false;
      for (const key in labels) {
        const m = line.match(labels[key]);
        if (m) {
          const val = m[m.length - 1].trim();
          if (key === 'phone') res.phone = val.replace(/[^\d+]/g, '');
          else if (key === 'payment') {
            res.payment = /(bancolombia|nequi|daviplata|transferencia|pse|banco|consignaci|pago|card)/i.test(val) ? 'card' : 'cash';
          }
          else if (key === 'amount') res.amount = val.replace(/[^\d.,]/g, '');
          else if (!res[key]) res[key] = val;
          matched = true; break;
        }
      }
      if (!matched) remaining.push(line);
    });

    // Notas
    if (noteLines.length) res.notes = noteLines.join('. ');

    const addrKw = /(calle|cra|carrera|av\b|avenida|diagonal|transversal|\bkr\b|\bcl\b|#|barrio|conjunto|edificio|manzana|casa|apto|vereda|sector)/i;
    const isPhoneLine = l => l.replace(/[^\d]/g, '').length >= 7 && /^[\d\s+().-]+$/.test(l);
    if (!res.address) {
      const a = remaining.find(l => addrKw.test(l) && !isPhoneLine(l));
      if (a) res.address = a;
    }
    // Detectar nombre: línea con solo letras, 1-4 palabras, no es teléfono ni dirección
    if (!res.name) {
      const c = remaining.find(l => l !== res.address && /^[a-záéíóúñA-ZÁÉÍÓÚÑ\s.]+$/i.test(l) && !/\d{4,}/.test(l) && !isPhoneLine(l) && l.split(/\s+/).length <= 5 && l.length > 2);
      if (c) res.name = c.replace(/\.$/, '');
    }
    if (!res.items) {
      const left = remaining.filter(l => l !== res.address && l !== res.name && !isPhoneLine(l) && l.length > 3);
      if (left.length) res.items = left.join(', ');
    }
    return res;
  }

  function applyParsedOrder(text) {
    const p = parseOrderMessage(text);
    if (p.name) document.getElementById('customer_name').value = p.name;
    if (p.phone) document.getElementById('customer_phone').value = p.phone;
    if (p.address) document.getElementById('dropoff_address').value = p.address;
    const itemsField = formNewOrder.querySelector('[name="items"]');
    if (p.items && itemsField) itemsField.value = p.items;
    const notesField = formNewOrder.querySelector('[name="notes"]');
    if (p.notes && notesField) notesField.value = p.notes;
    if (p.payment) {
      const paySelect = formNewOrder.querySelector('[name="payment_method"]');
      if (paySelect) paySelect.value = p.payment === 'card' ? 'card' : 'cash';
    }
    if (p.amount) {
      const amountField = formNewOrder.querySelector('[name="amount"]');
      if (amountField) amountField.value = parseFloat(p.amount.replace(/,/g, '')) || 0;
    }
    const got = [p.name, p.phone, p.address, p.items, p.payment, p.amount, p.notes].filter(Boolean).length;
    if (got) revealAllOrderSteps();
    showToast(got ? '✅ ' + got + ' datos importados. Revisa y crea el pedido.' : 'No se reconocieron datos, llénalos manual.', got ? 'success' : 'warning');
  }

  const btnPasteOrder = document.getElementById('btn-paste-order');
  const btnParseOrder = document.getElementById('btn-parse-order');
  const orderImport = document.getElementById('order-import');

  if (btnPasteOrder) {
    btnPasteOrder.addEventListener('click', async () => {
      try {
        const txt = await navigator.clipboard.readText();
        if (orderImport) orderImport.value = txt;
        applyParsedOrder(txt);
      } catch (e) {
        showToast('No se pudo leer el portapapeles. Pega el texto manualmente.', 'warning');
      }
    });
  }
  if (btnParseOrder) {
    btnParseOrder.addEventListener('click', () => {
      if (orderImport) applyParsedOrder(orderImport.value);
    });
  }

