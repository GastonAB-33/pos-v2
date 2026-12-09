import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, BookmarkCheck, Check, ChevronDown, Copy, Loader2, PackageCheck, Search, ShoppingBag, Truck, X } from "lucide-react";
import { ModalCloseButton } from "@/components/ui/ModalCloseButton";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { purchasesService, type SupplierReorderHistoryItem } from "@/services/purchases.service";
import { WhatsAppIcon } from "@/components/brand/WhatsAppIcon";
import { cleanPhoneForWhatsApp, openWhatsAppChat } from "@/utils/whatsapp-voucher.utils";
import type { Product, PurchaseOrder, PurchaseOrderItem, Supplier } from "@/types/entities";

interface SupplierReorderModalProps {
  open: boolean;
  tenantId: string | null;
  suppliers: Supplier[];
  initialSupplierId?: string | null;
  products: Product[];
  pendingOrders?: PurchaseOrder[];
  canWrite: boolean;
  onClose: () => void;
  onSaveOrder: (payload: {
    supplierId: string;
    supplierName: string;
    items: PurchaseOrderItem[];
  }) => Promise<void> | void;
}

interface ReorderRow {
  product: Product;
  status: "out" | "low" | "ok";
  lastPurchasedQty: number | null;
  lastUnitCost: number | null;
  lastPurchasedAt: string | null;
  suggestedQty: number;
}

const currency = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  maximumFractionDigits: 2,
});

