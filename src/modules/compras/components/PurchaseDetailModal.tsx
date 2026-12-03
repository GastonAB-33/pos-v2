import { useEffect, useMemo, useState } from "react";
import { Camera, Gift, Loader2, Receipt, X } from "lucide-react";
import { ModalCloseButton } from "@/components/ui/ModalCloseButton";
import { useProductsStore } from "@/features/products/store/products.store";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { PurchaseCostDiffBadge } from "@/modules/compras/components/PurchaseCostDiffBadge";
import { parseInvoicePhotos } from "@/modules/compras/utils/invoice-photos";
import { purchasesService } from "@/services/purchases.service";
import type { Product, Purchase, PurchaseItem } from "@/types/entities";

interface PurchaseDetailModalProps {
  open: boolean;
  tenantId: string | null;
  purchase: Purchase | null;
  supplierName?: string;
  usersById: Record<string, string>;
  onClose: () => void;
}

const currency = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  maximumFractionDigits: 2,
});

const getPaymentMethodLabel = (method?: string | null): string => {
  switch (method) {
    case "cash_daily":
      return "Caja Diaria (Efectivo)";
    case "cash_general":
      return "Caja General (Tesorería)";
    case "cash":
      return "Efectivo";
    case "transfer":
      return "Transferencia";
    case "card":
      return "Tarjeta";
    case "current_account":
      return "Cuenta Corriente Proveedor";
    case "other":
      return "Pago Combinado / Otro";
    default:
      return method || "-";
  }
};

