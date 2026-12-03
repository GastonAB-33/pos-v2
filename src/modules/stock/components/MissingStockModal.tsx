import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Edit3,
  EyeOff,
  FileText,
  Package,
  Search,
} from "lucide-react";
import { ModalCloseButton } from "@/components/ui/ModalCloseButton";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { getStockStatus } from "@/modules/stock/utils/stock-labels";
import { exportStockReportPdf, type StockPdfRow } from "@/modules/stock/utils/stock-pdf";
import type { StockBatchAdjustmentValues } from "@/modules/stock/types/stock-adjustment.types";
import type { Product } from "@/types/entities";
import { isStockTrackingEnabled } from "@/utils/stock-tracking";
import { handleNumericInputFocus } from "@/utils/input-helpers";

interface MissingStockModalProps {
  open: boolean;
  products: Product[];
  canWriteStock: boolean;
  canWriteManualAdjustments: boolean;
  isSubmitting?: boolean;
  onClose: () => void;
  onAdjustStock: (values: StockBatchAdjustmentValues) => Promise<boolean>;
  onDisableTracking: (productId: string) => Promise<boolean>;
}

type MissingFilterTab = "low" | "zero_unassigned";

const formatQty = (product: Product, value: number): string => {
  const isWeight = product.sale_mode === "weight";
  const display = isWeight ? value * 1000 : value;
  const formatted = Number.isInteger(display) ? String(display) : display.toFixed(1);
  return `${formatted} ${isWeight ? "g" : "u."}`;
};

