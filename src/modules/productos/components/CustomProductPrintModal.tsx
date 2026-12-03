import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownAZ,
  Check,
  CheckSquare,
  ListFilter,
  Plus,
  Printer,
  Search,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { ModalCloseButton } from "@/components/ui/ModalCloseButton";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { normalizeSearchQuery, searchAndRankProducts } from "@/utils/search";
import type { ProductViewModel } from "@/modules/productos/types/product.types";

export type PrintColumnKey =
  | "nombre"
  | "codigo_barras"
  | "codigo_producto"
  | "precio_costo"
  | "precio_venta"
  | "categoria"
  | "subcategoria"
  | "stock";

export type PrintSortOrder =
  | "alpha_asc"
  | "alpha_desc"
  | "code_asc"
  | "barcode_asc"
  | "category_alpha"
  | "price_asc"
  | "price_desc";

interface CustomProductPrintModalProps {
  open: boolean;
  products: ProductViewModel[];
  categories: string[];
  subcategories: string[];
  tradeName?: string;
  onClose: () => void;
}

const COLUMN_OPTIONS: Array<{ key: PrintColumnKey; label: string }> = [
  { key: "nombre", label: "Nombre" },
  { key: "codigo_barras", label: "Código de barra" },
  { key: "codigo_producto", label: "Código de producto" },
  { key: "precio_costo", label: "Precio costo" },
  { key: "precio_venta", label: "Precio venta" },
  { key: "categoria", label: "Categoría" },
  { key: "subcategoria", label: "Subcategoría" },
  { key: "stock", label: "Stock actual" },
];

const SORT_OPTIONS: Array<{ value: PrintSortOrder; label: string }> = [
  { value: "alpha_asc", label: "Orden alfabético (A → Z)" },
  { value: "alpha_desc", label: "Orden alfabético (Z → A)" },
  { value: "code_asc", label: "Por código de producto (numérico / asc.)" },
  { value: "barcode_asc", label: "Por código de barras" },
  { value: "category_alpha", label: "Por categoría y nombre" },
  { value: "price_asc", label: "Por precio de venta (menor a mayor)" },
  { value: "price_desc", label: "Por precio de venta (mayor a menor)" },
];

const currency = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const compareCodesNaturally = (a: string, b: string): number => {
  const cleanA = (a || "").trim();
  const cleanB = (b || "").trim();
  if (!cleanA && !cleanB) return 0;
  if (!cleanA) return 1;
  if (!cleanB) return -1;
  return cleanA.localeCompare(cleanB, "es-AR", { numeric: true, sensitivity: "base" });
};

