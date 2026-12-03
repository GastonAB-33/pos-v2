import { useEffect, useMemo, useState } from "react";
import { Eye, EyeOff, RotateCcw, Search, TrendingUp } from "lucide-react";
import { ModalCloseButton } from "@/components/ui/ModalCloseButton";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import type { TopProductRow } from "@/modules/dashboard/hooks/useDashboardAnalytics";

interface TopProductsModalProps {
  open: boolean;
  products: TopProductRow[];
  excludedIds: string[];
  onExclude: (productId: string) => void;
  onRestore: (productId: string) => void;
  onRestoreAll: () => void;
  onClose: () => void;
}

const currency = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  maximumFractionDigits: 2,
});

const number = new Intl.NumberFormat("es-AR");

export const TopProductsModal = ({
  open,
  products,
  excludedIds,
  onExclude,
  onRestore,
  onRestoreAll,
  onClose,
}: TopProductsModalProps) => {
  useBodyScrollLock(open);

  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"quantity" | "total">("quantity");
  const [viewMode, setViewMode] = useState<"active" | "excluded">("active");

  useEffect(() => {
    if (!open) return;
    setSearch("");
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const excludedSet = useMemo(() => new Set(excludedIds), [excludedIds]);

  const filteredList = useMemo(() => {
    const term = search.trim().toLowerCase();
    const base = products.filter((p) =>
      viewMode === "active"
        ? !excludedSet.has(p.product_id)
        : excludedSet.has(p.product_id)
    );

    const searched = term
      ? base.filter((p) => p.product_name.toLowerCase().includes(term))
      : base;

    return [...searched].sort((a, b) =>
      sortBy === "total" ? b.total - a.total : b.quantity - a.quantity
    );
  }, [products, excludedSet, viewMode, search, sortBy]);

  if (!open) return null;

  const excludedCount = products.filter((p) => excludedSet.has(p.product_id)).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl sm:rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-600/10 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
              <TrendingUp size={20} />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                Productos más vendidos del mes
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Consultá el ranking completo, ordená por unidades o facturación y ocultá los que no necesites seguir
              </p>
            </div>
          </div>
          <ModalCloseButton onClick={onClose} />
        </header>

        {/* Controles y filtros */}
        <div className="border-b border-slate-200 px-4 sm:px-5 py-3 space-y-2.5 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="relative flex-1">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar producto en el ranking..."
                autoComplete="off"
                data-lpignore="true"
                className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900/90 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-1 dark:bg-slate-900 border border-slate-300/60 dark:border-slate-700 shrink-0">
              <button
                type="button"
                onClick={() => setSortBy("quantity")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  sortBy === "quantity"
                    ? "bg-blue-600 text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                Por Unidades
              </button>
              <button
                type="button"
                onClick={() => setSortBy("total")}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  sortBy === "total"
                    ? "bg-blue-600 text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                Por Total ($)
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setViewMode("active")}
                className={`rounded-full px-3 py-1 font-semibold transition cursor-pointer ${
                  viewMode === "active"
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : "bg-white text-slate-600 border border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700"
                }`}
              >
                Visibles ({products.length - excludedCount})
              </button>
              <button
                type="button"
                onClick={() => setViewMode("excluded")}
                className={`rounded-full px-3 py-1 font-semibold transition cursor-pointer ${
                  viewMode === "excluded"
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : "bg-white text-slate-600 border border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700"
                }`}
              >
                Ocultos ({excludedCount})
              </button>
            </div>

            {excludedCount > 0 && (
              <button
                type="button"
                onClick={onRestoreAll}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
              >
                <RotateCcw size={12} />
                Restaurar todos
              </button>
            )}
          </div>
        </div>

        {/* Lista */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2">
          {filteredList.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              {viewMode === "excluded"
                ? "No hay productos ocultos."
                : "No se encontraron productos con ese filtro."}
            </div>
          ) : (
            filteredList.map((row, idx) => (
              <div
                key={row.product_id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-800/40"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className="w-7 text-center font-mono text-xs font-bold text-slate-400 dark:text-slate-500 shrink-0">
                    #{idx + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {row.product_name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Total vendido:{" "}
                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                        {currency.format(row.total)}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700 border border-blue-200/70 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/80 font-mono">
                    {number.format(row.quantity)} un.
                  </span>

                  {viewMode === "active" ? (
                    <button
                      type="button"
                      onClick={() => onExclude(row.product_id)}
                      className="!rounded-full h-8 w-8 inline-flex items-center justify-center border border-slate-200 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 transition cursor-pointer"
                      title="Quitar de la lista de más vendidos"
                    >
                      <EyeOff size={14} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onRestore(row.product_id)}
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 transition cursor-pointer"
                      title="Volver a mostrar en la lista"
                    >
                      <Eye size={12} />
                      Mostrar
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
