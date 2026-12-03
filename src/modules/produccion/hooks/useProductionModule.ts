import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuthStore } from "@/features/auth/store/auth.store";
import { useProductsStore } from "@/features/products/store/products.store";
import { useTenant } from "@/features/tenant/hooks/useTenant";
import { productsService } from "@/services/products.service";
import { salesService } from "@/services/sales.service";
import {
  calculateRecipeFinancials,
  productionService,
  type RecipeFinancialSummary,
  type SaveRecipePayload,
} from "@/services/production.service";
import { formatErrorMessage } from "@/utils/errors";
import type {
  Product,
  ProductionInputMode,
  ProductionOrder,
  ProductionStockItem,
  ProductionStockMovement,
  Recipe,
  RecipeItem,
  SaleItem,
} from "@/types/entities";

export interface RecipeSalesStats {
  soldUnits: number;
  soldRevenue: number;
  soldProfit: number;
  profitPerSoldUnit: number;
}

export interface EnrichedRecipe {
  recipe: Recipe;
  items: RecipeItem[];
  finishedProduct: Product | undefined;
  financials: RecipeFinancialSummary;
  salesStats: RecipeSalesStats;
}

export const useProductionModule = () => {
  const { tenantId } = useTenant();
  const user = useAuthStore((s) => s.user);
  const storeProducts = useProductsStore((s) => s.products);
  const loadedTenantId = useProductsStore((s) => s.loadedTenantId);
  const loadCatalog = useProductsStore((s) => s.loadCatalog);
  const upsertProduct = useProductsStore((s) => s.upsertProduct);

  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [recipeItems, setRecipeItems] = useState<RecipeItem[]>([]);
  const [orders, setOrders] = useState<ProductionOrder[]>([]);
  const [productionStock, setProductionStock] = useState<ProductionStockItem[]>([]);
  const [productionStockMovements, setProductionStockMovements] = useState<
    ProductionStockMovement[]
  >([]);
  const [saleItems, setSaleItems] = useState<SaleItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isMutating, setIsMutating] = useState(false);
  const [isSyncingBackground, setIsSyncingBackground] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasLoadedOnceRef = useRef(false);

  const loadData = useCallback(
    async (options?: { forceCatalog?: boolean; silent?: boolean }) => {
      if (!tenantId) {
        setIsLoading(false);
        return;
      }

      if (!options?.silent && !hasLoadedOnceRef.current) {
        setIsLoading(true);
      }
      setError(null);

      try {
        const needsCatalog =
          options?.forceCatalog ||
          loadedTenantId !== tenantId ||
          useProductsStore.getState().products.length === 0;

        const [recipeList, itemList, orderList, stockList, movList] = await Promise.all([
          productionService.getRecipesByTenant(tenantId),
          productionService.getRecipeItemsByTenant(tenantId),
          productionService.getOrdersByTenant(tenantId, 300),
          productionService.getProductionStockByTenant(tenantId),
          productionService.getProductionStockMovementsByTenant(tenantId, 150),
          needsCatalog ? loadCatalog(tenantId, Boolean(options?.forceCatalog)) : Promise.resolve(),
        ]);

        setRecipes(recipeList);
        setRecipeItems(itemList);
        setOrders(orderList);
        setProductionStock(stockList);
        setProductionStockMovements(movList);
        hasLoadedOnceRef.current = true;

        // Consultar ventas solo de los productos con receta (liviano y en paralelo en background)
        const recipeProductIds = Array.from(
          new Set(recipeList.map((r) => r.product_id).filter(Boolean))
        );
        if (recipeProductIds.length > 0) {
          salesService
            .getItemsByProductIds(tenantId, recipeProductIds)
            .then((items) => setSaleItems(items))
            .catch(() => {
              // No bloquear el módulo si falla la métrica de ventas
            });
        } else {
          setSaleItems([]);
        }
      } catch (err) {
        setError(formatErrorMessage(err, "No se pudo cargar el módulo de producción"));
      } finally {
        setIsLoading(false);
      }
    },
    [tenantId, loadedTenantId, loadCatalog]
  );

  useEffect(() => {
    hasLoadedOnceRef.current = false;
    void loadData();
  }, [tenantId]); // eslint-disable-line react-hooks/exhaustive-deps

  const products = useMemo(
    () => storeProducts.filter((p) => p.is_active !== false),
    [storeProducts]
  );

  const productsById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const productionStockByProductId = useMemo(
    () => new Map(productionStock.map((s) => [s.product_id, s])),
    [productionStock]
  );

  const recipeProductIdsSet = useMemo(
    () => new Set(recipes.map((r) => r.product_id)),
    [recipes]
  );

  const recipeIngredientIdsSet = useMemo(
    () => new Set(recipeItems.map((i) => i.ingredient_product_id)),
    [recipeItems]
  );

  const itemsByRecipeId = useMemo(() => {
    const map = new Map<string, RecipeItem[]>();
    for (const item of recipeItems) {
      const list = map.get(item.recipe_id) ?? [];
      list.push(item);
      map.set(item.recipe_id, list);
    }
    return map;
  }, [recipeItems]);

  const salesByProductId = useMemo(() => {
    const map = new Map<string, { units: number; revenue: number }>();
    for (const item of saleItems) {
      const prev = map.get(item.product_id) ?? { units: 0, revenue: 0 };
      map.set(item.product_id, {
        units: prev.units + (Number(item.quantity) || 0),
        revenue: prev.revenue + (Number(item.line_total) || 0),
      });
    }
    return map;
  }, [saleItems]);

  const enrichedRecipes = useMemo<EnrichedRecipe[]>(() => {
    return recipes.map((recipe) => {
      const items = itemsByRecipeId.get(recipe.id) ?? [];
      const finishedProduct = productsById.get(recipe.product_id);
      const financials = calculateRecipeFinancials(
        recipe,
        items,
        finishedProduct,
        productsById,
        productionStockByProductId
      );

      const salesAgg = salesByProductId.get(recipe.product_id) ?? { units: 0, revenue: 0 };
      const soldUnits = Number(salesAgg.units.toFixed(3));
      const soldRevenue = Number(salesAgg.revenue.toFixed(2));
      const soldCost = Number((soldUnits * financials.unitCost).toFixed(2));
      const soldProfit = Number((soldRevenue - soldCost).toFixed(2));
      const profitPerSoldUnit =
        soldUnits > 0
          ? Number((soldProfit / soldUnits).toFixed(2))
          : financials.unitProfit;

      return {
        recipe,
        items,
        finishedProduct,
        financials,
        salesStats: {
          soldUnits,
          soldRevenue,
          soldProfit,
          profitPerSoldUnit,
        },
      };
    });
  }, [recipes, itemsByRecipeId, productsById, productionStockByProductId, salesByProductId]);

  const createFinishedProduct = useCallback(
    async (input: {
      name: string;
      category: string;
      price: number;
      saleMode: "unit" | "weight";
      code?: string;
    }): Promise<Product | null> => {
      if (!tenantId) return null;
      const created = await productsService.create(tenantId, {
        code: input.code?.trim() || null,
        name: input.name.trim(),
        image_url: null,
        brand: null,
        supplier: null,
        is_favorite: false,
        description: "Producto elaborado",
        price: Number(input.price) || 0,
        cost_price: 0,
        stock_current: 0,
        stock_min: null,
        stock_max: null,
        category: input.category.trim() || "Elaborados",
        subcategory: null,
        sale_mode: input.saleMode,
        currency_code: "ARS",
        vat_percent: 21,
        profit_percent: 0,
        price_without_vat: Number(((Number(input.price) || 0) / 1.21).toFixed(2)),
        is_active: true,
      });
      upsertProduct(created);
      return created;
    },
    [tenantId, upsertProduct]
  );

  const saveRecipe = useCallback(
    async (payload: SaveRecipePayload): Promise<boolean> => {
      if (!tenantId) return false;
      setIsMutating(true);
      try {
        await productionService.saveRecipeWithItems(tenantId, payload, productsById);
        await loadData({ forceCatalog: Boolean(payload.syncProductPricing), silent: true });
        return true;
      } catch (err) {
        setError(formatErrorMessage(err, "Error al guardar la receta"));
        return false;
      } finally {
        setIsMutating(false);
      }
    },
    [tenantId, productsById, loadData]
  );

  const deleteRecipe = useCallback(
    async (recipeId: string): Promise<boolean> => {
      if (!tenantId) return false;
      setIsMutating(true);
      try {
        await productionService.deleteRecipe(tenantId, recipeId);
        await loadData({ silent: true });
        return true;
      } catch (err) {
        setError(
          formatErrorMessage(err, "No se pudo eliminar la receta (puede tener órdenes asociadas)")
        );
        return false;
      } finally {
        setIsMutating(false);
      }
    },
    [tenantId, loadData]
  );

  const transferStockBatch = useCallback(
    (params: {
      items: Array<{ product: Product; quantity: number }>;
      direction: "to_production" | "to_general";
      notes?: string;
    }): { ok: boolean; error?: string } => {
      if (!tenantId) return { ok: false, error: "Tenant no disponible" };

      const validItems = params.items
        .map((i) => ({ product: i.product, qty: Number((Number(i.quantity) || 0).toFixed(4)) }))
        .filter((i) => i.qty > 0);

      if (validItems.length === 0) {
        return { ok: false, error: "Agregá al menos un insumo con cantidad mayor a 0" };
      }

      // Validación sincrónica inmediata
      for (const { product, qty } of validItems) {
        const currentGeneral = Number(product.stock_current) || 0;
        const currentProd = Number(productionStockByProductId.get(product.id)?.quantity) || 0;
        if (params.direction === "to_production" && qty > currentGeneral) {
          return {
            ok: false,
            error: `Stock general insuficiente para "${product.name}". Disponible: ${currentGeneral}`,
          };
        }
        if (params.direction === "to_general" && qty > currentProd) {
          return {
            ok: false,
            error: `Stock de producción insuficiente para devolver "${product.name}". Disponible: ${currentProd}`,
          };
        }
      }

      setError(null);
      const snapshotProdMap = new Map(productionStockByProductId);
      const nowIso = new Date().toISOString();

      // 1. Actualización optimista instantánea (0ms) en memoria y store
      setProductionStock((prev) => {
        const nextMap = new Map(prev.map((s) => [s.product_id, { ...s }]));
        for (const { product, qty } of validItems) {
          const existing = nextMap.get(product.id);
          const curProd = Number(existing?.quantity) || 0;
          const nextProd =
            params.direction === "to_production"
              ? Number((curProd + qty).toFixed(4))
              : Number(Math.max(0, curProd - qty).toFixed(4));
          if (existing) {
            existing.quantity = nextProd;
            existing.updated_at = nowIso;
          } else {
            nextMap.set(product.id, {
              id: `temp-${product.id}-${Date.now()}`,
              tenant_id: tenantId,
              product_id: product.id,
              quantity: nextProd,
              created_at: nowIso,
              updated_at: nowIso,
            });
          }
        }
        return Array.from(nextMap.values());
      });

      setProductionStockMovements((prev) => {
        const added: ProductionStockMovement[] = validItems.map(({ product, qty }, idx) => ({
          id: `temp-mov-${Date.now()}-${idx}`,
          tenant_id: tenantId,
          product_id: product.id,
          movement_type: params.direction === "to_production" ? "transfer_in" : "transfer_out",
          quantity: qty,
          reference_id: null,
          notes:
            params.notes?.trim() ||
            (params.direction === "to_production"
              ? `Apartado a Stock de Producción: ${product.name}`
              : `Devuelto a Stock General: ${product.name}`),
          created_by: user?.id ?? null,
          created_at: nowIso,
          updated_at: nowIso,
        }));
        return [...added, ...prev];
      });

      for (const { product, qty } of validItems) {
        const curGeneral = Number(product.stock_current) || 0;
        const nextGeneral =
          params.direction === "to_production"
            ? Number(Math.max(0, curGeneral - qty).toFixed(4))
            : Number((curGeneral + qty).toFixed(4));
        upsertProduct({ ...product, stock_current: nextGeneral });
      }

      // 2. Persistencia en segundo plano (sin bloquear la UI)
      setIsSyncingBackground(true);
      void (async () => {
        try {
          await productionService.transferProductionStockBatch(tenantId, {
            items: params.items,
            direction: params.direction,
            productionStockByProductId: snapshotProdMap,
            notes: params.notes,
            userId: user?.id ?? null,
          });
          const [stockList, movList] = await Promise.all([
            productionService.getProductionStockByTenant(tenantId),
            productionService.getProductionStockMovementsByTenant(tenantId, 150),
          ]);
          setProductionStock(stockList);
          setProductionStockMovements(movList);
        } catch (err) {
          setError(
            formatErrorMessage(
              err,
              "Error al sincronizar el movimiento de stock en segundo plano"
            )
          );
          await loadData({ forceCatalog: true, silent: true });
        } finally {
          setIsSyncingBackground(false);
        }
      })();

      return { ok: true };
    },
    [tenantId, productionStockByProductId, user?.id, upsertProduct, loadData]
  );

  const produceOrder = useCallback(
    async (params: {
      enriched: EnrichedRecipe;
      inputMode: ProductionInputMode;
      amount: number;
      wasteUnits?: number;
      allowGeneralStockFallback?: boolean;
      notes?: string;
    }): Promise<ProductionOrder | null> => {
      if (!tenantId || !params.enriched.finishedProduct) return null;
      setIsMutating(true);
      setError(null);
      try {
        const order = await productionService.executeProductionOrder(tenantId, {
          recipe: params.enriched.recipe,
          items: params.enriched.items,
          finishedProduct: params.enriched.finishedProduct,
          productsById,
          productionStockByProductId,
          inputMode: params.inputMode,
          amount: params.amount,
          wasteUnits: params.wasteUnits,
          allowGeneralStockFallback: params.allowGeneralStockFallback,
          notes: params.notes,
          userId: user?.id ?? null,
        });
        await loadData({ forceCatalog: true, silent: true });
        return order;
      } catch (err) {
        setError(formatErrorMessage(err, "No se pudo registrar la producción"));
        return null;
      } finally {
        setIsMutating(false);
      }
    },
    [tenantId, productsById, productionStockByProductId, user?.id, loadData]
  );

  const cancelOrder = useCallback(
    async (order: ProductionOrder): Promise<boolean> => {
      if (!tenantId) return false;
      setIsMutating(true);
      try {
        await productionService.cancelProductionOrder(
          tenantId,
          order,
          productsById,
          productionStockByProductId,
          user?.id ?? null
        );
        await loadData({ forceCatalog: true, silent: true });
        return true;
      } catch (err) {
        setError(formatErrorMessage(err, "No se pudo anular el lote de producción"));
        return false;
      } finally {
        setIsMutating(false);
      }
    },
    [tenantId, productsById, productionStockByProductId, user?.id, loadData]
  );

  const categories = useMemo(() => {
    const set = new Set<string>(["Elaborados"]);
    for (const p of products) {
      if (p.category) set.add(p.category);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products]);

  return {
    tenantId,
    products,
    productsById,
    productionStock,
    productionStockByProductId,
    productionStockMovements,
    recipeProductIdsSet,
    recipeIngredientIdsSet,
    categories,
    enrichedRecipes,
    orders,
    isLoading,
    isMutating,
    isSyncingBackground,
    error,
    setError,
    loadData,
    createFinishedProduct,
    saveRecipe,
    deleteRecipe,
    transferStockBatch,
    produceOrder,
    cancelOrder,
  };
};