export const SupplierReorderModal = ({
  open,
  tenantId,
  suppliers,
  initialSupplierId,
  products,
  pendingOrders = [],
  canWrite,
  onClose,
  onSaveOrder,
}: SupplierReorderModalProps) => {
  useBodyScrollLock(open);

  const [selectedSupplierId, setSelectedSupplierId] = useState<string>("");
  const [supplierQuery, setSupplierQuery] = useState<string>("");
  const [isSupplierDropdownOpen, setIsSupplierDropdownOpen] = useState<boolean>(false);
  const [highlightedSupplierIdx, setHighlightedSupplierIdx] = useState<number>(0);
  const supplierDropdownRef = useRef<HTMLDivElement | null>(null);
  const [search, setSearch] = useState<string>("");
  const [onlyMissing, setOnlyMissing] = useState<boolean>(true);
  const [isLoadingItems, setIsLoadingItems] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [supplierHistoryItems, setSupplierHistoryItems] = useState<
    SupplierReorderHistoryItem[]
  >([]);
  const [selectedQtyByProduct, setSelectedQtyByProduct] = useState<Record<string, number>>({});
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [copiedMsg, setCopiedMsg] = useState<boolean>(false);

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => s.id === selectedSupplierId) ?? null,
    [suppliers, selectedSupplierId]
  );

  const sortedSuppliers = useMemo(
    () => [...suppliers].sort((a, b) => a.name.localeCompare(b.name, "es-AR")),
    [suppliers]
  );

  const filteredSuppliers = useMemo(() => {
    const q = supplierQuery.trim().toLowerCase();
    // Si coincide exactamente con el proveedor ya seleccionado, mostrar toda la lista para permitir cambiar fácilmente
    if (!q || (selectedSupplier && q === selectedSupplier.name.trim().toLowerCase())) {
      return sortedSuppliers;
    }
    return sortedSuppliers.filter((s) => {
      const name = s.name.toLowerCase();
      const taxId = (s.tax_id ?? "").toLowerCase();
      const phone = (s.phone ?? "").toLowerCase();
      return name.includes(q) || taxId.includes(q) || phone.includes(q);
    });
  }, [sortedSuppliers, supplierQuery, selectedSupplier]);

  useEffect(() => {
    if (!open) return;
    const initialId = initialSupplierId || "";
    const initialSup = suppliers.find((s) => s.id === initialId) ?? null;
    setSelectedSupplierId(initialId);
    setSupplierQuery(initialSup?.name ?? "");
    setIsSupplierDropdownOpen(false);
    setHighlightedSupplierIdx(0);
    setSearch("");
    setOnlyMissing(true);
    setCopiedMsg(false);
  }, [open, initialSupplierId, suppliers]);

  useEffect(() => {
    if (!isSupplierDropdownOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (
        supplierDropdownRef.current &&
        !supplierDropdownRef.current.contains(event.target as Node)
      ) {
        setIsSupplierDropdownOpen(false);
        setSupplierQuery(selectedSupplier?.name ?? "");
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isSupplierDropdownOpen, selectedSupplier]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (isSupplierDropdownOpen) {
          setIsSupplierDropdownOpen(false);
          setSupplierQuery(selectedSupplier?.name ?? "");
          return;
        }
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, isSupplierDropdownOpen, selectedSupplier]);

  // Consultar vía RPC liviana (1 fila por producto) con fallback a las últimas 50 compras del proveedor
  useEffect(() => {
    if (!open || !tenantId || !selectedSupplierId) {
      setSupplierHistoryItems([]);
      return;
    }

    let active = true;
    setIsLoadingItems(true);

    purchasesService
      .getReorderProductsBySupplier(tenantId, selectedSupplierId)
      .then((items) => {
        if (!active) return;
        setSupplierHistoryItems(items);
      })
      .catch(() => {
        if (active) setSupplierHistoryItems([]);
      })
      .finally(() => {
        if (active) setIsLoadingItems(false);
      });

    return () => {
      active = false;
    };
  }, [open, tenantId, selectedSupplierId]);

  const productsById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  // Construir ranking priorizado de productos del proveedor
  const rows = useMemo<ReorderRow[]>(() => {
    if (!selectedSupplierId) return [];

    const historyByProduct = new Map<
      string,
      { lastQty: number; lastCost: number; lastDate: string }
    >();

    for (const item of supplierHistoryItems) {
      if (!item.product_id || historyByProduct.has(item.product_id)) continue;
      historyByProduct.set(item.product_id, {
        lastQty: Number(item.last_qty) || 1,
        lastCost: Number(item.last_cost) || 0,
        lastDate: item.last_date,
      });
    }

    const supplierNorm = (selectedSupplier?.name || "").trim().toLowerCase();
    const candidateIds = new Set<string>(historyByProduct.keys());

    if (supplierNorm) {
      for (const p of products) {
        if (p.is_active !== false && (p.supplier || "").trim().toLowerCase() === supplierNorm) {
          candidateIds.add(p.id);
        }
      }
    }

    const list: ReorderRow[] = [];
    for (const pid of candidateIds) {
      const product = productsById.get(pid);
      if (!product || product.is_active === false) continue;

      const hist = historyByProduct.get(pid);
      const stock = Number(product.stock_current) || 0;
      const minStock = product.stock_min != null ? Number(product.stock_min) : null;
      const maxStock = product.stock_max != null ? Number(product.stock_max) : null;

      let status: ReorderRow["status"] = "ok";
      if (stock <= 0) {
        status = "out";
      } else if (minStock != null && stock <= minStock) {
        status = "low";
      }

      let suggestedQty = 1;
      if (maxStock != null && maxStock > stock) {
        suggestedQty = Number((maxStock - stock).toFixed(3));
      } else if (hist && hist.lastQty > 0) {
        suggestedQty = hist.lastQty;
      } else if (minStock != null && minStock > 0) {
        suggestedQty = Math.max(1, Number((minStock * 2 - stock).toFixed(3)));
      }

      list.push({
        product,
        status,
        lastPurchasedQty: hist?.lastQty ?? null,
        lastUnitCost: hist?.lastCost ?? null,
        lastPurchasedAt: hist?.lastDate ?? null,
        suggestedQty,
      });
    }

    const priority: Record<ReorderRow["status"], number> = { out: 0, low: 1, ok: 2 };
    return list.sort((a, b) => {
      if (priority[a.status] !== priority[b.status]) {
        return priority[a.status] - priority[b.status];
      }
      return a.product.name.localeCompare(b.product.name, "es-AR");
    });
  }, [selectedSupplierId, selectedSupplier?.name, supplierHistoryItems, products, productsById]);

  const pendingByProductId = useMemo(() => {
    const map = new Map<
      string,
      Array<{ orderNumber: string; supplierName: string; quantity: number }>
    >();
    for (const order of pendingOrders) {
      if (order.status !== "pending") continue;
      for (const item of order.items) {
        const list = map.get(item.product_id) ?? [];
        list.push({
          orderNumber: order.order_number,
          supplierName: order.supplier_name_snapshot,
          quantity: item.ordered_quantity,
        });
        map.set(item.product_id, list);
      }
    }
    return map;
  }, [pendingOrders]);

  // Inicializar cantidades sugeridas y pre-tildar faltantes (excepto si ya están en un pedido pendiente)
  useEffect(() => {
    const nextQty: Record<string, number> = {};
    const nextChecked: Record<string, boolean> = {};
    for (const r of rows) {
      nextQty[r.product.id] = r.suggestedQty;
      const alreadyOrdered = pendingByProductId.has(r.product.id);
      nextChecked[r.product.id] = r.status !== "ok" && !alreadyOrdered;
    }
    setSelectedQtyByProduct(nextQty);
    setCheckedIds(nextChecked);
  }, [rows, pendingByProductId]);

  const missingCount = useMemo(
    () => rows.filter((r) => r.status !== "ok").length,
    [rows]
  );

  const visibleRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (onlyMissing && r.status === "ok") return false;
      if (term) {
        const matchName = r.product.name.toLowerCase().includes(term);
        const matchCode = (r.product.code || "").toLowerCase().includes(term);
        if (!matchName && !matchCode) return false;
      }
      return true;
    });
  }, [rows, onlyMissing, search]);

  const selectedItems = useMemo(() => {
    return rows
      .filter((r) => checkedIds[r.product.id] && (selectedQtyByProduct[r.product.id] ?? 0) > 0)
      .map((r) => ({
        row: r,
        quantity: selectedQtyByProduct[r.product.id] ?? r.suggestedQty,
      }));
  }, [rows, checkedIds, selectedQtyByProduct]);

  if (!open) return null;

  const buildOrderText = () => {
    const header = `Hola${selectedSupplier ? ` ${selectedSupplier.name}` : ""}, te paso nuestro pedido:`;
    const lines = selectedItems.map(({ row, quantity }) => {
      const unit = row.product.sale_mode === "weight" ? "kg" : "u.";
      return `• ${quantity} ${unit} — ${row.product.name}`;
    });
    return `${header}\n\n${lines.join("\n")}`;
  };

  const handleCopyOrder = async () => {
    if (selectedItems.length === 0) return;
    try {
      await navigator.clipboard.writeText(buildOrderText());
      setCopiedMsg(true);
      setTimeout(() => setCopiedMsg(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleSendWhatsApp = () => {
    if (selectedItems.length === 0) return;
    const phone = cleanPhoneForWhatsApp(selectedSupplier?.phone);
    openWhatsAppChat(phone || "", buildOrderText());
  };

  const handleSaveOrder = async () => {
    if (!canWrite || !selectedSupplier || selectedItems.length === 0 || isSaving) return;
    setIsSaving(true);
    try {
      await onSaveOrder({
        supplierId: selectedSupplier.id,
        supplierName: selectedSupplier.name,
        items: selectedItems.map(({ row, quantity }) => ({
          product_id: row.product.id,
          product_name: row.product.name,
          sale_mode: row.product.sale_mode === "weight" ? "weight" : "unit",
          ordered_quantity: quantity,
          estimated_unit_cost: row.lastUnitCost ?? row.product.cost_price,
        })),
      });
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl sm:rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-blue-600/10 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
              <ShoppingBag size={20} />
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                Pedido al Proveedor
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Productos habituales ordenados por falta de stock y mínimo configurado
              </p>
            </div>
          </div>
          <ModalCloseButton onClick={onClose} />
        </header>

        {/* Controles minimalistas */}
        <div className="border-b border-slate-200 bg-slate-50/70 px-4 sm:px-5 py-3 space-y-2.5 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div ref={supplierDropdownRef} className="relative">
              <Truck
                size={15}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={supplierQuery}
                onFocus={() => {
                  setIsSupplierDropdownOpen(true);
                  setHighlightedSupplierIdx(0);
                }}
                onChange={(e) => {
                  setSupplierQuery(e.target.value);
                  setIsSupplierDropdownOpen(true);
                  setHighlightedSupplierIdx(0);
                }}
                onKeyDown={(e) => {
                  if (!isSupplierDropdownOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
                    setIsSupplierDropdownOpen(true);
                    return;
                  }
                  if (!isSupplierDropdownOpen || filteredSuppliers.length === 0) return;
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setHighlightedSupplierIdx((prev) =>
                      prev + 1 >= filteredSuppliers.length ? 0 : prev + 1
                    );
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setHighlightedSupplierIdx((prev) =>
                      prev - 1 < 0 ? filteredSuppliers.length - 1 : prev - 1
                    );
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    const picked = filteredSuppliers[highlightedSupplierIdx];
                    if (picked) {
                      setSelectedSupplierId(picked.id);
                      setSupplierQuery(picked.name);
                      setIsSupplierDropdownOpen(false);
                    }
                  }
                }}
                placeholder={
                  suppliers.length === 0
                    ? "Sin proveedores cargados"
                    : "Buscar o seleccionar proveedor..."
                }
                disabled={suppliers.length === 0}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                data-lpignore="true"
                className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-16 py-2 text-sm font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900/90 dark:text-white dark:placeholder:text-slate-500"
              />
              <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
                {(selectedSupplierId || supplierQuery) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSupplierId("");
                      setSupplierQuery("");
                      setIsSupplierDropdownOpen(true);
                      setHighlightedSupplierIdx(0);
                    }}
                    title="Limpiar proveedor"
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsSupplierDropdownOpen((prev) => !prev);
                    setHighlightedSupplierIdx(0);
                  }}
                  disabled={suppliers.length === 0}
                  title="Ver todos los proveedores"
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer disabled:opacity-40"
                >
                  <ChevronDown
                    size={15}
                    className={`transition-transform ${isSupplierDropdownOpen ? "rotate-180" : ""}`}
                  />
                </button>
              </div>

              {isSupplierDropdownOpen && suppliers.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-64 overflow-y-auto rounded-2xl border border-slate-200/90 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                  <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 flex items-center justify-between">
                    <span>Proveedores ({filteredSuppliers.length})</span>
                    {supplierQuery.trim() &&
                      selectedSupplier &&
                      supplierQuery.trim().toLowerCase() === selectedSupplier.name.trim().toLowerCase() && (
                        <span className="normal-case font-medium text-blue-600 dark:text-blue-400">
                          Mostrando todos
                        </span>
                      )}
                  </div>
                  {filteredSuppliers.length === 0 ? (
                    <div className="px-3 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                      No se encontraron proveedores para "{supplierQuery}".
                    </div>
                  ) : (
                    filteredSuppliers.map((s, idx) => {
                      const isSelected = s.id === selectedSupplierId;
                      const isHighlighted = idx === highlightedSupplierIdx;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onMouseEnter={() => setHighlightedSupplierIdx(idx)}
                          onClick={() => {
                            setSelectedSupplierId(s.id);
                            setSupplierQuery(s.name);
                            setIsSupplierDropdownOpen(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition cursor-pointer ${
                            isHighlighted
                              ? "bg-blue-50 text-blue-900 dark:bg-blue-950/60 dark:text-blue-100"
                              : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800/70"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="font-semibold truncate">{s.name}</p>
                            {(s.tax_id || s.phone) && (
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {[s.tax_id ? `CUIT: ${s.tax_id}` : null, s.phone]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            )}
                          </div>
                          {isSelected && (
                            <Check size={14} className="shrink-0 text-blue-600 dark:text-blue-400" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            <div className="relative">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar producto..."
                autoComplete="off"
                data-lpignore="true"
                className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900/90 dark:text-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setOnlyMissing(true)}
                className={`rounded-full px-3 py-1 font-semibold transition cursor-pointer ${
                  onlyMissing
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : "bg-white text-slate-600 border border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700"
                }`}
              >
                Solo faltantes ({missingCount})
              </button>
              <button
                type="button"
                onClick={() => setOnlyMissing(false)}
                className={`rounded-full px-3 py-1 font-semibold transition cursor-pointer ${
                  !onlyMissing
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : "bg-white text-slate-600 border border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700"
                }`}
              >
                Todos ({rows.length})
              </button>
            </div>

            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Seleccionados: <strong className="text-slate-900 dark:text-white">{selectedItems.length}</strong>
            </span>
          </div>
        </div>

        {/* Lista de productos */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2">
          {!selectedSupplierId ? (
            <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center space-y-1.5 dark:border-slate-800">
              <ShoppingBag size={28} className="mx-auto text-slate-400" />
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                Seleccioná un proveedor para armar el pedido
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Vas a ver los productos que le comprás habitualmente ordenados por falta de stock.
              </p>
            </div>
          ) : isLoadingItems ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 size={16} className="animate-spin" />
              Analizando compras anteriores y stock...
            </div>
          ) : visibleRows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center space-y-1.5 dark:border-slate-800">
              <PackageCheck size={28} className="mx-auto text-slate-400" />
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                {rows.length === 0
                  ? "Todavía no hay compras registradas a este proveedor"
                  : onlyMissing
                  ? "No hay productos faltantes ni bajo mínimo para este proveedor"
                  : "No hay coincidencias con tu búsqueda"}
              </p>
              {rows.length > 0 && onlyMissing && (
                <button
                  type="button"
                  onClick={() => setOnlyMissing(false)}
                  className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                >
                  Ver los {rows.length} productos del proveedor
                </button>
              )}
            </div>
          ) : (
            visibleRows.map((row) => {
              const unit = row.product.sale_mode === "weight" ? "kg" : "u.";
              const isChecked = Boolean(checkedIds[row.product.id]);
              const qtyVal = selectedQtyByProduct[row.product.id] ?? row.suggestedQty;
              const pendingMatches = pendingByProductId.get(row.product.id) ?? [];

              return (
                <div
                  key={row.product.id}
                  className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 transition ${
                    isChecked
                      ? "border-blue-300 bg-blue-50/40 dark:border-blue-800/80 dark:bg-blue-950/20"
                      : "border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900"
                  }`}
                >
                  <label className="flex items-start gap-2.5 min-w-0 flex-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={(e) =>
                        setCheckedIds((prev) => ({
                          ...prev,
                          [row.product.id]: e.target.checked,
                        }))
                      }
                      className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0 ${
                            row.status === "out"
                              ? "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                              : row.status === "low"
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                              : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                          }`}
                        >
                          {row.status === "out"
                            ? "Sin stock"
                            : row.status === "low"
                            ? "Stock bajo"
                            : "OK"}
                        </span>
                        <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 break-words">
                          {row.product.name}
                        </p>
                      </div>
                      <p className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        Stock: <strong className="text-slate-700 dark:text-slate-200">{row.product.stock_current} {unit}</strong>
                        {row.product.stock_min != null ? ` (Mín: ${row.product.stock_min})` : ""}
                        {row.lastPurchasedQty != null
                          ? ` • Últ. compra: ${row.lastPurchasedQty} ${unit} (${currency.format(
                              row.lastUnitCost ?? row.product.cost_price
                            )})`
                          : ""}
                      </p>
                      {pendingMatches.length > 0 && (
                        <div className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-amber-300/80 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-700/70 dark:bg-amber-950/50 dark:text-amber-300">
                          <AlertTriangle size={12} className="shrink-0" />
                          <span>
                            Ya pedido:{" "}
                            {pendingMatches
                              .map((m) => `${m.quantity} ${unit} (${m.orderNumber} • ${m.supplierName})`)
                              .join(", ")}
                          </span>
                        </div>
                      )}
                    </div>
                  </label>

                  <div className="flex items-center justify-end gap-1.5 shrink-0 pl-6 sm:pl-0">
                    <span className="text-[11px] text-slate-400">Pedir:</span>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={qtyVal}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setSelectedQtyByProduct((prev) => ({
                          ...prev,
                          [row.product.id]: Number.isFinite(val) ? val : 0,
                        }));
                        if (Number.isFinite(val) && val > 0 && !isChecked) {
                          setCheckedIds((prev) => ({ ...prev, [row.product.id]: true }));
                        }
                      }}
                      autoComplete="off"
                      data-lpignore="true"
                      className="w-18 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-right font-mono text-xs font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                    />
                    <span className="text-[11px] font-mono text-slate-500 w-5">{unit}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyOrder}
              disabled={selectedItems.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              {copiedMsg ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
              {copiedMsg ? "Copiado" : "Copiar pedido"}
            </button>
            <button
              type="button"
              onClick={handleSendWhatsApp}
              disabled={selectedItems.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-40 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 transition cursor-pointer"
            >
              <WhatsAppIcon className="h-3.5 w-3.5" />
              WhatsApp
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              Cerrar
            </button>
            {canWrite && (
              <button
                type="button"
                onClick={() => void handleSaveOrder()}
                disabled={selectedItems.length === 0 || isSaving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-40 transition cursor-pointer"
              >
                {isSaving ? <Loader2 size={14} className="animate-spin" /> : <BookmarkCheck size={14} />}
                {isSaving ? "Guardando..." : `Guardar pedido (${selectedItems.length})`}
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
};
