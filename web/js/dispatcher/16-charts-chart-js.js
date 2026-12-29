  let reportRequest = 0;
  btnLoadSummary.addEventListener('click', async () => {
    const request = ++reportRequest, query = reportParams().toString();
    reportsSummary.classList.add('hidden');
    document.getElementById('report-zones').textContent='';
    document.getElementById('reports-charts').classList.add('hidden');
    const comparison = document.getElementById('period-comparison');
    comparison.textContent = 'Cargando reporte…';
    try {
      const res = await apiFetch('/api/reports/summary?' + query);
      if (request !== reportRequest) return;
      if (res.ok) {
        const data = await res.json();
        if (request !== reportRequest) return;
        comparison.textContent = data.previous ? 'Período anterior · ' + data.previous.orders + ' pedidos · $' +
          Number(data.previous.fees).toLocaleString('es-CO') + ' en tarifas de entrega' : '';
        document.getElementById('summary-total-orders').textContent = data.total_orders || 0;
        document.getElementById('summary-total-revenue').textContent = '$' + (data.total_revenue || 0).toLocaleString();
        document.getElementById('summary-avg-time').textContent = data.avg_delivery_minutes == null ? '—' : Math.round(data.avg_delivery_minutes);
        const byStatus = data.orders_by_status || {};
        document.getElementById('summary-delivered').textContent = byStatus.delivered || 0;
        document.getElementById('summary-cancelled').textContent = byStatus.cancelled || 0;
        document.getElementById('summary-pending').textContent = byStatus.pending || 0;
        reportsSummary.classList.remove('hidden');
        renderCharts(data,query,request);
      } else {
        comparison.textContent = 'No se pudo cargar el reporte. Revisa el rango de fechas.';
      }
    } catch {
      showToast('Error de conexion', 'error');
    }
  });

  // ─── Charts (Chart.js) ──────────────────────────────────────────────────────
  function renderCharts(data,query,request) {
    if (typeof Chart === 'undefined') { showToast('No se pudo cargar la biblioteca de gráficos','error'); return; }
    document.getElementById('reports-charts').classList.remove('hidden');
    const labels = ['Pendiente', 'Asignado', 'Recogido', 'En Camino', 'Entregado', 'Cancelado'];
    const keys = ['pending', 'assigned', 'picked_up', 'on_the_way', 'delivered', 'cancelled'];
    const colors = ['#eab308', '#3b82f6', '#f97316', '#a855f7', '#22c55e', '#ef4444'];
    const byStatus = data.orders_by_status || {};
    const counts = keys.map((k) => byStatus[k] || 0);
    const textColor = getComputedStyle(document.documentElement).getPropertyValue('--text').trim() || '#e8eaed';

    if (chartStatus) chartStatus.destroy();
    chartStatus = new Chart(document.getElementById('chart-status'), {
      type: 'doughnut',
      data: { labels, datasets: [{ data: counts, backgroundColor: colors, borderWidth: 0 }] },
      options: { plugins: { legend: { position: 'bottom', labels: { color: textColor, font: { size: 11 } } } } },
    });

    renderDashboardCharts(textColor,query,request);
  }

  async function renderDashboardCharts(textColor,query,request) {
    try {
      const res = await apiFetch('/api/reports/dashboard?' + query);
      if (!res.ok) throw new Error('dashboard');
      const data = await res.json();
      if (request !== reportRequest) return;
      document.getElementById('report-zones').textContent=data.zones?.length
        ? data.zones.map(z=>z.name+' · '+z.count).join('   /   ') : 'Sin destinos con zona registrada en este período.';
      if (chartRevenue) chartRevenue.destroy();
      chartRevenue = new Chart(document.getElementById('chart-revenue'), {
        type:'bar', data:{labels:data.daily.map(row => String(row.day).slice(0,10)),
          datasets:[{label:'Tarifas (COP)',data:data.daily.map(row => Number(row.amount)),backgroundColor:'#e8be4e'}]},
        options:{plugins:{legend:{display:false}}, scales:{y:{beginAtZero:true}}}
      });
      const hours = data.orders_by_hour || [];
      if (chartHours) chartHours.destroy();
      chartHours = new Chart(document.getElementById('chart-hours'), {
        type: 'bar',
        data: {
          labels: hours.map((_, i) => i + 'h'),
          datasets: [{ label: 'Pedidos', data: hours, backgroundColor: '#3b82f6', borderRadius: 3 }],
        },
        options: {
          plugins: { legend: { display: false } },
          scales: {
            x: { ticks: { color: textColor, maxRotation: 0, autoSkip: true, maxTicksLimit: 12 }, grid: { display: false } },
            y: { ticks: { color: textColor, precision: 0 }, grid: { color: 'rgba(128,128,128,0.15)' } },
          },
        },
      });

      const rank = (data.driver_ranking || []).slice(0, 8);
      if (chartRanking) chartRanking.destroy();
      chartRanking = new Chart(document.getElementById('chart-ranking'), {
        type: 'bar',
        data: {
          labels: rank.map((r) => r.name),
          datasets: [{ label: 'Entregas', data: rank.map((r) => r.deliveries), backgroundColor: '#22c55e', borderRadius: 4 }],
        },
        options: {
          indexAxis: 'y',
          plugins: { legend: { display: false } },
          scales: {
            x: { ticks: { color: textColor, precision: 0 }, grid: { color: 'rgba(128,128,128,0.15)' } },
            y: { ticks: { color: textColor }, grid: { display: false } },
          },
        },
      });
    } catch {
      if (request === reportRequest) {
        document.getElementById('reports-charts').classList.add('hidden');
        showToast('No se pudieron cargar los gráficos','error');
      }
    }
  }

  // ─── Auto Refresh ──────────────────────────────────────────────────────────

  setInterval(() => {
    if (currentUser) {
      loadStats();
    }
  }, 30000);

  // ─── Init ──────────────────────────────────────────────────────────────────

  checkAuth();
})();
