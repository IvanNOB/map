// Métricas en el formato de texto de Prometheus.

export function formatoPrometheus(m) {
  const lines = [];

  lines.push(`# HELP app_uptime_seconds Application uptime in seconds`);
  lines.push(`# TYPE app_uptime_seconds gauge`);
  lines.push(`app_uptime_seconds ${m.uptime_seconds}`);

  lines.push(`# HELP app_http_requests_total Total HTTP requests`);
  lines.push(`# TYPE app_http_requests_total counter`);
  lines.push(`app_http_requests_total ${m.http.total_requests}`);

  lines.push(`# HELP app_http_errors_total Total 5xx errors`);
  lines.push(`# TYPE app_http_errors_total counter`);
  lines.push(`app_http_errors_total ${m.http.total_errors_5xx}`);

  lines.push(`# HELP app_http_active_requests Active HTTP requests`);
  lines.push(`# TYPE app_http_active_requests gauge`);
  lines.push(`app_http_active_requests ${m.http.active_requests}`);

  lines.push(`# HELP app_http_latency_p50_ms HTTP latency p50`);
  lines.push(`# TYPE app_http_latency_p50_ms gauge`);
  lines.push(`app_http_latency_p50_ms ${m.http.latency.p50}`);

  lines.push(`# HELP app_http_latency_p95_ms HTTP latency p95`);
  lines.push(`# TYPE app_http_latency_p95_ms gauge`);
  lines.push(`app_http_latency_p95_ms ${m.http.latency.p95}`);

  lines.push(`# HELP app_http_latency_p99_ms HTTP latency p99`);
  lines.push(`# TYPE app_http_latency_p99_ms gauge`);
  lines.push(`app_http_latency_p99_ms ${m.http.latency.p99}`);

  lines.push(`# HELP app_socket_active_connections Active WebSocket connections`);
  lines.push(`# TYPE app_socket_active_connections gauge`);
  lines.push(`app_socket_active_connections ${m.socket.active_connections}`);

  lines.push(`# HELP app_socket_events_total Total Socket.IO events processed`);
  lines.push(`# TYPE app_socket_events_total counter`);
  lines.push(`app_socket_events_total ${m.socket.total_events}`);

  lines.push(`# HELP app_db_queries_total Total database queries`);
  lines.push(`# TYPE app_db_queries_total counter`);
  lines.push(`app_db_queries_total ${m.database.total_queries}`);

  lines.push(`# HELP app_db_errors_total Total database errors`);
  lines.push(`# TYPE app_db_errors_total counter`);
  lines.push(`app_db_errors_total ${m.database.total_errors}`);

  lines.push(`# HELP app_memory_rss_mb Process RSS memory in MB`);
  lines.push(`# TYPE app_memory_rss_mb gauge`);
  lines.push(`app_memory_rss_mb ${m.process.memory_rss_mb}`);

  lines.push(`# HELP app_orders_created_total Orders created since startup`);
  lines.push(`# TYPE app_orders_created_total counter`);
  lines.push(`app_orders_created_total ${m.business.ordersCreated}`);

  lines.push(`# HELP app_orders_delivered_total Orders delivered since startup`);
  lines.push(`# TYPE app_orders_delivered_total counter`);
  lines.push(`app_orders_delivered_total ${m.business.ordersDelivered}`);

  return lines.join("\n") + "\n";
}
