export interface StockPdfRow {
  producto: string;
  codigo: string;
  categoria: string;
  stock_actual: number;
  unidad: string;
  stock_min: number | string;
  stock_max: number | string;
  estado: string;
}

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export const exportStockReportPdf = (
  title: string,
  subtitle: string,
  rows: StockPdfRow[]
): boolean => {
  if (!rows.length || typeof document === "undefined") return false;

  const generatedAt = new Date().toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  const rowsHtml = rows
    .map((row) => {
      const isLow = row.estado.toLowerCase().includes("bajo");
      const isOver = row.estado.toLowerCase().includes("sobre");
      const badgeStyle = isLow
        ? "background:#fef3c7;color:#92400e;border:1px solid #fcd34d;"
        : isOver
        ? "background:#dbeafe;color:#1e40af;border:1px solid #93c5fd;"
        : "background:#f1f5f9;color:#334155;border:1px solid #cbd5e1;";

      return `
        <tr>
          <td style="font-weight:600;color:#0f172a;">${escapeHtml(row.producto)}</td>
          <td style="font-family:monospace;color:#475569;">${escapeHtml(row.codigo || "-")}</td>
          <td>${escapeHtml(row.categoria || "-")}</td>
          <td style="text-align:right;font-weight:700;font-family:monospace;">${row.stock_actual} ${escapeHtml(row.unidad)}</td>
          <td style="text-align:right;font-family:monospace;color:#475569;">${row.stock_min !== "" ? `${row.stock_min} ${escapeHtml(row.unidad)}` : "-"}</td>
          <td style="text-align:right;font-family:monospace;color:#475569;">${row.stock_max !== "" ? `${row.stock_max} ${escapeHtml(row.unidad)}` : "-"}</td>
          <td style="text-align:center;">
            <span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700;${badgeStyle}">
              ${escapeHtml(row.estado)}
            </span>
          </td>
        </tr>
      `;
    })
    .join("");

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #ffffff;
      color: #0f172a;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 10px;
      margin-bottom: 14px;
    }
    .title { font-size: 18px; font-weight: 800; margin: 0; }
    .subtitle { font-size: 12px; color: #475569; margin: 3px 0 0 0; }
    .meta { text-align: right; font-size: 11px; color: #475569; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    thead th {
      background: #f8fafc;
      color: #334155;
      text-transform: uppercase;
      font-size: 10px;
      letter-spacing: 0.04em;
      text-align: left;
      padding: 8px 6px;
      border-bottom: 1px solid #cbd5e1;
    }
    tbody td {
      padding: 6px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: middle;
    }
    tbody tr:nth-child(even) { background: #f8fafc; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1 class="title">${escapeHtml(title)}</h1>
      <p class="subtitle">${escapeHtml(subtitle)}</p>
    </div>
    <div class="meta">
      <div><strong>Registros:</strong> ${rows.length}</div>
      <div><strong>Generado:</strong> ${escapeHtml(generatedAt)}</div>
    </div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Producto</th>
        <th>Código</th>
        <th>Categoría</th>
        <th style="text-align:right;">Stock Actual</th>
        <th style="text-align:right;">Mínimo</th>
        <th style="text-align:right;">Máximo</th>
        <th style="text-align:center;">Estado</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>
</body>
</html>`;

  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return false;
  }

  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      }, 1500);
    }
  }, 200);

  return true;
};
