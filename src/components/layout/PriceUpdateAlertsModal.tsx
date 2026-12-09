import { useState } from "react";
import {
  Check,
  CheckCheck,
  FileText,
  Package,
  Pencil,
  Tag,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { ModalCloseButton } from "@/components/ui/ModalCloseButton";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import type { PriceUpdateAlert } from "@/types/entities";
import { resolveProductImageUrl } from "@/utils/product-image.utils";

interface PriceUpdateAlertsModalProps {
  open: boolean;
  alerts: PriceUpdateAlert[];
  isSubmitting?: boolean;
  canEditProduct?: boolean;
  onEditProduct?: (alert: PriceUpdateAlert) => void;
  onClose: () => void;
  onAcknowledgeOne: (alertId: string) => Promise<void>;
  onAcknowledgeAll: () => Promise<void>;
}

const currency = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  maximumFractionDigits: 2,
});

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export const PriceUpdateAlertsModal = ({
  open,
  alerts,
  isSubmitting = false,
  canEditProduct = false,
  onEditProduct,
  onClose,
  onAcknowledgeOne,
  onAcknowledgeAll,
}: PriceUpdateAlertsModalProps) => {
  useBodyScrollLock(open);
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);

  if (!open) return null;

  const handlePrintPdf = () => {
    if (!alerts.length || typeof document === "undefined") return;
    const generatedAt = new Date().toLocaleString("es-AR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });

    const rowsHtml = alerts
      .map(
        (alert) => `
      <tr>
        <td style="font-weight:700;">${escapeHtml(alert.product_name)}</td>
        <td style="font-family:monospace;color:#475569;">${escapeHtml(alert.barcode || "-")}</td>
        <td style="text-align:right;font-family:monospace;color:#64748b;${alert.previous_price > 0 ? "text-decoration:line-through;" : ""}">${alert.previous_price > 0 ? currency.format(alert.previous_price) : "Nuevo"}</td>
        <td style="text-align:right;font-family:monospace;font-weight:800;font-size:13px;color:#0f172a;">${currency.format(alert.new_price)}</td>
        <td style="text-align:center;">☐ Listo</td>
      </tr>
    `
      )
      .join("");

    const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Etiquetas Pendientes de Actualización</title>
  <style>
    @page { size: A4; margin: 12mm; }
    body { font-family: system-ui, sans-serif; color: #0f172a; background: #fff; margin: 0; }
    .header { display:flex; justify-content:space-between; align-items:flex-end; border-bottom:2px solid #0f172a; padding-bottom:8px; margin-bottom:14px; }
    h1 { font-size:18px; margin:0; }
    table { width:100%; border-collapse:collapse; font-size:12px; }
    th { background:#f8fafc; text-align:left; padding:8px 6px; border-bottom:1px solid #cbd5e1; font-size:10px; text-transform:uppercase; }
    td { padding:8px 6px; border-bottom:1px solid #e2e8f0; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>Precios Actualizados para Cambiar Etiqueta</h1>
      <p style="margin:2px 0 0;font-size:12px;color:#475569;">Listado de productos con cambio de precio pendiente en góndola</p>
    </div>
    <div style="text-align:right;font-size:11px;color:#475569;">
      <div><strong>Total:</strong> ${alerts.length} producto(s)</div>
      <div><strong>Fecha:</strong> ${escapeHtml(generatedAt)}</div>
    </div>
  </div>
  <table>
    <thead>
      <tr>
        <th>Producto</th>
        <th>Código</th>
        <th style="text-align:right;">Precio Anterior</th>
        <th style="text-align:right;">Precio Nuevo</th>
        <th style="text-align:center;">Góndola</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`;

    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      return;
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
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 1500);
      }
    }, 200);
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-xs animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="price-alerts-modal-title"
    >
      <div className="w-full max-w-3xl rounded-2xl sm:rounded-3xl border border-slate-200/90 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-2.5 border-b border-slate-200/80 px-4 sm:px-5 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-400 dark:border-amber-800/70">
              <Tag size={18} />
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <h2
                id="price-alerts-modal-title"
                className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate"
              >
                Precios Actualizados
              </h2>
              <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-black text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                {alerts.length}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {alerts.length > 0 && (
              <button
                type="button"
                onClick={handlePrintPdf}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition cursor-pointer"
                title="Imprimir listado de precios nuevos (PDF)"
              >
                <FileText size={14} className="text-rose-500" />
                <span className="hidden sm:inline">Imprimir PDF</span>
              </button>
            )}
            <ModalCloseButton onClick={onClose} />
          </div>
        </div>

        {/* Lista */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-5 space-y-2.5">
          {alerts.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400 mx-auto">
                <CheckCheck size={24} />
              </div>
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                ¡Todo al día! No hay etiquetas pendientes de actualizar.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Cuando se apruebe una compra o se modifique un precio de venta, aparecerá aquí.
              </p>
            </div>
          ) : (
            alerts.map((alert) => {
              const safeImg = resolveProductImageUrl(alert.image_url, alert.barcode);
              const diff = alert.new_price - alert.previous_price;
              const isUp = diff > 0;
              const pct =
                alert.previous_price > 0 ? (diff / alert.previous_price) * 100 : null;
              const isAcking = acknowledgingId === alert.id;

              return (
                <article
                  key={alert.id}
                  className="w-full min-w-0 overflow-hidden flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 rounded-2xl border border-slate-200/90 bg-white p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-800/40"
                >
                  <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 overflow-hidden">
                    {/* Foto chiquita del producto (estilo módulo Productos) */}
                    {safeImg ? (
                      <img
                        src={safeImg}
                        alt={alert.product_name}
                        className="h-10 w-10 rounded-xl object-cover border border-slate-200/80 dark:border-slate-700 bg-white shrink-0"
                        loading="lazy"
                      />
                    ) : (
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200/80 bg-slate-100 text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-500 shrink-0">
                        <Package size={18} />
                      </div>
                    )}

                    <div className="min-w-0 flex-1 overflow-hidden">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate max-w-full">
                          {alert.product_name}
                        </h3>
                        <span
                          className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.2 text-[10px] font-bold border ${
                            alert.source_type === "purchase"
                              ? "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800"
                              : "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800"
                          }`}
                        >
                          {alert.source_type === "purchase" ? "Compra" : "Edición manual"}
                        </span>
                      </div>

                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 min-w-0">
                        {alert.barcode && (
                          <span className="font-mono text-[11px] bg-slate-100 dark:bg-slate-800 px-1.5 py-0.2 rounded max-w-full truncate">
                            {alert.barcode}
                          </span>
                        )}
                        <span className="text-[11px] shrink-0">
                          {new Date(alert.created_at).toLocaleString("es-AR", {
                            day: "2-digit",
                            month: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                            hour12: false,
                          })}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Precios + Botones */}
                  <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 sm:gap-2.5 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800">
                    <div className="text-left sm:text-right">
                      <div className="flex items-center gap-1.5 text-xs">
                        {alert.previous_price > 0 ? (
                          <>
                            <span className="font-mono text-slate-400 line-through">
                              {currency.format(alert.previous_price)}
                            </span>
                            <span className="text-slate-400">→</span>
                          </>
                        ) : (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                            Nuevo
                          </span>
                        )}
                        <strong className="font-mono text-sm font-black text-slate-900 dark:text-slate-100">
                          {currency.format(alert.new_price)}
                        </strong>
                      </div>
                      {pct !== null && (
                        <span
                          className={`inline-flex items-center gap-0.5 text-[11px] font-bold ${
                            isUp
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-emerald-600 dark:text-emerald-400"
                          }`}
                        >
                          {isUp ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
                          {isUp ? `+${pct.toFixed(1)}%` : `${pct.toFixed(1)}%`}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {canEditProduct && onEditProduct && (
                        <button
                          type="button"
                          disabled={isSubmitting || isAcking}
                          onClick={() => onEditProduct(alert)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white transition cursor-pointer disabled:opacity-50"
                          title="Editar producto o cargar foto"
                          aria-label={`Editar ${alert.product_name}`}
                        >
                          <Pencil size={13} />
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isSubmitting || isAcking}
                        onClick={async () => {
                          setAcknowledgingId(alert.id);
                          try {
                            await onAcknowledgeOne(alert.id);
                          } finally {
                            setAcknowledgingId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 sm:py-2 text-xs font-bold text-white shadow-2xs transition cursor-pointer active:scale-95 disabled:opacity-50"
                        title="Confirmar que ya cambiaste el precio de este producto"
                      >
                        <Check size={14} />
                        <span>{isAcking ? "..." : "Ya actualicé"}</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 px-5 py-3 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50">
          {alerts.length > 0 ? (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => void onAcknowledgeAll()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-bold text-white shadow-xs transition cursor-pointer active:scale-95 disabled:opacity-50"
            >
              <CheckCheck size={14} />
              <span>Confirmar todos ({alerts.length})</span>
            </button>
          ) : (
            <span />
          )}

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
