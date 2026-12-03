import { useMemo, useState } from "react";
import { BarChart3, Layers, Package, TrendingUp, Wallet } from "lucide-react";
import type { Product, ProductionOrder, ProductionStockItem } from "@/types/entities";

interface ProductionStatsTabProps {
  orders: ProductionOrder[];
  productionStock: ProductionStockItem[];
  productsById: Map<string, Product>;
}

type StatsPeriod = "today" | "7d" | "30d" | "all";

const currency = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  maximumFractionDigits: 2,
});

export const ProductionStatsTab = ({
  orders,
  productionStock,
  productsById,
}: ProductionStatsTabProps) => {
  const [period, setPeriod] = useState<StatsPeriod>("30d");

  const filteredOrders = useMemo(() => {
    const completed = orders.filter((o) => o.status === "completed");
    if (period === "all") return completed;

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const msPerDay = 86_400_000;
    const minTs =
      period === "today"
        ? startOfToday
        : period === "7d"
        ? startOfToday - 6 * msPerDay
        : startOfToday - 29 * msPerDay;

    return completed.filter((o) => new Date(o.created_at).getTime() >= minTs);
  }, [orders, period]);

  const stats = useMemo(() => {
    let totalCost = 0;
    let totalEstimatedSale = 0;
    let totalEstimatedProfit = 0;
    let totalUnits = 0;
    let totalWaste = 0;

    const byRecipe = new Map<
      string,
      {
        recipeId: string;
        name: string;
        lots: number;
        units: number;
        cost: number;
        sale: number;
        profit: number;
      }
    >();

    const byIngredient = new Map<
      string,
      {
        productId: string;
        name: string;
        stockDeducted: number;
        unit: string;
        totalCost: number;
      }
    >();

    for (const order of filteredOrders) {
      const orderCost = Number(order.total_cost) || 0;
      const orderSale = Number(order.estimated_sale_total) || 0;
      const orderProfit = Number(order.estimated_profit) || 0;
      const orderUnits = Number(order.units_produced) || 0;
      const orderWaste = Number(order.waste_units) || 0;

      totalCost += orderCost;
      totalEstimatedSale += orderSale;
      totalEstimatedProfit += orderProfit;
      totalUnits += orderUnits;
      totalWaste += orderWaste;

      const recKey = order.recipe_id || order.product_id;
      const recEntry = byRecipe.get(recKey) ?? {
        recipeId: recKey,
        name: order.product_name_snapshot,
        lots: 0,
        units: 0,
        cost: 0,
        sale: 0,
        profit: 0,
      };
      recEntry.lots += 1;
      recEntry.units += orderUnits;
      recEntry.cost += orderCost;
      recEntry.sale += orderSale;
      recEntry.profit += orderProfit;
      byRecipe.set(recKey, recEntry);

      for (const snap of order.ingredients_snapshot ?? []) {
        const prod = productsById.get(snap.ingredient_product_id);
        const stockUnit = prod?.sale_mode === "weight" ? "kg" : "u.";
        const ingEntry = byIngredient.get(snap.ingredient_product_id) ?? {
          productId: snap.ingredient_product_id,
          name: snap.ingredient_name,
          stockDeducted: 0,
          unit: stockUnit,
          totalCost: 0,
        };
        ingEntry.stockDeducted += Number(snap.stock_deducted) || 0;
        ingEntry.totalCost += Number(snap.total_cost) || 0;
        byIngredient.set(snap.ingredient_product_id, ingEntry);
      }
    }

    const avgMargin =
      totalEstimatedSale > 0
        ? Number(((totalEstimatedProfit / totalEstimatedSale) * 100).toFixed(1))
        : 0;

    const totalIngredientsSpend = Array.from(byIngredient.values()).reduce(
      (sum, i) => sum + i.totalCost,
      0
    );

    const prodStockValuation = productionStock.reduce((sum, item) => {
      const prod = productsById.get(item.product_id);
      return sum + (Number(item.quantity) || 0) * (Number(prod?.cost_price) || 0);
    }, 0);

    return {
      lotsCount: filteredOrders.length,
      totalCost: Number(totalCost.toFixed(2)),
      totalIngredientsSpend: Number(totalIngredientsSpend.toFixed(2)),
      totalEstimatedSale: Number(totalEstimatedSale.toFixed(2)),
      totalEstimatedProfit: Number(totalEstimatedProfit.toFixed(2)),
      totalUnits: Number(totalUnits.toFixed(2)),
      totalWaste: Number(totalWaste.toFixed(2)),
      avgMargin,
      prodStockValuation: Number(prodStockValuation.toFixed(2)),
      recipeRanking: Array.from(byRecipe.values()).sort((a, b) => b.profit - a.profit),
      ingredientRanking: Array.from(byIngredient.values()).sort(
        (a, b) => b.totalCost - a.totalCost
      ),
    };
  }, [filteredOrders, productionStock, productsById]);

  return (
    <div className="space-y-5">
      {/* Selector de Período */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <BarChart3 size={18} className="text-blue-600 dark:text-blue-400" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Rendimiento, Gasto en Insumos y Ganancias de Producción
          </h2>
        </div>

        <div className="inline-flex rounded-2xl bg-slate-100 p-1 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
          {(
            [
              { id: "today", label: "Hoy" },
              { id: "7d", label: "7 días" },
              { id: "30d", label: "30 días" },
              { id: "all", label: "Todo" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPeriod(opt.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                period === opt.id
                  ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white"
                  : "text-slate-600 dark:text-slate-300"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* KPIs principales */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Gasto en Insumos / Costo
            </span>
            <Wallet size={16} className="text-rose-500" />
          </div>
          <p className="mt-1.5 text-2xl font-extrabold font-mono text-rose-600 dark:text-rose-400">
            {currency.format(stats.totalCost)}
          </p>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            Materia prima: {currency.format(stats.totalIngredientsSpend)}
          </span>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Valor Producido (Venta)
            </span>
            <Layers size={16} className="text-blue-500" />
          </div>
          <p className="mt-1.5 text-2xl font-extrabold font-mono text-slate-900 dark:text-white">
            {currency.format(stats.totalEstimatedSale)}
          </p>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            {stats.lotsCount} lote{stats.lotsCount === 1 ? "" : "s"} • {stats.totalUnits} u. elaboradas
          </span>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Ganancia Neta Estimada
            </span>
            <TrendingUp size={16} className="text-emerald-500" />
          </div>
          <p className="mt-1.5 text-2xl font-extrabold font-mono text-emerald-600 dark:text-emerald-400">
            {currency.format(stats.totalEstimatedProfit)}
          </p>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            Margen promedio: {stats.avgMargin}% sobre venta
          </span>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Capital en Stock Prod.
            </span>
            <Package size={16} className="text-amber-500" />
          </div>
          <p className="mt-1.5 text-2xl font-extrabold font-mono text-slate-900 dark:text-white">
            {currency.format(stats.prodStockValuation)}
          </p>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            Valorizado a costo actual
          </span>
        </div>
      </div>

      {/* Desglose por Receta + Gasto por Insumo */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Producción por Receta */}
        <div className="lg:col-span-7 rounded-2xl sm:rounded-3xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden shadow-2xs">
          <div className="border-b border-slate-100 dark:border-slate-800 px-4 py-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Rentabilidad por Producto Elaborado
            </h3>
          </div>
          {stats.recipeRanking.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No hay lotes completados en este período.
            </p>
          ) : (
            <>
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50/90 dark:bg-slate-800/70 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Producto</th>
                      <th className="px-3 py-2.5 text-right">Lotes / Cant.</th>
                      <th className="px-3 py-2.5 text-right">Gasto</th>
                      <th className="px-4 py-2.5 text-right">Ganancia</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {stats.recipeRanking.map((row) => {
                      const margin =
                        row.sale > 0 ? Number(((row.profit / row.sale) * 100).toFixed(1)) : 0;
                      return (
                        <tr key={row.recipeId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-2.5 font-bold text-slate-900 dark:text-white">
                            {row.name}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-600 dark:text-slate-300">
                            {row.lots} ({Number(row.units.toFixed(2))})
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-rose-600 dark:text-rose-400">
                            {currency.format(row.cost)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            +{currency.format(row.profit)}{" "}
                            <span className="text-[10px] text-slate-400">({margin}%)</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="block sm:hidden divide-y divide-slate-100 dark:divide-slate-800">
                {stats.recipeRanking.map((row) => (
                  <div key={row.recipeId} className="p-3.5 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 dark:text-white">{row.name}</span>
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        +{currency.format(row.profit)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      <span>
                        {row.lots} lotes • {Number(row.units.toFixed(2))} u.
                      </span>
                      <span>Gasto: {currency.format(row.cost)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Consumo y Gasto por Insumo */}
        <div className="lg:col-span-5 rounded-2xl sm:rounded-3xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden shadow-2xs">
          <div className="border-b border-slate-100 dark:border-slate-800 px-4 py-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Gasto por Insumo Consumido
            </h3>
          </div>
          {stats.ingredientRanking.length === 0 ? (
            <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              Sin consumo de insumos registrado en este período.
            </p>
          ) : (
            <div className="p-4 space-y-3">
              {stats.ingredientRanking.slice(0, 10).map((ing) => {
                const pct =
                  stats.totalIngredientsSpend > 0
                    ? Math.round((ing.totalCost / stats.totalIngredientsSpend) * 100)
                    : 0;
                return (
                  <div key={ing.productId} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white truncate">
                        {ing.name}
                      </span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white shrink-0">
                        {currency.format(ing.totalCost)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      <span>
                        Consumido: {Number(ing.stockDeducted.toFixed(3))} {ing.unit}
                      </span>
                      <span>{pct}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-blue-600 dark:bg-blue-500"
                        style={{ width: `${Math.min(100, Math.max(2, pct))}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