export const PurchaseDetailModal = ({
  open,
  tenantId,
  purchase,
  supplierName,
  usersById,
  onClose,
}: PurchaseDetailModalProps) => {
  useBodyScrollLock(open);

  const storeProducts = useProductsStore((s) => s.products);
  const loadCatalog = useProductsStore((s) => s.loadCatalog);

  const [items, setItems] = useState<PurchaseItem[]>([]);
  const [isLoadingItems, setIsLoadingItems] = useState(false);
  const [photoViewer, setPhotoViewer] = useState<{ photos: string[]; index: number } | null>(null);

  useEffect(() => {
    if (!open || !tenantId || !purchase?.id) return;
    let active = true;
    setIsLoadingItems(true);

    if (storeProducts.length === 0) {
      void loadCatalog(tenantId);
    }

    purchasesService
      .getItemsByPurchaseId(tenantId, purchase.id)
      .then((rows) => {
        if (active) setItems(rows);
      })
      .catch(() => {
        if (active) setItems([]);
      })
      .finally(() => {
        if (active) setIsLoadingItems(false);
      });

    return () => {
      active = false;
    };
  }, [open, tenantId, purchase?.id, storeProducts.length, loadCatalog]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (photoViewer) {
          setPhotoViewer(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, photoViewer, onClose]);

  const productsById = useMemo(
    () => new Map<string, Product>(storeProducts.map((p) => [p.id, p])),
    [storeProducts]
  );

  const taxBreakdown = useMemo(() => {
    if (!purchase) return { subtotal: 0, vat: 0, otherTaxes: 0, total: 0, fiscalSummary: null as string | null };
    const subtotal = Number(purchase.subtotal) || 0;
    const vat = Number(purchase.vat_total) || 0;
    const total = Number(purchase.total) || 0;
    const otherTaxes = Math.max(0, Number((total - subtotal - vat).toFixed(2)));
    const fiscalMatch = purchase.notes?.match(/\[Fiscal:\s*([^\]]+)\]/i);
    return {
      subtotal,
      vat,
      otherTaxes,
      total,
      fiscalSummary: fiscalMatch ? fiscalMatch[1].trim() : null,
    };
  }, [purchase]);

  if (!open || !purchase) return null;

  const photos = parseInvoicePhotos(purchase.invoice_photo_url);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[92dvh] sm:max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl sm:rounded-3xl border border-slate-200/90 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 p-4 sm:px-5 sm:py-4 dark:border-slate-800">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              Detalle de Compra
            </p>
            <h2 className="mt-1 text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
              {purchase.document_number
                ? `${purchase.document_type || "Factura"} Nº ${purchase.document_number}`
                : purchase.purchase_number}
            </h2>
            {purchase.document_number && (
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Ref. interna: {purchase.purchase_number}
              </p>
            )}
            <p className="text-xs text-slate-600 dark:text-slate-300 font-medium truncate">
              Proveedor: <strong>{supplierName || "Sin proveedor"}</strong>
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              Cargada por:{" "}
              <strong className="text-slate-700 dark:text-slate-300">
                {purchase.created_by ? usersById[purchase.created_by] || purchase.created_by : "Empleado"}
              </strong>{" "}
              el {new Date(purchase.created_at).toLocaleString("es-AR")}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {photos.length > 0 && (
              <button
                type="button"
                onClick={() => setPhotoViewer({ photos, index: 0 })}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-700 shadow-2xs hover:bg-blue-100 transition dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-300 cursor-pointer"
              >
                <Camera className="h-4 w-4" />
                <span>Ver factura{photos.length > 1 ? ` (${photos.length})` : ""}</span>
              </button>
            )}
            <ModalCloseButton onClick={onClose} />
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-4">
          {/* Datos principales y medio de pago */}
          <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs sm:grid-cols-4 dark:border-slate-700/80 dark:bg-slate-800/50">
            <div>
              <span className="block text-slate-500 dark:text-slate-400 text-[11px]">Comprobante</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                {purchase.document_type || "Factura"}
              </span>
            </div>
            <div>
              <span className="block text-slate-500 dark:text-slate-400 text-[11px]">Número</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100 font-mono">
                {purchase.document_number || "S/N"}
              </span>
            </div>
            <div>
              <span className="block text-slate-500 dark:text-slate-400 text-[11px]">Medio de Pago</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                {getPaymentMethodLabel(purchase.payment_method)}
              </span>
            </div>
            <div>
              <span className="block text-slate-500 dark:text-slate-400 text-[11px]">Fecha</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                {purchase.issue_date || new Date(purchase.created_at).toLocaleDateString("es-AR")}
              </span>
            </div>
          </div>

          {/* Impuestos y Totales */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-700/80 dark:bg-slate-800/40 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Receipt size={14} className="text-blue-500" />
                Impuestos y Totales
              </span>
              {taxBreakdown.fiscalSummary && (
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  {taxBreakdown.fiscalSummary}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1 text-xs">
              <div>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">Subtotal neto</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {currency.format(taxBreakdown.subtotal)}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">IVA</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {currency.format(taxBreakdown.vat)}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">Percep. / Otros imp.</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {currency.format(taxBreakdown.otherTaxes)}
                </span>
              </div>
              <div>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">Total compra</span>
                <span className="font-mono text-sm font-extrabold text-slate-900 dark:text-white">
                  {currency.format(taxBreakdown.total)}
                </span>
              </div>
            </div>
          </div>

          {/* Productos comprados */}
          <div>
            <h3 className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
              Productos comprados ({items.length})
            </h3>
            {isLoadingItems ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 size={16} className="animate-spin" />
                Cargando productos de la compra...
              </div>
            ) : items.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                No se encontraron ítems para esta compra.
              </p>
            ) : (
              <div className="space-y-2">
                {items.map((item) => {
                  const product = productsById.get(item.product_id);
                  const salePrice = item.sale_price ?? product?.price;
                  const isWeight = product?.sale_mode === "weight";
                  const unitLabel = isWeight ? "g" : "u.";
                  const displayQty = isWeight ? item.quantity * 1000 : item.quantity;
                  const displayBonified = (item.bonified_quantity || 0) * (isWeight ? 1000 : 1);

                  return (
                    <div
                      key={item.id}
                      className="flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-700/80 dark:bg-slate-800/60"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 text-xs sm:text-sm break-words">
                            {item.product_name_snapshot}
                          </p>
                          <PurchaseCostDiffBadge
                            previousCost={product?.cost_price ?? 0}
                            currentCost={item.unit_cost}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          <span>
                            Cant. pagada: {displayQty.toLocaleString("es-AR")} {unitLabel}
                          </span>
                          {item.bonified_quantity ? (
                            <span className="inline-flex items-center gap-0.5 font-medium text-emerald-700 dark:text-emerald-400">
                              <Gift className="h-3 w-3" /> +{displayBonified.toLocaleString("es-AR")} {unitLabel} bonif.
                            </span>
                          ) : null}
                          <span>• Costo unit: {currency.format(item.unit_cost)}</span>
                          {item.vat_percent ? <span>• IVA: {item.vat_percent}%</span> : null}
                          {salePrice != null && salePrice > 0 ? (
                            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                              • Precio venta: {currency.format(salePrice)}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <div className="text-right shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800">
                        <span className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">
                          {currency.format(item.line_total)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {purchase.notes && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-700/80 dark:bg-slate-800/50 dark:text-slate-300">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                Observaciones / Detalle de Pago y Fiscal:
              </span>
              <p className="mt-1 whitespace-pre-wrap">{purchase.notes}</p>
            </div>
          )}
        </div>

        <footer className="flex items-center justify-end border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-bold text-white hover:bg-blue-700 transition cursor-pointer"
          >
            Cerrar
          </button>
        </footer>
      </div>

      {/* Visor de foto */}
      {photoViewer && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-4"
          onClick={() => setPhotoViewer(null)}
        >
          <button
            type="button"
            onClick={() => setPhotoViewer(null)}
            className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 cursor-pointer"
          >
            <X size={20} />
          </button>
          <img
            src={photoViewer.photos[photoViewer.index]}
            alt="Comprobante"
            className="max-h-[90vh] max-w-[90vw] rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
