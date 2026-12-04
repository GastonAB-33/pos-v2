import { useMemo, useState } from "react";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { ArrowLeftRight, Camera, ChevronLeft, ChevronRight, ChevronDown, Eye, Search, SlidersHorizontal, X } from "lucide-react";
import type { Product, Purchase, Supplier } from "@/types/entities";

import { parseInvoicePhotos } from "@/modules/compras/utils/invoice-photos";
import { PurchasePhotosModal } from "@/modules/compras/components/PurchasePhotosModal";
import { cn } from "@/utils/cn";

interface PurchaseHistoryRow {
  purchase: Purchase;
  supplier: Supplier | null;
}

interface PurchasesHistoryTableProps {
  rows: PurchaseHistoryRow[];
  canWrite: boolean;
  canApprovePricing?: boolean;
  disabled?: boolean;
  onOpenReturnModal: (purchase: Purchase, supplier: Supplier | null) => void;
  onOpenPricingModal?: (purchase: Purchase, supplier: Supplier | null) => void;
  onEnterReviewPurchase?: (purchase: Purchase, supplier: Supplier | null) => void;
  onUpdatePhotos?: (purchaseId: string, nextPhotoUrl: string | null) => Promise<boolean>;
  usersById?: Record<string, string>;
  products?: Product[];
}

const columnHelper = createColumnHelper<PurchaseHistoryRow>();

const currency = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  maximumFractionDigits: 2,
});

const getPaymentMethodLabel = (method: string | null | undefined): string => {
  switch (method) {
    case "cash_daily":
      return "Caja Diaria";
    case "cash_general":
      return "Caja General";
    case "cash":
      return "Efectivo Directo";
    case "transfer":
      return "Transferencia";
    case "current_account":
      return "Cta. Cte. Proveedor";
    case "card_debit":
      return "Débito";
    case "card_credit":
      return "Crédito";
    default:
      return method || "Efectivo";
  }
};

const renderStatusBadge = (status: string) => {
  if (status === "pending_pricing") {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-300 dark:border-amber-700 animate-pulse">
        Pendiente precios
      </span>
    );
  }

  if (status === "confirmed") {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300/80 dark:border-emerald-800">
        Confirmada
      </span>
    );
  }

  if (status === "partial_return") {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
        Devolución parcial
      </span>
    );
  }

  if (status === "returned") {
    return (
      <span className="inline-flex items-center whitespace-nowrap rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800 dark:bg-red-950/60 dark:text-red-300">
        Devuelta total
      </span>
    );
  }

  if (status === "cancelled") {
    return <span className="ui-badge ui-badge--danger">Cancelada</span>;
  }

  return <span className="ui-badge ui-badge--warn">{status}</span>;
};

