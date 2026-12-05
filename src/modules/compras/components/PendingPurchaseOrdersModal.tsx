import { useEffect, useMemo, useState } from "react";
import { Clock, PackageCheck, Search } from "lucide-react";
import { ModalCloseButton } from "@/components/ui/ModalCloseButton";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import type { PurchaseOrder } from "@/types/entities";

interface PendingPurchaseOrdersModalProps {
  open: boolean;
  orders: PurchaseOrder[];
  onClose: () => void;
  onSelectOrder: (order: PurchaseOrder) => void;
}

export const PendingPurchaseOrdersModal = ({
  open,
  orders,
  onClose,
  onSelectOrder,
}: PendingPurchaseOrdersModalProps) => {
  useBodyScrollLock(open);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!open) return;
    setSearch("");
  }, [open]);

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

  const filteredOrders = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return orders;
    return orders.filter(
      (o) =>
        o.supplier_name_snapshot.toLowerCase().includes(term) ||
        o.order_number.toLowerCase().includes(term)
    );
  }, [orders, search]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl sm:rounded-3xl border border-slate-200/90 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950 overflow-hidden">
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
              <Clock size={20} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Pedidos pendientes por recibir ({orders.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Seleccioná un pedido cuando llegue la mercadería para controlar y cargar al carrito.
              </p>
            </div>
          </div>
          <ModalCloseButton onClick={onClose} />
        </header>

        {orders.length > 3 && (
          <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="relative">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por proveedor o nº de pedido..."
                autoComplete="off"
                data-lpignore="true"
                className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900/90 dark:text-white"
              />
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2.5">
          {filteredOrders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center space-y-1.5 dark:border-slate-800">
              <Clock size={28} className="mx-auto text-slate-400" />
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                {orders.length === 0
                  ? "No hay pedidos pendientes por recibir"
                  : "No hay pedidos que coincidan con la búsqueda"}
              </p>
            </div>
          ) : (
            filteredOrders.map((order) => (
              <div
                key={order.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 shadow-xs dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400">
                      {order.order_number}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {new Date(order.created_at).toLocaleDateString("es-AR")}
                    </span>
                  </div>
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                    {order.supplier_name_snapshot}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {order.items.length} {order.items.length === 1 ? "producto" : "productos"}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSelectOrder(order);
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-blue-700 transition cursor-pointer"
                >
                  <PackageCheck size={14} />
                  Recibir
                </button>
              </div>
            ))
          )}
        </div>

        <footer className="flex justify-end border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            Cerrar
          </button>
        </footer>
      </div>
    </div>
  );
};