export const MissingStockModal = ({
  open,
  products,
  canWriteStock,
  canWriteManualAdjustments,
  isSubmitting = false,
  onClose,
  onAdjustStock,
  onDisableTracking,
}: MissingStockModalProps) => {
  useBodyScrollLock(open);

  const [activeTab, setActiveTab] = useState<MissingFilterTab>("low");
  const [search, setSearch] = useState("");
  const [disablingId, setDisablingId] = useState<string | null>(null);

  // Estado para sub-modal emergente de edición rápida de stock
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editMode, setEditMode] = useState<"set" | "add">("set");
  const [editValue, setEditValue] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingStock, setIsSavingStock] = useState(false);

  const activeTrackedProducts = useMemo(
    () =>
      products.filter(
        (product) => product.is_active && isStockTrackingEnabled(product.description)
      ),
    [products]
  );

  const lowStockProducts = useMemo(
    () =>
      activeTrackedProducts
        .filter((product) => getStockStatus(product) === "low")
        .sort((a, b) => a.stock_current - b.stock_current || a.name.localeCompare(b.name, "es")),
    [activeTrackedProducts]
  );

  const zeroUnassignedProducts = useMemo(
    () =>
      activeTrackedProducts
        .filter(
          (product) =>
            getStockStatus(product) === "unassigned" && Number(product.stock_current ?? 0) <= 0
        )
        .sort((a, b) => a.stock_current - b.stock_current || a.name.localeCompare(b.name, "es")),
    [activeTrackedProducts]
  );

  const baseList = activeTab === "low" ? lowStockProducts : zeroUnassignedProducts;

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return baseList;
    return baseList.filter(
      (product) =>
        product.name.toLowerCase().includes(q) ||
        (product.code ?? "").toLowerCase().includes(q) ||
        (product.category ?? "").toLowerCase().includes(q)
    );
  }, [baseList, search]);

  if (!open) return null;

  const openEditStockModal = (product: Product) => {
    const isWeight = product.sale_mode === "weight";
    const currentDisplay = isWeight ? product.stock_current * 1000 : product.stock_current;
    setEditingProduct(product);
    setEditMode("set");
    setEditValue(String(Number(currentDisplay.toFixed(1))));
    setEditNotes("Reposición / ajuste desde Faltantes");
    setEditError(null);
  };

  const handleConfirmStockEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;

    const parsed = Number(editValue.trim().replace(",", "."));
    if (!Number.isFinite(parsed) || parsed < 0) {
      setEditError("Ingresá una cantidad válida mayor o igual a 0.");
      return;
    }

    const isWeight = editingProduct.sale_mode === "weight";
    const parsedStockUnit = isWeight ? Number((parsed / 1000).toFixed(3)) : Number(parsed.toFixed(3));
    const currentStock = Number(editingProduct.stock_current ?? 0);

    let quantityIn = 0;
    let quantityOut = 0;

    if (editMode === "add") {
      if (parsedStockUnit <= 0) {
        setEditError("La cantidad a sumar debe ser mayor a 0.");
        return;
      }
      quantityIn = parsedStockUnit;
    } else {
      const diff = Number((parsedStockUnit - currentStock).toFixed(3));
      if (Math.abs(diff) < 0.001) {
        setEditingProduct(null);
        return;
      }
      if (diff > 0) {
        quantityIn = diff;
      } else {
        quantityOut = Math.abs(diff);
      }
    }

    setIsSavingStock(true);
    setEditError(null);
    try {
      const ok = await onAdjustStock({
        notes: editNotes.trim() || "Ajuste rápido desde Faltantes",
        adjustments: [
          {
            productId: editingProduct.id,
            quantityIn,
            quantityOut,
          },
        ],
      });
      if (ok) {
        setEditingProduct(null);
      } else {
        setEditError("No se pudo actualizar el stock. Verificá tus permisos o los parámetros.");
      }
    } finally {
      setIsSavingStock(false);
    }
  };

  const handleDisableTracking = async (product: Product) => {
    setDisablingId(product.id);
    try {
      await onDisableTracking(product.id);
    } finally {
      setDisablingId(null);
    }
  };

  const handleExportPdf = () => {
    const pdfRows: StockPdfRow[] = filteredList.map((product) => {
      const isWeight = product.sale_mode === "weight";
      const factor = isWeight ? 1000 : 1;
      return {
        producto: product.name,
        codigo: product.code ?? "",
        categoria: product.category ?? "",
        stock_actual: Number((product.stock_current * factor).toFixed(1)),
        unidad: isWeight ? "g" : "u.",
        stock_min: product.stock_min != null ? Number((product.stock_min * factor).toFixed(1)) : "",
        stock_max:
          product.stock_max != null && product.stock_max > 0
            ? Number((product.stock_max * factor).toFixed(1))
            : "",
        estado: activeTab === "low" ? "Stock bajo / Faltante" : "Sin stock (sin mín.)",
      };
    });

    exportStockReportPdf(
      activeTab === "low" ? "Productos Faltantes / Stock Bajo" : "Productos con Stock ≤ 0 (Sin Mínimo)",
      "Listado de reposición generado desde Control de Stock",
      pdfRows
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-xs animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="missing-stock-modal-title"
    >
      <div className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl sm:rounded-3xl border border-slate-200/90 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200/90 px-4 py-3.5 sm:px-6 sm:py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-400 dark:border-amber-800/70">
              <AlertTriangle size={20} />
            </div>
            <div>
              <h2
                id="missing-stock-modal-title"
                className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100"
              >
                Productos Faltantes
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Editá el stock al instante o quitá artículos del seguimiento de inventario.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={!filteredList.length}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition cursor-pointer"
              title="Exportar lista de faltantes en PDF"
            >
              <FileText size={14} className="text-rose-500" />
              <span className="hidden sm:inline">Exportar PDF</span>
            </button>
            <ModalCloseButton onClick={onClose} />
          </div>
        </div>

        {/* Barra de Filtros y Buscador */}
        <div className="border-b border-slate-200/80 bg-slate-50/70 px-4 py-3 sm:px-6 dark:border-slate-800 dark:bg-slate-800/40 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("low")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                activeTab === "low"
                  ? "bg-amber-500 text-white shadow-xs"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <span>Stock bajo / Críticos</span>
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] font-black ${
                  activeTab === "low"
                    ? "bg-white/25 text-white"
                    : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                }`}
              >
                {lowStockProducts.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("zero_unassigned")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                activeTab === "zero_unassigned"
                  ? "bg-slate-900 text-white shadow-xs dark:bg-slate-100 dark:text-slate-900"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              }`}
            >
              <span>Stock ≤ 0 sin mínimo</span>
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] font-black ${
                  activeTab === "zero_unassigned"
                    ? "bg-white/20 text-current"
                    : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                {zeroUnassignedProducts.length}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900/90 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20">
            <Search className="h-4 w-4 text-slate-400 shrink-0" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar producto faltante por nombre, código o categoría..."
              className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              data-lpignore="true"
            />
          </div>
        </div>

        {/* Lista de Faltantes */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {filteredList.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400 mb-3">
                <Package size={24} />
              </div>
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                {search.trim()
                  ? "No hay faltantes que coincidan con la búsqueda"
                  : activeTab === "low"
                  ? "¡Excelente! No tenés productos en stock bajo"
                  : "No hay productos con stock ≤ 0 sin mínimo asignado"}
              </p>
            </div>
          ) : (
            <>
              {/* Vista Desktop: Tabla Redondeada */}
              <div className="hidden md:block overflow-hidden rounded-2xl border border-slate-200/90 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/90 dark:bg-slate-800/70 text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 border-b border-slate-200/80 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4">Producto</th>
                      <th className="py-3 px-3">Categoría</th>
                      <th className="py-3 px-3 text-right">Stock Actual</th>
                      <th className="py-3 px-3 text-right">Mínimo</th>
                      <th className="py-3 px-4 text-right">Acciones Rápidas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {filteredList.map((product) => {
                      const isDisabling = disablingId === product.id;
                      return (
                        <tr
                          key={product.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="py-3 px-4">
                            <p className="font-bold text-sm text-slate-900 dark:text-slate-100">
                              {product.name}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                              {product.code || "Sin código"}
                            </p>
                          </td>
                          <td className="py-3 px-3">
                            <span className="inline-block rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                              {product.category || "General"}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono">
                            <span className="inline-flex items-center rounded-full bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70 px-2.5 py-0.5 text-xs font-bold">
                              {formatQty(product, product.stock_current)}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-slate-600 dark:text-slate-300 font-semibold">
                            {product.stock_min != null ? formatQty(product, product.stock_min) : "-"}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center justify-end gap-2">
                              {canWriteManualAdjustments && (
                                <button
                                  type="button"
                                  onClick={() => openEditStockModal(product)}
                                  disabled={isSubmitting || isDisabling}
                                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition cursor-pointer active:scale-95 disabled:opacity-50"
                                >
                                  <Edit3 size={13} />
                                  <span>Editar stock</span>
                                </button>
                              )}
                              {canWriteStock && (
                                <button
                                  type="button"
                                  onClick={() => void handleDisableTracking(product)}
                                  disabled={isSubmitting || isDisabling}
                                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition cursor-pointer active:scale-95 disabled:opacity-50"
                                  title="Quitar producto del seguimiento y alertas de stock"
                                >
                                  <EyeOff size={13} className="text-slate-500 dark:text-slate-400" />
                                  <span>{isDisabling ? "Quitando..." : "Quitar seguimiento"}</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Vista Móvil: Tarjetas Individuales */}
              <div className="block md:hidden space-y-2.5">
                {filteredList.map((product) => {
                  const isDisabling = disablingId === product.id;
                  return (
                    <article
                      key={product.id}
                      className="rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-800/40 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="inline-block rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            {product.category || "General"}
                          </span>
                          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                            {product.name}
                          </h3>
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {product.code || "Sin código"}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="inline-flex items-center rounded-full bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70 px-2.5 py-0.5 text-xs font-bold font-mono">
                            {formatQty(product, product.stock_current)}
                          </span>
                          {product.stock_min != null && (
                            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                              Mín: {formatQty(product, product.stock_min)}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                        {canWriteManualAdjustments && (
                          <button
                            type="button"
                            onClick={() => openEditStockModal(product)}
                            disabled={isSubmitting || isDisabling}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-3 py-2 text-xs font-bold text-white shadow-2xs transition cursor-pointer active:scale-95 disabled:opacity-50"
                          >
                            <Edit3 size={13} />
                            <span>Editar stock</span>
                          </button>
                        )}
                        {canWriteStock && (
                          <button
                            type="button"
                            onClick={() => void handleDisableTracking(product)}
                            disabled={isSubmitting || isDisabling}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition cursor-pointer active:scale-95 disabled:opacity-50"
                          >
                            <EyeOff size={13} />
                            <span>{isDisabling ? "Quitando..." : "Quitar seg."}</span>
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200/90 px-4 py-3 sm:px-6 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Mostrando <strong>{filteredList.length}</strong> producto(s)
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition cursor-pointer"
          >
            Cerrar
          </button>
        </div>

        {/* Sub-Modal Emergente para Editar Stock del Producto */}
        {editingProduct && (
          <div className="fixed inset-0 z-60 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs animate-in fade-in duration-100">
            <form
              onSubmit={handleConfirmStockEdit}
              autoComplete="off"
              className="w-full max-w-md rounded-2xl sm:rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900 space-y-4"
            >
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Editar Stock
                  </h3>
                  <p className="text-xs font-semibold text-blue-600 dark:text-blue-400 mt-0.5">
                    {editingProduct.name}
                  </p>
                </div>
                <ModalCloseButton onClick={() => setEditingProduct(null)} />
              </div>

              <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 px-3.5 py-2.5 text-xs">
                <span className="text-slate-600 dark:text-slate-400">Stock actual:</span>
                <strong className="font-mono text-sm text-slate-900 dark:text-slate-100">
                  {formatQty(editingProduct, editingProduct.stock_current)}
                </strong>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditMode("set");
                    const isWeight = editingProduct.sale_mode === "weight";
                    const val = isWeight
                      ? editingProduct.stock_current * 1000
                      : editingProduct.stock_current;
                    setEditValue(String(Number(val.toFixed(1))));
                  }}
                  className={`rounded-xl py-2 text-xs font-bold transition cursor-pointer ${
                    editMode === "set"
                      ? "bg-blue-600 text-white shadow-xs"
                      : "border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                  }`}
                >
                  Fijar stock exacto
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditMode("add");
                    setEditValue("");
                  }}
                  className={`rounded-xl py-2 text-xs font-bold transition cursor-pointer ${
                    editMode === "add"
                      ? "bg-emerald-600 text-white shadow-xs"
                      : "border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300"
                  }`}
                >
                  + Sumar ingreso
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {editMode === "set"
                    ? `Nuevo stock (${editingProduct.sale_mode === "weight" ? "gramos" : "unidades"})`
                    : `Cantidad a sumar (${editingProduct.sale_mode === "weight" ? "gramos" : "unidades"})`}
                </label>
                <input
                  type="number"
                  step="any"
                  min="0"
                  autoFocus
                  value={editValue}
                  onFocus={handleNumericInputFocus}
                  onChange={(e) => setEditValue(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-100 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  placeholder="0"
                  autoComplete="off"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Motivo / Observación <span className="text-slate-400 font-normal">(opcional)</span>
                </label>
                <input
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-100 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  data-lpignore="true"
                />
              </div>

              {editError && (
                <p className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 dark:bg-rose-950/60 dark:border-rose-800 dark:text-rose-300">
                  {editError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  disabled={isSavingStock}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingStock}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white shadow-xs transition cursor-pointer disabled:opacity-50"
                >
                  <Check size={14} />
                  <span>{isSavingStock ? "Guardando..." : "Guardar stock"}</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