export const PurchasesHistoryTable = ({
  rows,
  canWrite,
  canApprovePricing,
  disabled,
  onOpenReturnModal,
  onOpenPricingModal,
  onEnterReviewPurchase,
  onUpdatePhotos,
  usersById: _usersById = {},
  products: _products,
}: PurchasesHistoryTableProps) => {
  const [photosModalPurchaseId, setPhotosModalPurchaseId] = useState<string | null>(null);
  const [filterText, setFilterText] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [isMobileFilterOpen, setIsMobileFilterOpen] = useState(false);

  const photosModalTarget = useMemo(
    () => (photosModalPurchaseId ? rows.find((r) => r.purchase.id === photosModalPurchaseId) ?? null : null),
    [photosModalPurchaseId, rows]
  );

  const pendingPricingCount = useMemo(
    () => rows.filter((r) => r.purchase.status === "pending_pricing").length,
    [rows]
  );

  const filteredRows = useMemo(() => {
    let result = rows;

    if (statusFilter !== "all") {
      result = result.filter((r) => r.purchase.status === statusFilter);
    }

    const q = filterText.trim().toLowerCase();
    if (q) {
      result = result.filter((r) => {
        const p = r.purchase;
        const s = r.supplier;
        const num = (p.purchase_number || "").toLowerCase();
        const doc = (p.document_number || "").toLowerCase();
        const sup = (s?.name || "").toLowerCase();
        const notes = (p.notes || "").toLowerCase();
        return num.includes(q) || doc.includes(q) || sup.includes(q) || notes.includes(q);
      });
    }

    return result;
  }, [rows, statusFilter, filterText]);

  const columns = [
    columnHelper.accessor((row) => row.purchase.issue_date || row.purchase.created_at, {
      id: "date",
      header: "Fecha / Comprobante",
      cell: (info) => {
        const purchase = info.row.original.purchase;
        const formattedDate = new Date(
          purchase.issue_date ? `${purchase.issue_date}T00:00:00` : purchase.created_at
        ).toLocaleDateString("es-AR");

        const hasDoc = Boolean(purchase.document_number);
        const docLabel = hasDoc
          ? `${purchase.document_type || "Doc."} Nº ${purchase.document_number}`
          : purchase.purchase_number;

        return (
          <div>
            <span className="font-semibold text-slate-900 dark:text-slate-100">{docLabel}</span>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {formattedDate}
              {hasDoc ? ` • Ref. ${purchase.purchase_number}` : ""}
            </div>
          </div>
        );
      },
    }),
    columnHelper.accessor((row) => row.supplier?.name ?? "Sin proveedor", {
      id: "supplier",
      header: "Proveedor",
      cell: (info) => (
        <span className="font-medium text-slate-800 dark:text-slate-200">{info.getValue()}</span>
      ),
    }),
    columnHelper.accessor((row) => row.purchase.payment_method, {
      id: "paymentMethod",
      header: "Pago",
      cell: (info) => (
        <span className="text-xs text-slate-600 dark:text-slate-400">{getPaymentMethodLabel(info.getValue())}</span>
      ),
    }),
    columnHelper.accessor((row) => row.purchase.status, {
      id: "status",
      header: "Estado",
      cell: (info) => renderStatusBadge(info.getValue()),
    }),
    columnHelper.accessor((row) => row.purchase.total, {
      id: "total",
      header: "Total",
      cell: (info) => {
        const purchase = info.row.original.purchase;
        return (
          <div>
            <span className="font-bold text-slate-900 dark:text-slate-100">{currency.format(info.getValue())}</span>
            {purchase.returned_total && purchase.returned_total > 0 ? (
              <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                Devuelto: -{currency.format(purchase.returned_total)}
              </div>
            ) : null}
          </div>
        );
      },
    }),
    columnHelper.display({
      id: "actions",
      header: "Acciones",
      cell: (info) => {
        const { purchase, supplier } = info.row.original;
        const isReturnable = purchase.status === "confirmed" || purchase.status === "partial_return";
        const photos = parseInvoicePhotos(purchase.invoice_photo_url);
        const isPendingReview = purchase.status === "pending_pricing" && (canApprovePricing ?? canWrite);

        return (
          <div className="flex items-center gap-1.5 whitespace-nowrap min-w-[170px]">
            <button
              type="button"
              onClick={() =>
                onEnterReviewPurchase
                  ? onEnterReviewPurchase(purchase, supplier)
                  : onOpenPricingModal?.(purchase, supplier)
              }
              disabled={disabled}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-semibold transition cursor-pointer disabled:opacity-50 ${
                isPendingReview
                  ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-700/80 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-900/60 shadow-2xs"
                  : "border-slate-200/90 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              }`}
              title={
                isPendingReview
                  ? "Entrar a la compra para revisar y confirmar precios"
                  : "Ver factura completa de la compra (solo lectura)"
              }
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Ver</span>
            </button>

            <button
              type="button"
              onClick={() => setPhotosModalPurchaseId(purchase.id)}
              disabled={disabled}
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-semibold transition cursor-pointer disabled:opacity-50 ${
                photos.length > 0
                  ? "border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-300 dark:hover:bg-brand-900/60"
                  : "border-slate-200/90 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              }`}
              title={
                photos.length > 0
                  ? `Ver o subir fotos de la factura (${photos.length})`
                  : "Subir foto de la factura"
              }
            >
              <Camera className="h-3.5 w-3.5" />
              <span>{photos.length > 0 ? `Fotos (${photos.length})` : "Subir foto"}</span>
            </button>

            {isReturnable && canWrite ? (
              <button
                type="button"
                onClick={() => onOpenReturnModal(purchase, supplier)}
                disabled={disabled}
                className="inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-900/60"
                title="Registrar devolución o nota de crédito"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 text-amber-700 dark:text-amber-400" />
                Devolver
              </button>
            ) : null}
          </div>
        );
      },
    }),
  ];

  const table = useReactTable({
    data: filteredRows,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: {
      pagination: {
        pageSize: 10,
        pageIndex: 0,
      },
    },
  });

  if (!rows.length) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
        No hay compras registradas.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* 1. Barra de Búsqueda y Filtros de Estado */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between min-w-0">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Buscar por proveedor, comprobante, nº compra..."
              className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-8 text-xs text-slate-900 placeholder:text-slate-400 shadow-xs transition focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
            {filterText ? (
              <button
                type="button"
                onClick={() => setFilterText("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                title="Borrar búsqueda"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          {/* Botón de Filtro en Móvil (reemplaza el scroll lateral) */}
          <div className="relative sm:hidden shrink-0">
            <button
              type="button"
              onClick={() => setIsMobileFilterOpen((prev) => !prev)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold shadow-2xs transition-all active:scale-95 cursor-pointer",
                statusFilter === "pending_pricing"
                  ? "border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                  : statusFilter !== "all"
                  ? "border-blue-400 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                  : "border-slate-200/90 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700/80 dark:bg-slate-800 dark:text-slate-200"
              )}
            >
              <SlidersHorizontal size={14} className="text-slate-500 dark:text-slate-400 shrink-0" />
              <span className="truncate max-w-[95px]">
                {statusFilter === "pending_pricing"
                  ? "Pendientes"
                  : statusFilter === "confirmed"
                  ? "Confirmadas"
                  : statusFilter === "partial_return"
                  ? "Devoluciones"
                  : "Todas"}
              </span>
              <ChevronDown
                size={13}
                className={cn("transition-transform duration-150 shrink-0 text-slate-400", isMobileFilterOpen && "rotate-180")}
              />
            </button>

            {isMobileFilterOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setIsMobileFilterOpen(false)}
                />
                <div className="absolute right-0 top-full mt-1.5 z-50 w-60 rounded-2xl border border-slate-200/90 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900 animate-in fade-in zoom-in-95 duration-100">
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter("all");
                      setIsMobileFilterOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold transition-colors text-left",
                      statusFilter === "all"
                        ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                        : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    )}
                  >
                    <span>Todas las compras</span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px]",
                        statusFilter === "all"
                          ? "bg-slate-800 text-slate-200 dark:bg-slate-200 dark:text-slate-800"
                          : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                      )}
                    >
                      {rows.length}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter("pending_pricing");
                      setIsMobileFilterOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold transition-colors text-left mt-1",
                      statusFilter === "pending_pricing"
                        ? "bg-amber-600 text-white dark:bg-amber-500 dark:text-slate-950"
                        : "text-amber-800 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-950/40"
                    )}
                  >
                    <span>Pendiente precios $</span>
                    {pendingPricingCount > 0 && (
                      <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200">
                        {pendingPricingCount}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter("confirmed");
                      setIsMobileFilterOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold transition-colors text-left mt-1",
                      statusFilter === "confirmed"
                        ? "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950"
                        : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    )}
                  >
                    <span>Confirmadas</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter("partial_return");
                      setIsMobileFilterOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold transition-colors text-left mt-1",
                      statusFilter === "partial_return"
                        ? "bg-amber-600 text-white dark:bg-amber-500 dark:text-slate-950"
                        : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    )}
                  >
                    <span>Devoluciones</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* En escritorio: Pestañas píldora horizontales */}
        <div className="hidden sm:flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setStatusFilter("pending_pricing")}
            className={`whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              statusFilter === "pending_pricing"
                ? "bg-amber-600 text-white dark:bg-amber-500 dark:text-slate-950 shadow-xs"
                : "border border-amber-300/80 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800/80 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-900/60"
            }`}
          >
            Pendiente precios ${pendingPricingCount > 0 ? `(${pendingPricingCount})` : ""}
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("all")}
            className={`whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              statusFilter === "all"
                ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-xs"
                : "border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            }`}
          >
            Todas ({rows.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("confirmed")}
            className={`whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              statusFilter === "confirmed"
                ? "bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 shadow-xs"
                : "border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            }`}
          >
            Confirmadas
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("partial_return")}
            className={`whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
              statusFilter === "partial_return"
                ? "bg-amber-600 text-white dark:bg-amber-500 dark:text-slate-950 shadow-xs"
                : "border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            }`}
          >
            Devoluciones
          </button>
        </div>
      </div>

      {/* Si no hay resultados para el filtro actual */}
      {!filteredRows.length ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          <p>No se encontraron compras con el filtro aplicado.</p>
          <button
            type="button"
            onClick={() => {
              setFilterText("");
              setStatusFilter("all");
            }}
            className="mt-2 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400"
          >
            Limpiar filtros
          </button>
        </div>
      ) : (
        <>
          {/* 2. Vista Móvil: Tarjetas individuales (block md:hidden) */}
          <div className="space-y-3 md:hidden">
            {table.getRowModel().rows.map((r) => {
              const row = r.original;
              const { purchase, supplier } = row;
              const isPending = purchase.status === "pending_pricing";
              const isConfirmed = purchase.status === "confirmed";
              const formattedDate = new Date(
                purchase.issue_date ? `${purchase.issue_date}T00:00:00` : purchase.created_at
              ).toLocaleDateString("es-AR");
              const items = purchase.items ?? [];
              const totalUnits = items.reduce(
                (acc, i) => acc + i.quantity + (i.bonified_quantity || 0),
                0
              );
              const formattedUnits = Number(totalUnits.toFixed(2)).toLocaleString("es-AR", {
                maximumFractionDigits: 2,
              });
              const isReturnable = purchase.status === "confirmed" || purchase.status === "partial_return";

              return (
                <article
                  key={purchase.id}
                  className={`rounded-2xl p-4 shadow-xs transition ${
                    isPending
                      ? "border border-amber-300 bg-amber-50/40 dark:border-amber-700/80 dark:bg-amber-950/20 border-l-4 border-l-amber-500"
                      : isConfirmed
                      ? "border border-emerald-200 bg-emerald-50/20 dark:border-emerald-800/60 dark:bg-emerald-950/10 border-l-4 border-l-emerald-500"
                      : "border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                  }`}
                >
                  {/* Encabezado: Nº Compra + Fecha y Badge */}
                  {(() => {
                    const hasDoc = Boolean(purchase.document_number);
                    const docLabel = hasDoc
                      ? `${purchase.document_type || "Doc."} Nº ${purchase.document_number}`
                      : purchase.purchase_number;
                    return (
                      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-slate-800/80">
                        <div>
                          <span className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                            {docLabel}
                          </span>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {formattedDate}
                            {hasDoc ? ` • Ref. ${purchase.purchase_number}` : ""}
                          </div>
                        </div>
                        <div>{renderStatusBadge(purchase.status)}</div>
                      </div>
                    );
                  })()}

                  {/* Contenido: Proveedor, Pago e Ítems */}
                  <div className="grid grid-cols-2 gap-2.5 py-3 text-xs border-b border-slate-100 dark:border-slate-800/80">
                    <div>
                      <span className="block text-slate-500 dark:text-slate-400 text-[11px]">Proveedor</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200 truncate block">
                        {supplier?.name || "Sin proveedor"}
                      </span>
                    </div>
                    <div>
                      <span className="block text-slate-500 dark:text-slate-400 text-[11px]">Medio de pago</span>
                      <span className="font-medium text-slate-700 dark:text-slate-300 block truncate">
                        {getPaymentMethodLabel(purchase.payment_method)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-slate-500 dark:text-slate-400 text-[11px]">Productos</span>
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {items.length} prod. ({formattedUnits} u.)
                      </span>
                    </div>
                    <div>
                      <span className="block text-slate-500 dark:text-slate-400 text-[11px]">Total abonado</span>
                      <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {currency.format(purchase.total)}
                      </span>
                      {purchase.returned_total && purchase.returned_total > 0 ? (
                        <span className="block text-[10px] font-medium text-amber-700 dark:text-amber-400">
                          Devuelto: -{currency.format(purchase.returned_total)}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* Acciones para móvil con botones cómodos */}
                  <div className="flex flex-wrap items-center gap-2 pt-2.5">
                    {(() => {
                      const photos = parseInvoicePhotos(purchase.invoice_photo_url);
                      const isPendingReview =
                        purchase.status === "pending_pricing" && (canApprovePricing ?? canWrite);
                      return (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              onEnterReviewPurchase
                                ? onEnterReviewPurchase(purchase, supplier)
                                : onOpenPricingModal?.(purchase, supplier)
                            }
                            disabled={disabled}
                            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border py-2 text-xs font-semibold shadow-xs transition cursor-pointer ${
                              isPendingReview
                                ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
                                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            }`}
                          >
                            <Eye className="h-4 w-4" />
                            <span>Ver</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setPhotosModalPurchaseId(purchase.id)}
                            disabled={disabled}
                            className={`inline-flex items-center justify-center gap-1.5 rounded-lg border py-2 px-3 text-xs font-semibold shadow-xs transition cursor-pointer ${
                              photos.length > 0
                                ? "border-brand-200 bg-brand-50 text-brand-700 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-300"
                                : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                            }`}
                          >
                            <Camera className="h-4 w-4" />
                            <span>{photos.length > 0 ? `Fotos (${photos.length})` : "Subir foto"}</span>
                          </button>
                        </>
                      );
                    })()}

                    {isReturnable && canWrite ? (
                      <button
                        type="button"
                        onClick={() => onOpenReturnModal(purchase, supplier)}
                        disabled={disabled}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-900/60"
                      >
                        <ArrowLeftRight className="h-4 w-4 text-amber-700 dark:text-amber-400" />
                        Devolver
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>

          {/* 3. Vista Escritorio: Tabla completa (hidden md:block) */}
          <div className="hidden md:block overflow-x-auto rounded-2xl sm:rounded-3xl border border-slate-200/90 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              <thead className="bg-slate-50/90 dark:bg-slate-800/70 border-b border-slate-200/90 dark:border-slate-800">
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr key={headerGroup.id}>
                    {headerGroup.headers.map((header) => (
                      <th key={header.id} className="px-4 py-2.5 text-left font-semibold text-slate-700 dark:text-slate-200">
                        {header.isPlaceholder
                          ? null
                          : flexRender(header.column.columnDef.header, header.getContext())}
                      </th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                {table.getRowModel().rows.map((row) => {
                  const isPending = row.original.purchase.status === "pending_pricing";
                  const isConfirmed = row.original.purchase.status === "confirmed";
                  const rowClass = isPending
                    ? "bg-amber-50/60 hover:bg-amber-100/60 dark:bg-amber-950/20 dark:hover:bg-amber-950/35 border-l-4 border-l-amber-500 transition-colors"
                    : isConfirmed
                    ? "bg-emerald-50/30 hover:bg-emerald-50/60 dark:bg-emerald-950/15 dark:hover:bg-emerald-950/25 border-l-4 border-l-emerald-500 transition-colors"
                    : "hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors";

                  return (
                    <tr key={row.id} className={rowClass}>
                      {row.getVisibleCells().map((cell) => (
                        <td key={cell.id} className="px-4 py-2.5 text-slate-700 dark:text-slate-300">
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Barra de Paginación Redondeada y Responsiva */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 border-t border-slate-200/90 dark:border-slate-800 pt-3 text-xs text-slate-600 dark:text-slate-400 w-full min-w-0 max-w-full overflow-hidden">
            <div className="text-center sm:text-left">
              Mostrando{" "}
              <strong className="text-slate-900 dark:text-slate-100">
                {filteredRows.length === 0 ? 0 : table.getState().pagination.pageIndex * 10 + 1}
              </strong>{" "}
              a{" "}
              <strong className="text-slate-900 dark:text-slate-100">
                {Math.min((table.getState().pagination.pageIndex + 1) * 10, filteredRows.length)}
              </strong>{" "}
              de{" "}
              <strong className="text-slate-900 dark:text-slate-100">{filteredRows.length}</strong> compras
            </div>

            <div className="flex items-center justify-center gap-1.5 max-w-full">
              <button
                type="button"
                onClick={() => table.setPageIndex(0)}
                disabled={!table.getCanPreviousPage()}
                className="hidden sm:inline-flex items-center justify-center rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition shadow-2xs"
                title="Primera página"
              >
                «
              </button>
              <button
                type="button"
                onClick={() => table.previousPage()}
                disabled={!table.getCanPreviousPage()}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition shadow-2xs active:scale-95"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Anterior
              </button>
              <span className="px-2 font-semibold whitespace-nowrap text-xs text-slate-700 dark:text-slate-200">
                {table.getState().pagination.pageIndex + 1} / {Math.max(1, table.getPageCount())}
              </span>
              <button
                type="button"
                onClick={() => table.nextPage()}
                disabled={!table.getCanNextPage()}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition shadow-2xs active:scale-95"
              >
                Siguiente <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => table.setPageIndex(table.getPageCount() - 1)}
                disabled={!table.getCanNextPage()}
                className="hidden sm:inline-flex items-center justify-center rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition shadow-2xs"
                title="Última página"
              >
                »
              </button>
            </div>
          </div>
        </>
      )}

      <PurchasePhotosModal
        open={Boolean(photosModalTarget)}
        purchase={photosModalTarget?.purchase ?? null}
        supplier={photosModalTarget?.supplier ?? null}
        canWrite={Boolean(canWrite && onUpdatePhotos)}
        onClose={() => setPhotosModalPurchaseId(null)}
        onUpdatePhotos={onUpdatePhotos ?? (async () => false)}
      />
    </div>
  );
};
