import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Calendar,
  Coffee,
  Eye,
  Package,
  Plus,
  Search,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { employeeInternalConsumptionsService } from "@/services/employee-internal-consumptions.service";
import { EmployeeProductConsumptionModal } from "@/modules/empleados/components/EmployeeProductConsumptionModal";
import { ModalCloseButton } from "@/components/ui/ModalCloseButton";
import { LoadingState } from "@/components/ui/UiStates";
import { useToast } from "@/components/ui/useToast";
import type {
  Employee,
  EmployeeInternalConsumption,
  EmployeeInternalConsumptionItem,
} from "@/types/entities";

interface EmployeeInternalConsumptionPanelProps {
  tenantId: string;
  userId: string | null;
  employee: Employee;
  canWrite: boolean;
  usersById?: Record<string, string>;
}

type DatePeriodFilter = "today" | "this_month" | "last_30_days" | "all";

const currency = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  maximumFractionDigits: 2,
});

const formatDateTime = (iso: string) => {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export const EmployeeInternalConsumptionPanel = ({
  tenantId,
  userId,
  employee,
  canWrite,
  usersById = {},
}: EmployeeInternalConsumptionPanelProps) => {
  const toast = useToast();
  const [consumptions, setConsumptions] = useState<EmployeeInternalConsumption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [periodFilter, setPeriodFilter] = useState<DatePeriodFilter>("this_month");
  const [searchQuery, setSearchQuery] = useState("");
  const [detailConsumption, setDetailConsumption] = useState<EmployeeInternalConsumption | null>(
    null
  );

  const loadConsumptions = useCallback(async () => {
    if (!tenantId || !employee.id) return;
    setIsLoading(true);
    try {
      const rows = await employeeInternalConsumptionsService.getByEmployee(
        tenantId,
        employee.id
      );
      setConsumptions(
        [...rows].sort(
          (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        )
      );
    } catch {
      setConsumptions([]);
    } finally {
      setIsLoading(false);
    }
  }, [tenantId, employee.id]);

  useEffect(() => {
    void loadConsumptions();
  }, [loadConsumptions]);

  const filteredConsumptions = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const last30Ms = now.getTime() - 30 * 24 * 60 * 60 * 1000;
    const q = searchQuery.trim().toLowerCase();

    return consumptions.filter((row) => {
      const ts = new Date(row.created_at).getTime();
      if (periodFilter === "today" && ts < startOfToday) return false;
      if (periodFilter === "this_month" && ts < startOfMonth) return false;
      if (periodFilter === "last_30_days" && ts < last30Ms) return false;

      if (q) {
        const noteMatch = row.notes?.toLowerCase().includes(q) ?? false;
        const itemMatch = row.items.some((item) =>
          item.product_name.toLowerCase().includes(q)
        );
        return noteMatch || itemMatch;
      }

      return true;
    });
  }, [consumptions, periodFilter, searchQuery]);

  const metrics = useMemo(() => {
    let totalSale = 0;
    let totalCost = 0;
    let totalUnits = 0;
    const productCounts = new Map<string, { name: string; qty: number; unit: string }>();

    for (const row of filteredConsumptions) {
      totalSale += Number(row.total_sale_value || 0);
      totalCost += Number(row.total_cost_value || 0);
      for (const item of row.items) {
        totalUnits += Number(item.quantity || 0);
        const key = item.product_name.trim().toLowerCase();
        const existing = productCounts.get(key);
        if (existing) {
          existing.qty = Number((existing.qty + item.quantity).toFixed(3));
        } else {
          productCounts.set(key, {
            name: item.product_name,
            qty: item.quantity,
            unit: item.unit || "u",
          });
        }
      }
    }

    const topProducts = Array.from(productCounts.values())
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 6);

    return {
      count: filteredConsumptions.length,
      totalUnits: Number(totalUnits.toFixed(3)),
      totalSale: Number(totalSale.toFixed(2)),
      totalCost: Number(totalCost.toFixed(2)),
      topProducts,
    };
  }, [filteredConsumptions]);

  const handleRegisterConsumption = async (values: {
    items: EmployeeInternalConsumptionItem[];
    totalSaleValue: number;
    totalCostValue: number;
    notes: string | null;
  }): Promise<boolean> => {
    try {
      await employeeInternalConsumptionsService.create(tenantId, {
        employee_id: employee.id,
        employee_name: employee.full_name,
        items: values.items,
        total_sale_value: values.totalSaleValue,
        total_cost_value: values.totalCostValue,
        notes: values.notes,
        created_by: userId,
      });
      await loadConsumptions();
      return true;
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "No se pudo registrar el consumo propio"
      );
      return false;
    }
  };

  const handleDeleteConsumption = async (row: EmployeeInternalConsumption) => {
    const confirmed = window.confirm(
      `¿Eliminar este consumo propio registrado el ${formatDateTime(row.created_at)}? Se reintegrará el stock de los productos del catálogo.`
    );
    if (!confirmed) return;

    try {
      await employeeInternalConsumptionsService.delete(tenantId, row, true);
      toast.success("Consumo propio eliminado y stock reintegrado.");
      await loadConsumptions();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "No se pudo eliminar el consumo propio"
      );
    }
  };

  return (
    <section className="space-y-5 rounded-2xl sm:rounded-3xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-xs">
      {/* Header informativo + CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200/80 dark:border-teal-800/60 shrink-0">
            <Coffee size={20} />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Consumo Propio en el Local
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Seguimiento interno de lo que <strong>{employee.full_name}</strong> consume dentro del comercio. Descuenta stock pero{" "}
              <strong className="text-teal-700 dark:text-teal-300">no genera deuda</strong> en su cuenta corriente ni se descuenta del sueldo.
            </p>
          </div>
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center justify-center gap-2 rounded-2xl bg-teal-600 hover:bg-teal-700 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-xs transition active:scale-[0.98] cursor-pointer shrink-0"
          >
            <Plus size={16} />
            <span>Registrar Consumo en el Local</span>
          </button>
        )}
      </div>

      {/* KPIs de Consumo del Período */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Consumos / Unidades
            </span>
            <Package size={15} className="text-teal-600 dark:text-teal-400" />
          </div>
          <p className="mt-1.5 text-2xl font-black text-slate-900 dark:text-white font-mono">
            {metrics.count}{" "}
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              ({metrics.totalUnits} unid.)
            </span>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Valorizado (Precio Venta)
            </span>
            <TrendingUp size={15} className="text-blue-600 dark:text-blue-400" />
          </div>
          <p className="mt-1.5 text-2xl font-black text-slate-900 dark:text-white font-mono">
            {currency.format(metrics.totalSale)}
          </p>
        </div>

        <div className="rounded-2xl border border-teal-200/90 dark:border-teal-900/60 bg-teal-50/60 dark:bg-teal-950/30 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
              Costo Real Comercio
            </span>
            <Coffee size={15} className="text-teal-600 dark:text-teal-400" />
          </div>
          <p className="mt-1.5 text-2xl font-black text-teal-700 dark:text-teal-300 font-mono">
            {currency.format(metrics.totalCost)}
          </p>
        </div>
      </div>

      {/* Filtros: Período + Buscador */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap gap-1 rounded-2xl bg-slate-100/90 dark:bg-slate-800/60 p-1 border border-slate-200/70 dark:border-slate-700/60">
          {(
            [
              { id: "today", label: "Hoy" },
              { id: "this_month", label: "Este mes" },
              { id: "last_30_days", label: "Últimos 30 días" },
              { id: "all", label: "Todo" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPeriodFilter(opt.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                periodFilter === opt.id
                  ? "bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 shadow-2xs"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            size={15}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filtrar por producto o nota..."
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/90 pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
          />
        </div>
      </div>

      {/* Resumen rápido de productos más consumidos */}
      {metrics.topProducts.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
            Más consumidos:
          </span>
          {metrics.topProducts.map((item) => (
            <span
              key={item.name}
              className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-200"
            >
              <span>{item.name}</span>
              <strong className="text-teal-700 dark:text-teal-300 font-mono">
                x{item.qty}
              </strong>
            </span>
          ))}
        </div>
      )}

      {/* Listado */}
      {isLoading ? (
        <LoadingState
          message="Cargando consumos en el local..."
          description="Consultando el historial de consumos propios del empleado..."
        />
      ) : filteredConsumptions.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/30 p-8 text-center">
          <Coffee size={28} className="mx-auto mb-2 text-slate-400 dark:text-slate-500" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            No hay consumos propios registrados en este período
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Registrá aquí lo que el empleado consuma dentro del local (café, bebidas, snacks, etc.).
          </p>
        </div>
      ) : (
        <>
          {/* Tabla Desktop */}
          <div className="hidden md:block rounded-2xl border border-slate-200/90 dark:border-slate-800 overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/90 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Fecha y Hora</th>
                  <th className="px-4 py-3">Productos Consumidos</th>
                  <th className="px-4 py-3">Nota / Registró</th>
                  <th className="px-4 py-3 text-right">Costo</th>
                  <th className="px-4 py-3 text-right">Valor Venta</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredConsumptions.map((row) => (
                  <tr
                    key={row.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition"
                  >
                    <td className="px-4 py-3 whitespace-nowrap font-mono text-slate-600 dark:text-slate-300">
                      {formatDateTime(row.created_at)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {row.items.map((item, i) => (
                          <span
                            key={`${row.id}-it-${i}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 px-2 py-0.5 text-[11px] font-medium text-slate-800 dark:text-slate-200"
                          >
                            <strong className="font-mono text-teal-700 dark:text-teal-300">
                              {item.quantity}
                              {item.unit === "kg" ? "kg" : "x"}
                            </strong>
                            <span>{item.product_name}</span>
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      {row.notes ? (
                        <p className="font-medium text-slate-700 dark:text-slate-300">
                          {row.notes}
                        </p>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                      {row.created_by && usersById[row.created_by] && (
                        <span className="text-[10px] text-slate-400 block">
                          Por: {usersById[row.created_by]}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-teal-700 dark:text-teal-300 whitespace-nowrap">
                      {currency.format(row.total_cost_value)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {currency.format(row.total_sale_value)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setDetailConsumption(row)}
                          className="!rounded-full h-8 w-8 inline-flex items-center justify-center border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          title="Ver detalle"
                        >
                          <Eye size={14} />
                        </button>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteConsumption(row)}
                            className="!rounded-full h-8 w-8 inline-flex items-center justify-center border border-rose-200 dark:border-rose-800/80 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            title="Eliminar consumo y reintegrar stock"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Tarjetas Móviles (mobile-data-cards) */}
          <div className="block md:hidden space-y-2.5">
            {filteredConsumptions.map((row) => (
              <div
                key={row.id}
                className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-3.5 shadow-2xs space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 px-2.5 py-0.5 text-[10px] font-bold text-teal-800 dark:text-teal-300">
                    <Calendar size={11} />
                    {formatDateTime(row.created_at)}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setDetailConsumption(row)}
                      className="!rounded-full h-8 w-8 inline-flex items-center justify-center border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                      aria-label="Ver detalle"
                    >
                      <Eye size={14} />
                    </button>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteConsumption(row)}
                        className="!rounded-full h-8 w-8 inline-flex items-center justify-center border border-rose-200 dark:border-rose-800/80 text-rose-600 dark:text-rose-400"
                        aria-label="Eliminar consumo"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {row.items.map((item, i) => (
                    <span
                      key={`${row.id}-mob-${i}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-800 dark:text-slate-200"
                    >
                      <strong className="font-mono text-teal-700 dark:text-teal-300">
                        {item.quantity}
                        {item.unit === "kg" ? "kg" : "x"}
                      </strong>
                      <span>{item.product_name}</span>
                    </span>
                  ))}
                </div>

                {row.notes && (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Nota: {row.notes}
                  </p>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    Costo:{" "}
                    <strong className="font-mono text-teal-700 dark:text-teal-300">
                      {currency.format(row.total_cost_value)}
                    </strong>
                  </span>
                  <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                    Venta: {currency.format(row.total_sale_value)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Modal de carga de consumo propio */}
      {modalOpen && (
        <EmployeeProductConsumptionModal
          open={modalOpen}
          tenantId={tenantId}
          employee={employee}
          mode="internal_consumption"
          onClose={() => setModalOpen(false)}
          onSubmitInternalConsumption={handleRegisterConsumption}
        />
      )}

      {/* Modal detalle de consumo */}
      {detailConsumption && (
        <section className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h4 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Detalle de Consumo en Local
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {employee.full_name} • {formatDateTime(detailConsumption.created_at)}
                </p>
              </div>
              <ModalCloseButton
                label="Cerrar detalle"
                onClick={() => setDetailConsumption(null)}
              />
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto">
              {detailConsumption.items.map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3 py-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {item.product_name}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {item.quantity} {item.unit === "kg" ? "kg" : "u."} • Costo unit:{" "}
                      {currency.format(item.unit_cost)}
                    </p>
                  </div>
                  <div className="text-right font-mono">
                    <p className="font-bold text-slate-900 dark:text-slate-100">
                      {currency.format(item.line_sale_total)}
                    </p>
                    <p className="text-[10px] text-teal-700 dark:text-teal-300">
                      Costo: {currency.format(item.line_cost_total)}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {detailConsumption.notes && (
              <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-xl p-2.5">
                <strong>Nota:</strong> {detailConsumption.notes}
              </p>
            )}

            <div className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 pt-3 text-xs">
              <span className="text-slate-600 dark:text-slate-400">
                Costo total:{" "}
                <strong className="font-mono text-teal-700 dark:text-teal-300">
                  {currency.format(detailConsumption.total_cost_value)}
                </strong>
              </span>
              <span className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100">
                Venta: {currency.format(detailConsumption.total_sale_value)}
              </span>
            </div>
          </div>
        </section>
      )}
    </section>
  );
};
