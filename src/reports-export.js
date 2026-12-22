// Exportar pedidos a CSV y PDF.
import PDFDocument from "pdfkit";

// ─── Helper: Generate CSV ────────────────────────────────────────────────────

export function generateCSV(res, orders) {
  const headers = [
    "Codigo",
    "Cliente",
    "Repartidor",
    "Estado",
    "Monto",
    "Metodo Pago",
    "Creado",
    "Entregado",
  ];

  const rows = orders.map((o) => [
    o.code,
    o.customer_name,
    o.driver_name,
    o.status,
    o.amount,
    o.payment_method,
    o.created_at,
    o.delivered_at || "",
  ]);

  const csv =
    headers.join(",") +
    "\n" +
    rows
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
      .join("\n");

  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=reporte_ordenes.csv");
  res.send(csv);
}

// ─── Helper: Generate PDF ────────────────────────────────────────────────────

export function generatePDF(res, orders, from, to) {
  const doc = new PDFDocument({ margin: 40, size: "A4" });

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", "attachment; filename=reporte_ordenes.pdf");
  doc.pipe(res);

  // Title
  doc.fontSize(18).text("Reporte de Ordenes", { align: "center" });
  doc.moveDown(0.5);

  // Date range
  const rangeText =
    from || to
      ? `Periodo: ${from || "inicio"} - ${to || "hoy"}`
      : "Periodo: Todas las ordenes";
  doc.fontSize(10).text(rangeText, { align: "center" });
  doc.moveDown(1);

  // Summary stats
  const totalOrders = orders.length;
  const totalRevenue = orders.filter(o => o.status === "delivered").reduce((sum, o) => sum + Number(o.amount || 0), 0);
  const delivered = orders.filter((o) => o.status === "delivered").length;

  doc.fontSize(11).text(`Total de ordenes: ${totalOrders}`);
  doc.text(`Ordenes entregadas: ${delivered}`);
  doc.text(`Tarifas de domicilios entregados: $${totalRevenue.toFixed(2)}`);
  doc.moveDown(1);

  // Table header
  const colWidths = [60, 80, 80, 70, 50, 70, 80];
  const headers = ["Codigo", "Cliente", "Repartidor", "Estado", "Monto", "Met. Pago", "Creado"];
  const startX = doc.x;

  doc.fontSize(8).font("Helvetica-Bold");
  let x = startX;
  headers.forEach((h, i) => {
    doc.text(h, x, doc.y, { width: colWidths[i], continued: i < headers.length - 1 });
    x += colWidths[i];
  });
  doc.moveDown(0.5);

  // Table rows
  doc.font("Helvetica").fontSize(7);
  for (const o of orders.slice(0, 50)) {
    // Limit to 50 rows in PDF to avoid overflow
    if (doc.y > 750) {
      doc.addPage();
    }
    x = startX;
    const row = [
      o.code,
      o.customer_name?.slice(0, 12) || "",
      o.driver_name?.slice(0, 12) || "",
      o.status,
      `$${(o.amount || 0).toFixed(2)}`,
      o.payment_method || "",
      String(o.created_at instanceof Date ? o.created_at.toISOString() : o.created_at).slice(0, 16) || "",
    ];
    const y = doc.y;
    row.forEach((val, i) => {
      doc.text(val, x, y, { width: colWidths[i] });
      x += colWidths[i];
    });
    doc.moveDown(0.3);
  }

  if (orders.length > 50) {
    doc.moveDown(0.5);
    doc.text(`... y ${orders.length - 50} ordenes mas.`);
  }

  doc.end();
}
