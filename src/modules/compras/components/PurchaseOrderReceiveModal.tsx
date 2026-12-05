import { useEffect, useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, Loader2, PackageCheck, Trash2 } from "lucide-react";
import { ModalCloseButton } from "@/components/ui/ModalCloseButton";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import type { PurchaseOrder, PurchaseOrderItem } from "@/types/entities";

interface PurchaseOrderReceiveModalProps {
  open: boolean;
  order: PurchaseOrder | null;
  canWrite: boolean;
  onClose: () => void;
  onReceiveToCart: (
    order: PurchaseOrder,
    receivedItems: Array<{ item: PurchaseOrderItem; receivedQuantity: number }>
  ) => Promise<void> | void;
  onCancelOrder: (order: PurchaseOrder) => Promise<void> | void;
}

const currency = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  maximumFractionDigits: 2,
});

export const PurchaseOrderReceiveModal = ({
  open,
  order,
  canWrite,
  onClose,
  onReceiveToCart,
  onCancelOrder,
}: PurchaseOrderReceiveModalProps) => {
  useBodyScrollLock(open);

  const [receivedQtyByProduct, setReceivedQtyByProduct] = useState<Record<string, number>>({});
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  useEffect(() => {
    if (!open || !order) return;
    const qtyMap: Record<string, number> = {};
    const checkMap: Record<string, boolean> = {};
    for (const item of order.items) {
      qtyMap[item.product_id] = item.ordered_quantity;
      checkMap[item.product_id] = item.ordered_quantity > 0;
    }
    setReceivedQtyByProduct(qtyMap);
    setCheckedIds(checkMap);
    setIsSubmitting(false);
  }, [open, order]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const selectedItems = useMemo(() => {
    if (!order) return [];
    return order.items
      .filter((item) => checkedIds[item.product_id] && (receivedQtyByProduct[item.product_id] ?? 0) > 0)
      .map((item) => ({
        item,
        receivedQuantity: receivedQtyByProduct[item.product_id] ?? item.ordered_quantity,
      }));
  }, [order, checkedIds, receivedQtyByProduct]);

  if (!open || !order) return null;

  const handleConfirmReceive = async () => {
    if (!canWrite || selectedItems.length === 0 || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await onReceiveToCart(order, selectedItems);
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!canWrite || isSubmitting) return;
    setIsSubmitting(true);
    try {
      await onCancelOrder(order);
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl sm:rounded-3xl border border-slate-200/90 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 overflow-hidden">
        {/* Header */}
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
              <PackageCheck size={20} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Controlar y recibir pedido
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                  {order.order_number}
                </span>{" "}
                • {order.supplier_name_snapshot}
              </p>
            </div>
          </div>
          <ModalCloseButton onClick={onClose} />
        </header>

        {/* Subheader info */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/80 px-5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/60">
          <span className="text-slate-600 dark:text-slate-400">
            Compará lo que pediste contra lo que llegó y ajustá las cantidades antes de cargar al carrito.
          </span>
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            A cargar: {selectedItems.length} / {order.items.length}
          </span>
        </div>

        {/* Items list */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2">
          {order.items.map((item) => {
            const unit = item.sale_mode === "weight" ? "kg" : "u.";
            const isChecked = Boolean(checkedIds[item.product_id]);
            const receivedVal = receivedQtyByProduct[item.product_id] ?? item.ordered_quantity;
            const diff = receivedVal - item.ordered_quantity;

            return (
              <div
                key={item.product_id}
                className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-xl border px-3.5 py-3 transition ${
                  isChecked
                    ? "border-blue-300 bg-blue-50/40 dark:border-blue-800/80 dark:bg-blue-950/20"
                    : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/60"
                }`}
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={(e) =>
                      setCheckedIds((prev) => ({
                        ...prev,
                        [item.product_id]: e.target.checked,
                      }))
                    }
                    className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-bold text-slate-900 dark:text-white break-words">
                        {item.product_name}
                      </span>
                      {diff !== 0 && isChecked && (
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            diff < 0
                              ? "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                              : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                          }`}
                        >
                          {diff > 0 ? `+${diff}` : diff} {unit} vs pedido
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Pediste:{" "}
                      <strong className="font-mono text-slate-700 dark:text-slate-200">
                        {item.ordered_quantity} {unit}
                      </strong>{" "}
                      • Costo ref.:{" "}
                      <span className="font-mono">
                        {currency.format(item.estimated_unit_cost)}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 shrink-0 pl-7 sm:pl-0">
                  <label className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Llegó:
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={item.sale_mode === "weight" ? "0.01" : "1"}
                    value={receivedVal}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setReceivedQtyByProduct((prev) => ({
                        ...prev,
                        [item.product_id]: Number.isFinite(val) ? Math.max(0, val) : 0,
                      }));
                      if (Number.isFinite(val) && val > 0 && !isChecked) {
                        setCheckedIds((prev) => ({ ...prev, [item.product_id]: true }));
                      }
                    }}
                    autoComplete="off"
                    data-lpignore="true"
                    className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-right font-mono text-xs font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                  <span className="text-[11px] font-mono text-slate-500 w-5">{unit}</span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <footer className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 border-t border-slate-200 px-4 sm:px-5 py-3.5 dark:border-slate-800">
          <div className="flex justify-center sm:justify-start">
            {canWrite && (
              <button
                type="button"
                onClick={() => void handleCancelOrder()}
                disabled={isSubmitting}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-40 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300 transition cursor-pointer"
              >
                <Trash2 size={14} />
                Anular pedido
              </button>
            )}
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              Cerrar
            </button>
            {canWrite && (
              <button
                type="button"
                onClick={() => void handleConfirmReceive()}
                disabled={selectedItems.length === 0 || isSubmitting}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 sm:py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-40 transition cursor-pointer"
              >
                {isSubmitting ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <CheckCircle2 size={14} />
                )}
                <span>Recibir y cargar al carrito ({selectedItems.length})</span>
                <ArrowRight size={13} />
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
};