export const CustomProductPrintModal = ({
  open,
  products,
  categories,
  subcategories,
  tradeName,
  onClose,
}: CustomProductPrintModalProps) => {
  useBodyScrollLock(open);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [categoryQuery, setCategoryQuery] = useState("");
  const [isCategoryDropdownOpen, setIsCategoryDropdownOpen] = useState(false);
  const [subcategoryFilter, setSubcategoryFilter] = useState("");
  const [subcategoryQuery, setSubcategoryQuery] = useState("");
  const [isSubcategoryDropdownOpen, setIsSubcategoryDropdownOpen] = useState(false);
  const [saleModeFilter, setSaleModeFilter] = useState<"all" | "unit" | "weight">("all");
  const [onlyWithProductCode, setOnlyWithProductCode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [listTitle, setListTitle] = useState("Lista de Productos");
  const [sortOrder, setSortOrder] = useState<PrintSortOrder>("alpha_asc");
  const [selectedColumns, setSelectedColumns] = useState<Record<PrintColumnKey, boolean>>({
    nombre: true,
    codigo_barras: true,
    codigo_producto: false,
    precio_costo: false,
    precio_venta: true,
    categoria: true,
    subcategoria: false,
    stock: false,
  });

  useEffect(() => {
    if (!open) return;
    setSearch("");
  }, [open]);

  const productsById = useMemo(
    () => new Map(products.map((p) => [p.entity.id, p])),
    [products]
  );

  const matchingCategories = useMemo(() => {
    const q = normalizeSearchQuery(categoryQuery);
    if (!q) return [];
    return categories
      .filter((c) => normalizeSearchQuery(c).includes(q))
      .slice(0, 15);
  }, [categories, categoryQuery]);

  const matchingSubcategories = useMemo(() => {
    const q = normalizeSearchQuery(subcategoryQuery);
    if (!q) return [];
    return subcategories
      .filter((s) => normalizeSearchQuery(s).includes(q))
      .slice(0, 15);
  }, [subcategories, subcategoryQuery]);

  // Filtrado del catálogo disponible
  const filteredCatalog = useMemo(() => {
    let base = products;

    if (categoryFilter) {
      base = base.filter((p) => p.categoria === categoryFilter);
    } else if (categoryQuery.trim()) {
      const qCat = normalizeSearchQuery(categoryQuery);
      base = base.filter((p) => normalizeSearchQuery(p.categoria).includes(qCat));
    }

    if (subcategoryFilter) {
      base = base.filter((p) => p.subcategoria === subcategoryFilter);
    } else if (subcategoryQuery.trim()) {
      const qSub = normalizeSearchQuery(subcategoryQuery);
      base = base.filter((p) => normalizeSearchQuery(p.subcategoria).includes(qSub));
    }

    if (saleModeFilter !== "all") {
      base = base.filter((p) => p.saleMode === saleModeFilter);
    }

    if (onlyWithProductCode) {
      base = base.filter((p) => Boolean(p.codigoProducto && p.codigoProducto.trim().length > 0));
    }

    const q = search.trim();
    if (!q) {
      return [...base].sort((a, b) => a.nombre.localeCompare(b.nombre, "es-AR"));
    }

    const rankedEntities = searchAndRankProducts(
      base.map((b) => ({
        id: b.entity.id,
        name: b.nombre,
        code: b.codigoProducto,
        barcode: b.codigoBarras,
        category: b.categoria,
        subcategory: b.subcategoria,
        brand: b.entity.brand,
        supplier: b.proveedor,
        sale_mode: b.saleMode,
      })),
      q,
      "all",
      undefined,
      200
    );

    return rankedEntities
      .map((item) => productsById.get(item.id))
      .filter((p): p is ProductViewModel => Boolean(p));
  }, [
    products,
    categoryFilter,
    categoryQuery,
    subcategoryFilter,
    subcategoryQuery,
    saleModeFilter,
    onlyWithProductCode,
    search,
    productsById,
  ]);

  // Productos seleccionados ordenados según preferencia
  const orderedSelectedProducts = useMemo(() => {
    const list = Array.from(selectedIds)
      .map((id) => productsById.get(id))
      .filter((p): p is ProductViewModel => Boolean(p));

    list.sort((a, b) => {
      switch (sortOrder) {
        case "alpha_desc":
          return b.nombre.localeCompare(a.nombre, "es-AR");
        case "code_asc": {
          const cmp = compareCodesNaturally(a.codigoProducto, b.codigoProducto);
          return cmp !== 0 ? cmp : a.nombre.localeCompare(b.nombre, "es-AR");
        }
        case "barcode_asc": {
          const cmp = compareCodesNaturally(a.codigoBarras, b.codigoBarras);
          return cmp !== 0 ? cmp : a.nombre.localeCompare(b.nombre, "es-AR");
        }
        case "category_alpha": {
          const catCmp = (a.categoria || "Sin categoría").localeCompare(
            b.categoria || "Sin categoría",
            "es-AR"
          );
          return catCmp !== 0 ? catCmp : a.nombre.localeCompare(b.nombre, "es-AR");
        }
        case "price_asc":
          return a.precioFinal - b.precioFinal;
        case "price_desc":
          return b.precioFinal - a.precioFinal;
        case "alpha_asc":
        default:
          return a.nombre.localeCompare(b.nombre, "es-AR");
      }
    });

    return list;
  }, [selectedIds, productsById, sortOrder]);

  if (!open) return null;

  const activeColumns = COLUMN_OPTIONS.filter((c) => selectedColumns[c.key]);

  const toggleProduct = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleAddFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const p of filteredCatalog) {
        next.add(p.entity.id);
      }
      return next;
    });
  };

  const handleRemoveFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const p of filteredCatalog) {
        next.delete(p.entity.id);
      }
      return next;
    });
  };

  const toggleColumn = (key: PrintColumnKey) => {
    setSelectedColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handlePrintPdf = () => {
    if (orderedSelectedProducts.length === 0 || activeColumns.length === 0) return;

    const nowFormatted = new Intl.DateTimeFormat("es-AR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date());

    const headerCells = activeColumns
      .map((col) => {
        const isNumeric =
          col.key === "precio_costo" || col.key === "precio_venta" || col.key === "stock";
        return `<th class="${isNumeric ? "num" : ""}">${escapeHtml(col.label)}</th>`;
      })
      .join("");

    const bodyRows = orderedSelectedProducts
      .map((p, index) => {
        const cells = activeColumns
          .map((col) => {
            switch (col.key) {
              case "nombre":
                return `<td class="name">${escapeHtml(p.nombre)}${
                  p.saleMode === "weight" ? ' <span class="badge">Pesable</span>' : ""
                }</td>`;
              case "codigo_barras":
                return `<td class="mono">${escapeHtml(p.codigoBarras || "-")}</td>`;
              case "codigo_producto":
                return `<td class="mono">${escapeHtml(p.codigoProducto || "-")}</td>`;
              case "precio_costo":
                return `<td class="num mono">${escapeHtml(currency.format(p.precioCosto))}</td>`;
              case "precio_venta":
                return `<td class="num mono bold">${escapeHtml(currency.format(p.precioFinal))}</td>`;
              case "categoria":
                return `<td>${escapeHtml(p.categoria || "-")}</td>`;
              case "subcategoria":
                return `<td>${escapeHtml(p.subcategoria || "-")}</td>`;
              case "stock":
                return `<td class="num mono">${escapeHtml(
                  `${p.stock.toLocaleString("es-AR")} ${p.saleMode === "weight" ? "kg" : "u."}`
                )}</td>`;
              default:
                return "<td></td>";
            }
          })
          .join("");
        return `<tr class="${index % 2 === 1 ? "alt" : ""}">${cells}</tr>`;
      })
      .join("");

    const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(listTitle.trim() || "Lista de Productos")}</title>
  <style>
    @page { size: A4 portrait; margin: 14mm 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 0;
      font-size: 11px;
      line-height: 1.35;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 8px;
      margin-bottom: 12px;
    }
    .brand {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #475569;
      margin-bottom: 2px;
    }
    h1 {
      margin: 0;
      font-size: 18px;
      font-weight: 800;
      color: #0f172a;
    }
    .meta {
      text-align: right;
      font-size: 10px;
      color: #475569;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    thead {
      display: table-header-group;
    }
    th {
      background: #f1f5f9;
      color: #334155;
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      text-align: left;
      padding: 6px 7px;
      border-top: 1px solid #cbd5e1;
      border-bottom: 1.5px solid #94a3b8;
    }
    td {
      padding: 5px 7px;
      border-bottom: 1px solid #e2e8f0;
      vertical-align: middle;
    }
    tr { page-break-inside: avoid; }
    tr.alt td { background: #f8fafc; }
    .num { text-align: right; white-space: nowrap; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10.5px; }
    .bold { font-weight: 700; }
    .name { font-weight: 600; }
    .badge {
      display: inline-block;
      margin-left: 4px;
      padding: 1px 4px;
      font-size: 8.5px;
      font-weight: 700;
      border-radius: 4px;
      background: #fef3c7;
      color: #92400e;
      border: 1px solid #fcd34d;
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      ${tradeName ? `<div class="brand">${escapeHtml(tradeName)}</div>` : ""}
      <h1>${escapeHtml(listTitle.trim() || "Lista de Productos")}</h1>
    </div>
    <div class="meta">
      <div>Fecha: ${escapeHtml(nowFormatted)}</div>
      <div>Total: <strong>${orderedSelectedProducts.length}</strong> producto${
      orderedSelectedProducts.length === 1 ? "" : "s"
    }</div>
    </div>
  </div>
  <table>
    <thead><tr>${headerCells}</tr></thead>
    <tbody>${bodyRows}</tbody>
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

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      return;
    }

    doc.open();
    doc.write(html);
    doc.close();

    window.setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 1500);
    }, 150);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-2.5 sm:p-4">
      <div className="flex max-h-[93vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl sm:rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-6 sm:py-4 dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-blue-600/10 text-blue-600 dark:bg-blue-500/20 dark:text-blue-400">
              <Printer size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                Imprimir Lista Personalizada (PDF)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Filtrá y elegí productos, qué columnas mostrar y el orden de impresión
              </p>
            </div>
          </div>
          <ModalCloseButton onClick={onClose} />
        </header>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5">
            {/* Columna Izquierda: Filtros y Selección de Productos */}
            <div className="lg:col-span-7 flex flex-col space-y-3">
              <div className="rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    <ListFilter size={14} className="text-blue-600 dark:text-blue-400" />
                    1. Filtrar y seleccionar productos
                  </span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {filteredCatalog.length} encontrado{filteredCatalog.length === 1 ? "" : "s"}
                  </span>
                </div>

                {/* Buscador */}
                <div className="relative">
                  <Search
                    size={15}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar por nombre, código o código de barras..."
                    autoComplete="off"
                    data-lpignore="true"
                    className="w-full rounded-xl border border-slate-300 bg-white pl-9 pr-8 py-2 text-xs sm:text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900/90 dark:text-white"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                {/* Categoría buscable, Subcategoría buscable y Modalidad */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {/* Buscador de Categoría (solo muestra coincidencias al escribir) */}
                  <div className="relative">
                    <input
                      type="text"
                      value={categoryQuery}
                      onChange={(e) => {
                        setCategoryQuery(e.target.value);
                        setCategoryFilter("");
                        setIsCategoryDropdownOpen(true);
                      }}
                      onFocus={() => {
                        if (categoryQuery.trim().length > 0 && !categoryFilter) {
                          setIsCategoryDropdownOpen(true);
                        }
                      }}
                      onBlur={() => {
                        window.setTimeout(() => setIsCategoryDropdownOpen(false), 150);
                      }}
                      placeholder="Buscar categoría..."
                      autoComplete="off"
                      data-lpignore="true"
                      className="w-full rounded-xl border border-slate-300 bg-white pl-3 pr-7 py-2 text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-100"
                    />
                    {(categoryQuery || categoryFilter) && (
                      <button
                        type="button"
                        onClick={() => {
                          setCategoryQuery("");
                          setCategoryFilter("");
                          setIsCategoryDropdownOpen(false);
                        }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                        title="Limpiar categoría"
                      >
                        <X size={13} />
                      </button>
                    )}

                    {isCategoryDropdownOpen &&
                      categoryQuery.trim().length > 0 &&
                      !categoryFilter && (
                        <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-44 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl divide-y divide-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:divide-slate-800">
                          {matchingCategories.length === 0 ? (
                            <p className="px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                              Sin coincidencias para "{categoryQuery}"
                            </p>
                          ) : (
                            matchingCategories.map((c) => (
                              <button
                                key={c}
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  setCategoryFilter(c);
                                  setCategoryQuery(c);
                                  setIsCategoryDropdownOpen(false);
                                }}
                                className="w-full px-3 py-2 text-left text-xs font-medium text-slate-800 hover:bg-blue-50 dark:text-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                {c}
                              </button>
                            ))
                          )}
                        </div>
                      )}
                  </div>

                  {/* Buscador de Subcategoría (solo muestra coincidencias al escribir) */}
                  <div className="relative">
                    <input
                      type="text"
                      value={subcategoryQuery}
                      onChange={(e) => {
                        setSubcategoryQuery(e.target.value);
                        setSubcategoryFilter("");
                        setIsSubcategoryDropdownOpen(true);
                      }}
                      onFocus={() => {
                        if (subcategoryQuery.trim().length > 0 && !subcategoryFilter) {
                          setIsSubcategoryDropdownOpen(true);
                        }
                      }}
                      onBlur={() => {
                        window.setTimeout(() => setIsSubcategoryDropdownOpen(false), 150);
                      }}
                      placeholder="Buscar subcategoría..."
                      autoComplete="off"
                      data-lpignore="true"
                      className="w-full rounded-xl border border-slate-300 bg-white pl-3 pr-7 py-2 text-xs font-medium text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-100"
                    />
                    {(subcategoryQuery || subcategoryFilter) && (
                      <button
                        type="button"
                        onClick={() => {
                          setSubcategoryQuery("");
                          setSubcategoryFilter("");
                          setIsSubcategoryDropdownOpen(false);
                        }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                        title="Limpiar subcategoría"
                      >
                        <X size={13} />
                      </button>
                    )}

                    {isSubcategoryDropdownOpen &&
                      subcategoryQuery.trim().length > 0 &&
                      !subcategoryFilter && (
                        <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-44 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl divide-y divide-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:divide-slate-800">
                          {matchingSubcategories.length === 0 ? (
                            <p className="px-3 py-2 text-[11px] text-slate-500 dark:text-slate-400">
                              Sin coincidencias para "{subcategoryQuery}"
                            </p>
                          ) : (
                            matchingSubcategories.map((s) => (
                              <button
                                key={s}
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  setSubcategoryFilter(s);
                                  setSubcategoryQuery(s);
                                  setIsSubcategoryDropdownOpen(false);
                                }}
                                className="w-full px-3 py-2 text-left text-xs font-medium text-slate-800 hover:bg-blue-50 dark:text-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                {s}
                              </button>
                            ))
                          )}
                        </div>
                      )}
                  </div>
                </div>

                {/* Modalidad + Filtro con Código de Producto */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-200/70 p-0.5 dark:bg-slate-900 border border-slate-300/60 dark:border-slate-700 flex-1 min-w-[200px]">
                    {(
                      [
                        { id: "all", label: "Todos" },
                        { id: "unit", label: "Unidad" },
                        { id: "weight", label: "Pesable" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSaleModeFilter(m.id)}
                        className={`rounded-lg py-1.5 text-[11px] font-bold transition cursor-pointer ${
                          saleModeFilter === m.id
                            ? "bg-blue-600 text-white shadow-2xs"
                            : "text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setOnlyWithProductCode((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                      onlyWithProductCode
                        ? "border-blue-500 bg-blue-600 text-white shadow-2xs"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    }`}
                  >
                    <span
                      className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${
                        onlyWithProductCode
                          ? "border-white bg-white/20 text-white"
                          : "border-slate-400 dark:border-slate-500"
                      }`}
                    >
                      {onlyWithProductCode && <Check size={10} strokeWidth={3} />}
                    </span>
                    Con código de producto
                  </button>
                </div>

                {/* Botones masivos sobre el filtro actual */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleAddFiltered}
                      disabled={filteredCatalog.length === 0}
                      className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50 transition cursor-pointer"
                    >
                      <Plus size={13} />
                      Agregar filtrados ({filteredCatalog.length})
                    </button>
                    <button
                      type="button"
                      onClick={handleRemoveFiltered}
                      disabled={filteredCatalog.length === 0}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition cursor-pointer"
                    >
                      Quitar filtrados
                    </button>
                  </div>
                  {(categoryFilter ||
                    categoryQuery ||
                    subcategoryFilter ||
                    subcategoryQuery ||
                    saleModeFilter !== "all" ||
                    onlyWithProductCode ||
                    search) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearch("");
                        setCategoryFilter("");
                        setCategoryQuery("");
                        setSubcategoryFilter("");
                        setSubcategoryQuery("");
                        setSaleModeFilter("all");
                        setOnlyWithProductCode(false);
                      }}
                      className="text-[11px] font-semibold text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                    >
                      Limpiar filtros
                    </button>
                  )}
                </div>
              </div>

              {/* Lista de productos filtrados */}
              <div className="rounded-2xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
                <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredCatalog.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      No hay productos que coincidan con los filtros actuales.
                    </p>
                  ) : (
                    filteredCatalog.map((p) => {
                      const isSelected = selectedIds.has(p.entity.id);
                      return (
                        <button
                          key={p.entity.id}
                          type="button"
                          onClick={() => toggleProduct(p.entity.id)}
                          className={`flex w-full items-center justify-between gap-2.5 px-3.5 py-2.5 text-left text-xs transition cursor-pointer ${
                            isSelected
                              ? "bg-blue-50/70 dark:bg-blue-950/30"
                              : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            {isSelected ? (
                              <CheckSquare
                                size={16}
                                className="text-blue-600 dark:text-blue-400 shrink-0"
                              />
                            ) : (
                              <Square
                                size={16}
                                className="text-slate-400 dark:text-slate-500 shrink-0"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-slate-900 dark:text-white truncate">
                                  {p.nombre}
                                </span>
                                {p.saleMode === "weight" && (
                                  <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                    Pesable
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                                {p.categoria || "Sin cat."}
                                {p.subcategoria ? ` › ${p.subcategoria}` : ""}
                                {p.codigoProducto ? ` • Cód: ${p.codigoProducto}` : ""}
                                {p.codigoBarras ? ` • Barra: ${p.codigoBarras}` : ""}
                              </p>
                            </div>
                          </div>

                          <div className="text-right shrink-0 font-mono">
                            <span className="font-bold text-slate-900 dark:text-white">
                              {currency.format(p.precioFinal)}
                            </span>
                            <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                              Costo: {currency.format(p.precioCosto)}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            {/* Columna Derecha: Lista Seleccionada, Columnas y Orden */}
            <div className="lg:col-span-5 flex flex-col space-y-3.5">
              {/* Título del PDF + Orden */}
              <div className="rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40 space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-200">
                    Título de la lista (encabezado del PDF)
                  </label>
                  <input
                    type="text"
                    value={listTitle}
                    onChange={(e) => setListTitle(e.target.value)}
                    placeholder="Ej: Lista de Precios - Verdulería"
                    autoComplete="off"
                    data-lpignore="true"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900/90 dark:text-white"
                  />
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                    <ArrowDownAZ size={14} className="text-blue-600 dark:text-blue-400" />
                    2. Orden de los productos
                  </label>
                  <select
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value as PrintSortOrder)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-100"
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Columnas a incluir */}
                <div>
                  <span className="mb-1.5 block text-xs font-bold text-slate-700 dark:text-slate-200">
                    3. Datos a mostrar en el PDF
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {COLUMN_OPTIONS.map((col) => {
                      const active = selectedColumns[col.key];
                      return (
                        <button
                          key={col.key}
                          type="button"
                          onClick={() => toggleColumn(col.key)}
                          className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer text-left ${
                            active
                              ? "border-blue-500 bg-blue-50 text-blue-800 dark:border-blue-600 dark:bg-blue-950/50 dark:text-blue-200"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                          }`}
                        >
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                              active
                                ? "border-blue-600 bg-blue-600 text-white"
                                : "border-slate-300 dark:border-slate-600"
                            }`}
                          >
                            {active && <Check size={11} strokeWidth={3} />}
                          </span>
                          <span className="truncate">{col.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Resumen de productos seleccionados */}
              <div className="rounded-2xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden flex-1 flex flex-col">
                <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2.5 dark:border-slate-800">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Productos en la lista ({orderedSelectedProducts.length})
                  </span>
                  {orderedSelectedProducts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedIds(new Set())}
                      className="text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400 cursor-pointer"
                    >
                      Vaciar lista
                    </button>
                  )}
                </div>

                <div className="max-h-[210px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {orderedSelectedProducts.length === 0 ? (
                    <p className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                      Todavía no agregaste productos. Seleccioná productos individuales o usá "Agregar filtrados" a la izquierda.
                    </p>
                  ) : (
                    orderedSelectedProducts.map((p, idx) => (
                      <div
                        key={p.entity.id}
                        className="flex items-center justify-between gap-2 px-3.5 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="font-mono text-[10px] text-slate-400 mr-1.5">
                            {idx + 1}.
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-white truncate">
                            {p.nombre}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleProduct(p.entity.id)}
                          className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                          title="Quitar de la lista"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {activeColumns.length === 0
              ? "Elegí al menos 1 dato a mostrar."
              : `${orderedSelectedProducts.length} producto${
                  orderedSelectedProducts.length === 1 ? "" : "s"
                } • ${activeColumns.length} columna${activeColumns.length === 1 ? "" : "s"}`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              Cerrar
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              disabled={orderedSelectedProducts.length === 0 || activeColumns.length === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-sm font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50 transition cursor-pointer"
            >
              <Printer size={16} />
              Imprimir / Guardar PDF
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};
