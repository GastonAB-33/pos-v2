import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, ArrowRight, Plus, Search, Trash2 } from "lucide-react";
import { ModalCloseButton } from "@/components/ui/ModalCloseButton";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { searchAndRankProducts } from "@/utils/search";
import type { Product, ProductionStockItem } from "@/types/entities";

interface TransferItemDraft {
  productId: string;
  quantityStr: string;
}

interface TransferProductionStockModalProps {
  open: boolean;
  initialProduct: Product | null;
  initialDirection?: "to_production" | "to_general";
  products: Product[];
  productsById: Map<string, Product>;
  productionStockByProductId: Map<string, ProductionStockItem>;
  onClose: () => void;
  onConfirm: (params: {
    items: Array<{ product: Product; quantity: number }>;
    direction: "to_production" | "to_general";
    notes?: string;
  }) => { ok: boolean; error?: string };
}

export const TransferProductionStockModal = ({
  open,
  initialProduct,
  initialDirection = "to_production",
  products,
  productsById,
  productionStockByProductId,
  onClose,
  onConfirm,
}: TransferProductionStockModalProps) => {
  useBodyScrollLock(open);

  const [direction, setDirection] = useState<"to_production" | "to_general">(initialDirection);
  const [items, setItems] = useState<TransferItemDraft[]>([]);
  const [search, setSearch] = useState<string>("");
  const [highlightedIdx, setHighlightedIdx] = useState<number>(0);
  const [notes, setNotes] = useState<string>("");
  const [formError, setFormError] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const qtyRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    if (!open) return;
    setDirection(initialDirection);
    setItems(initialProduct ? [{ productId: initialProduct.id, quantityStr: "1" }] : []);
    setSearch("");
    setHighlightedIdx(0);
    setNotes("");
    setFormError(null);
    const timer = setTimeout(() => {
      if (initialProduct && qtyRefs.current[initialProduct.id]) {
        qtyRefs.current[initialProduct.id]?.focus();
        qtyRefs.current[initialProduct.id]?.select();
      } else {
        searchInputRef.current?.focus();
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [open, initialProduct, initialDirection]);

  const selectedIdsSet = useMemo(() => new Set(items.map((i) => i.productId)), [items]);

  const filteredProducts = useMemo(() => {
    const q = search.trim();
    if (!q) return [];
    return searchAndRankProducts(products, q, "all", undefined, 15);
  }, [products, search]);

  useEffect(() => {
    setHighlightedIdx(0);
  }, [search]);

  if (!open) return null;

  const handleAddProduct = (product: Product) => {
    setFormError(null);
    setItems((prev) => {
      if (prev.some((i) => i.productId === product.id)) {
        return prev;
      }
      return [...prev, { productId: product.id, quantityStr: "1" }];
    });
    setSearch("");
    setTimeout(() => {
      const qtyEl = qtyRefs.current[product.id];
      if (qtyEl) {
        qtyEl.focus();
        qtyEl.select();
      } else {
        searchInputRef.current?.focus();
      }
    }, 40);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      if (filteredProducts.length > 0) {
        e.preventDefault();
        setHighlightedIdx((prev) => (prev < filteredProducts.length - 1 ? prev + 1 : 0));
      }
    } else if (e.key === "ArrowUp") {
      if (filteredProducts.length > 0) {
        e.preventDefault();
        setHighlightedIdx((prev) => (prev > 0 ? prev - 1 : filteredProducts.length - 1));
      }
    } else if (e.key === "Enter") {
      if (filteredProducts.length > 0) {
        e.preventDefault();
        const target = filteredProducts[highlightedIdx] ?? filteredProducts[0];
        if (target) handleAddProduct(target);
      }
    }
  };

  const updateItemQty = (productId: string, quantityStr: string) => {
    setFormError(null);
    setItems((prev) =>
      prev.map((i) => (i.productId === productId ? { ...i, quantityStr } : i))
    );
  };

  const removeItem = (productId: string) => {
    setFormError(null);
    setItems((prev) => prev.filter((i) => i.productId !== productId));
  };

  const parsedItems = items
    .map((draft) => {
      const product = productsById.get(draft.productId);
      if (!product) return null;
      const qty = Math.max(0, Number(draft.quantityStr) || 0);
      const currentGeneral = Math.max(0, Number(product.stock_current) || 0);
      const currentProd = Math.max(
        0,
        Number(productionStockByProductId.get(product.id)?.quantity) || 0
      );
      const maxAvailable = direction === "to_production" ? currentGeneral : currentProd;
      const exceeds = qty > maxAvailable;
      const unitLabel = product.sale_mode === "weight" ? "kg" : "u.";
      const nextGeneral =
        direction === "to_production"
          ? Number(Math.max(0, currentGeneral - qty).toFixed(3))
          : Number((currentGeneral + qty).toFixed(3));
      const nextProd =
        direction === "to_production"
          ? Number((currentProd + qty).toFixed(3))
          : Number(Math.max(0, currentProd - qty).toFixed(3));

      return {
        product,
        qty,
        quantityStr: draft.quantityStr,
        currentGeneral,
        currentProd,
        nextGeneral,
        nextProd,
        maxAvailable,
        exceeds,
        unitLabel,
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const hasInvalidOrExcess =
    parsedItems.length === 0 ||
    parsedItems.some((p) => p.qty <= 0 || p.exceeds);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (parsedItems.length === 0) {
      setFormError("Agregá al menos un insumo para mover.");
      return;
    }
    const invalid = parsedItems.find((p) => p.qty <= 0);
    if (invalid) {
      setFormError(`Ingresá una cantidad mayor a 0 para "${invalid.product.name}".`);
      return;
    }
    const over = parsedItems.find((p) => p.exceeds);
    if (over) {
      setFormError(
        `"${over.product.name}" supera el stock disponible (${over.maxAvailable} ${over.unitLabel}).`
      );
      return;
    }

    const res = onConfirm({
      items: parsedItems.map((p) => ({ product: p.product, quantity: p.qty })),
      direction,
      notes,
    });

    if (res.ok) {
      onClose();
    } else if (res.error) {
      setFormError(res.error);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl sm:rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-blue-600/10 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
              <ArrowLeftRight size={20} />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                Apartar / Mover Stock de Producción
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Seleccioná uno o varios insumos e indicá la cantidad a transferir
              </p>
            </div>
          </div>
          <ModalCloseButton onClick={onClose} />
        </header>

        <form onSubmit={handleSubmit} autoComplete="off" className="flex flex-1 flex-col min-h-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {/* Selector de dirección */}
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-100 p-1 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
              <button
                type="button"
                onClick={() => {
                  setDirection("to_production");
                  setFormError(null);
                }}
                className={`rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer ${
                  direction === "to_production"
                    ? "bg-blue-600 text-white shadow-2xs"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                General → Producción
              </button>
              <button
                type="button"
                onClick={() => {
                  setDirection("to_general");
                  setFormError(null);
                }}
                className={`rounded-xl px-3 py-2 text-xs font-bold transition cursor-pointer ${
                  direction === "to_general"
                    ? "bg-blue-600 text-white shadow-2xs"
                    : "text-slate-600 dark:text-slate-300"
                }`}
              >
                Producción → General
              </button>
            </div>

            {formError && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                {formError}
              </div>
            )}

            {/* Buscador para agregar múltiples insumos */}
            <div className="relative space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Agregar insumos a la lista ({parsedItems.length} seleccionado{parsedItems.length === 1 ? "" : "s"})
              </label>
              <div className="relative">
                <Search
                  size={16}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Buscar por nombre o código (usá ↑↓ y Enter para sumar)..."
                  autoComplete="off"
                  data-lpignore="true"
                  className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 py-2.5 text-sm text-slate-900 shadow-2xs focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900/90 dark:text-white"
                />
              </div>

              {filteredProducts.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl divide-y divide-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:divide-slate-800">
                  {filteredProducts.map((p, idx) => {
                    const pUnit = p.sale_mode === "weight" ? "kg" : "u.";
                    const pProd = Number(productionStockByProductId.get(p.id)?.quantity) || 0;
                    const alreadyAdded = selectedIdsSet.has(p.id);
                    const isHighlighted = idx === highlightedIdx;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleAddProduct(p)}
                        onMouseEnter={() => setHighlightedIdx(idx)}
                        className={`flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs transition cursor-pointer ${
                          isHighlighted
                            ? "bg-blue-50 dark:bg-slate-800"
                            : "hover:bg-slate-50 dark:hover:bg-slate-800/60"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 dark:text-white truncate">
                            {p.name}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            General: {p.stock_current} {pUnit} • Prod.: {pProd} {pUnit}
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold shrink-0 ${
                            alreadyAdded
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : "bg-blue-600 text-white"
                          }`}
                        >
                          <Plus size={12} />
                          {alreadyAdded ? "En lista" : "Agregar"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Lista de productos seleccionados */}
            <div className="rounded-2xl border border-slate-200/90 bg-slate-50/70 divide-y divide-slate-200/80 dark:border-slate-800 dark:bg-slate-800/40 dark:divide-slate-800">
              {parsedItems.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Buscá arriba los insumos que querés {direction === "to_production" ? "apartar a Producción" : "devolver a Ventas"}. Podés agregar varios a la vez.
                </div>
              ) : (
                parsedItems.map((row) => (
                  <div key={row.product.id} className="p-3 sm:p-3.5 space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white truncate">
                          {row.product.name}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            General: {row.currentGeneral}
                            <ArrowRight size={10} />
                            <strong
                              className={
                                direction === "to_production"
                                  ? "text-amber-600 dark:text-amber-400"
                                  : "text-emerald-600 dark:text-emerald-400"
                              }
                            >
                              {row.nextGeneral} {row.unitLabel}
                            </strong>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            Prod.: {row.currentProd}
                            <ArrowRight size={10} />
                            <strong
                              className={
                                direction === "to_production"
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-amber-600 dark:text-amber-400"
                              }
                            >
                              {row.nextProd} {row.unitLabel}
                            </strong>
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="flex items-center gap-1.5">
                          <input
                            ref={(el) => {
                              qtyRefs.current[row.product.id] = el;
                            }}
                            type="number"
                            step="any"
                            min="0.001"
                            value={row.quantityStr}
                            onChange={(e) => updateItemQty(row.product.id, e.target.value)}
                            autoComplete="off"
                            data-lpignore="true"
                            className={`w-24 rounded-xl border px-2.5 py-1.5 text-right text-sm font-bold font-mono focus:outline-none focus:ring-2 ${
                              row.exceeds
                                ? "border-rose-400 bg-rose-50 text-rose-700 focus:ring-rose-500/20 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-300"
                                : "border-slate-300 bg-white text-slate-900 focus:border-blue-500 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                            }`}
                          />
                          <span className="text-xs font-mono font-semibold text-slate-600 dark:text-slate-300 w-6">
                            {row.unitLabel}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => removeItem(row.product.id)}
                          className="!rounded-full p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/30 dark:hover:text-rose-400 transition cursor-pointer"
                          title="Quitar de la lista"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>

                    {row.exceeds && (
                      <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                        Supera el stock disponible ({row.maxAvailable} {row.unitLabel}).
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Nota general del movimiento */}
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Nota del movimiento <span className="font-normal text-slate-400">(opcional)</span>
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ej: Compra factura #123 - reposición cocina"
                autoComplete="off"
                data-lpignore="true"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 shadow-2xs focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900/90 dark:text-white"
              />
            </div>
          </div>

          <footer className="flex items-center justify-between gap-2.5 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {parsedItems.length > 0
                ? `${parsedItems.length} producto${parsedItems.length === 1 ? "" : "s"} listo${parsedItems.length === 1 ? "" : "s"} para mover`
                : "Sin productos seleccionados"}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={hasInvalidOrExcess}
                className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50 transition cursor-pointer"
              >
                Confirmar ({parsedItems.length})
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
};
