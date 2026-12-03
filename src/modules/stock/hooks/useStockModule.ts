import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuthStore } from "@/features/auth/store/auth.store";
import { useProductsStore } from "@/features/products/store/products.store";
import { auditService } from "@/services/audit.service";
import { productsService } from "@/services/products.service";
import { settingsService } from "@/services/settings.service";
import { stockService } from "@/services/stock.service";
import type { Product, StockMovement, StockSettings } from "@/types/entities";
import { isStockTrackingEnabled, serializeStockTracking } from "@/utils/stock-tracking";
import type { StockBatchAdjustmentValues } from "@/modules/stock/types/stock-adjustment.types";

type FeedbackType = "success" | "error";

interface StockFeedback {
  type: FeedbackType;
  message: string;
}

type StockMovementFilter = "all" | StockMovement["movement_type"];

const roundQty = (value: number): number => Number(value.toFixed(3));
const sortMovementsDesc = (rows: StockMovement[]): StockMovement[] =>
  [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const normalizeMaxForRules = (value: number | null | undefined): number | null => {
  if (value == null) return null;
  if (value === 0) return null;
  return value;
};

const defaultStockSettings: StockSettings = {
  use_min_max: true,
  alerts_active: true,
  global_low_stock_threshold: 5,
  allow_manual_adjustments: true,
  allow_negative_stock: false,
};

const withTimeout = <T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>;
  const timeoutPromise = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timer);
  });
};

export const useStockModule = (tenantId: string | null, userId: string | null) => {
  // Conectar con el store global en memoria para carga instantánea (0ms)
  const products = useProductsStore((state) => state.products);
  const loadCatalog = useProductsStore((state) => state.loadCatalog);
  const updateProductStockInStore = useProductsStore((state) => state.updateProductStock);
  const upsertProductInStore = useProductsStore((state) => state.upsertProduct);

  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [stockSettings, setStockSettings] = useState<StockSettings>(defaultStockSettings);
  const [movementTypeFilter, setMovementTypeFilter] = useState<StockMovementFilter>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<StockFeedback | null>(null);

  const isMountedRef = useRef(true);
  const isLoadingRef = useRef(false);
  const hasLoadedTenantRef = useRef<string | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const clearFeedback = () => setFeedback(null);

  const patchProductInState = useCallback((productId: string, patch: Partial<Product>) => {
    const existing = products.find((p) => p.id === productId);
    if (existing) {
      upsertProductInStore({ ...existing, ...patch, updated_at: new Date().toISOString() });
    }
  }, [products, upsertProductInStore]);

  const appendMovementInState = useCallback((movement: StockMovement) => {
    setMovements((current) => sortMovementsDesc([movement, ...current]));
  }, []);

  const loadStockData = useCallback(async (force = false) => {
    if (!tenantId) {
      setMovements([]);
      setStockSettings(defaultStockSettings);
      return;
    }

    if (isLoadingRef.current) return;
    isLoadingRef.current = true;
    setIsLoading(true);

    try {
      // 1. Cargar catálogo de productos con timeout seguro (8s)
      const catalogPromise = withTimeout(
        loadCatalog(tenantId, force),
        8000,
        undefined
      );

      // 2. Cargar movimientos recientes de stock (500 registros) con timeout seguro (8s)
      const movementsPromise = withTimeout(
        stockService.getRecentByTenant(tenantId, 500),
        8000,
        [] as StockMovement[]
      );

      // 3. Cargar configuración de stock con timeout seguro (5s)
      const settingsPromise = withTimeout(
        settingsService.getByTenant(tenantId),
        5000,
        null
      );

      const [movementsResult, settingsResult] = await Promise.allSettled([
        movementsPromise,
        settingsPromise,
        catalogPromise,
      ]);

      if (!isMountedRef.current) return;

      if (movementsResult.status === "fulfilled" && Array.isArray(movementsResult.value)) {
        setMovements(sortMovementsDesc(movementsResult.value));
      } else {
        setMovements([]);
      }

      if (settingsResult.status === "fulfilled" && settingsResult.value) {
        setStockSettings(settingsResult.value.stock ?? defaultStockSettings);
      } else {
        setStockSettings(defaultStockSettings);
      }
    } catch {
      if (isMountedRef.current) {
        setFeedback({ type: "error", message: "No se pudieron cargar datos de stock" });
      }
    } finally {
      isLoadingRef.current = false;
      if (isMountedRef.current) {
        setIsLoading(false);
      }
    }
  }, [loadCatalog, tenantId]);

  useEffect(() => {
    if (!tenantId) return;
    if (hasLoadedTenantRef.current === tenantId) return;
    hasLoadedTenantRef.current = tenantId;
    void loadStockData(false);
  }, [tenantId, loadStockData]);

  const applyManualAdjustmentsBulk = async (
    values: StockBatchAdjustmentValues
  ): Promise<boolean> => {
    if (!tenantId) return false;

    const canWriteManual = useAuthStore.getState().hasPermission("stock_ajustes_manuales", "write");
    if (!canWriteManual) {
      setFeedback({
        type: "error",
        message: "No posees permisos para registrar ajustes manuales de stock",
      });
      return false;
    }

    const normalizedAdjustments = values.adjustments
      .map((item) => {
        const quantityIn = roundQty(Math.max(0, item.quantityIn));
        const quantityOut = roundQty(Math.max(0, item.quantityOut));
        return {
          productId: item.productId,
          quantityIn,
          quantityOut,
          netQuantity: roundQty(quantityIn - quantityOut),
        };
      })
      .filter((item) => item.quantityIn > 0 || item.quantityOut > 0);

    if (!normalizedAdjustments.length) {
      setFeedback({
        type: "error",
        message: "No hay cantidades válidas para aplicar",
      });
      return false;
    }

    const productsMap = new Map(products.map((product) => [product.id, product]));
    const notes = values.notes.trim() || null;
    const skippedProducts: string[] = [];
    const movementCreatedBy = userId && uuidPattern.test(userId) ? userId : null;

    let applied = 0;
    let skipped = 0;
    setIsSubmitting(true);

    try {
      for (const adjustment of normalizedAdjustments) {
        const product = productsMap.get(adjustment.productId);
        if (!product) {
          skipped += 1;
          continue;
        }

        const nextStock = roundQty(product.stock_current + adjustment.netQuantity);
        if (!stockSettings.allow_negative_stock && nextStock < 0) {
          skipped += 1;
          skippedProducts.push(product.name);
          continue;
        }

        try {
          if (adjustment.quantityIn > 0) {
            const movementIn = await stockService.create(tenantId, {
              product_id: product.id,
              movement_type: "adjustment",
              quantity: adjustment.quantityIn,
              reference_type: "adjustment",
              reference_id: null,
              notes: notes ? `${notes} | Ajuste manual (+)` : "Ajuste manual (+)",
              created_by: movementCreatedBy,
            });
            appendMovementInState(movementIn);
          }

          if (adjustment.quantityOut > 0) {
            const movementOut = await stockService.create(tenantId, {
              product_id: product.id,
              movement_type: "adjustment",
              quantity: adjustment.quantityOut,
              reference_type: "adjustment",
              reference_id: null,
              notes: notes ? `${notes} | Ajuste manual (-)` : "Ajuste manual (-)",
              created_by: movementCreatedBy,
            });
            appendMovementInState(movementOut);
          }

          await productsService.updateStock(tenantId, product.id, nextStock);

          updateProductStockInStore(product.id, nextStock);

          productsMap.set(product.id, {
            ...product,
            stock_current: nextStock,
            updated_at: new Date().toISOString(),
          });

          applied += 1;
        } catch {
          skipped += 1;
        }
      }

      await auditService.createSafe(tenantId, {
        user_id: userId,
        module: "stock",
        action: "manual_adjustment_bulk",
        entity_type: "stock_movement",
        entity_id: null,
        description: "Ajuste manual de stock en lote",
        metadata: {
          adjustments: normalizedAdjustments,
          applied,
          skipped,
          skipped_products: skippedProducts,
          notes,
        },
      });

      if (!applied) {
        setFeedback({
          type: "error",
          message: "No se pudo aplicar ningún ajuste",
        });
        return false;
      }

      if (skipped > 0) {
        setFeedback({
          type: "error",
          message: `Ajuste parcial aplicado. Ajustados: ${applied} | Omitidos: ${skipped}`,
        });
      } else {
        setFeedback({
          type: "success",
          message: `Ajuste manual aplicado en ${applied} producto(s)`,
        });
      }

      return true;
    } catch {
      setFeedback({ type: "error", message: "No se pudo aplicar el ajuste de stock" });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const updateStockThreshold = async (
    productId: string,
    values: { stockMin: number | null; stockMax: number | null }
  ) => {
    if (!tenantId) return;

    const product = products.find((item) => item.id === productId);
    if (!product) {
      setFeedback({ type: "error", message: "Producto no encontrado" });
      return;
    }

    const normalizedMax = normalizeMaxForRules(values.stockMax);
    if (values.stockMin != null && normalizedMax != null && values.stockMin > normalizedMax) {
      setFeedback({ type: "error", message: "El stock mínimo no puede ser mayor al máximo" });
      return;
    }

    setIsSubmitting(true);
    try {
      const updated = await productsService.update(tenantId, productId, {
        stock_min: values.stockMin,
        stock_max: values.stockMax,
      });
      patchProductInState(productId, {
        stock_min: values.stockMin,
        stock_max: values.stockMax,
      });
      if (updated) {
        upsertProductInStore(updated);
      }
      await auditService.createSafe(tenantId, {
        user_id: userId,
        module: "stock",
        action: "threshold_update",
        entity_type: "product",
        entity_id: productId,
        description: `Umbrales de stock actualizados: ${product.name}`,
        metadata: {
          previous_stock_min: product.stock_min,
          next_stock_min: values.stockMin,
          previous_stock_max: product.stock_max,
          next_stock_max: values.stockMax,
        },
      });
      setFeedback({ type: "success", message: `Mínimo/máximo actualizado en ${product.name}` });
    } catch {
      setFeedback({ type: "error", message: "No se pudo actualizar mínimo/máximo" });
    } finally {
      setIsSubmitting(false);
    }
  };

  const updateStockThresholdBulk = async (
    productIds: string[],
    values: { stockMin?: number | null; stockMax?: number | null }
  ) => {
    if (!tenantId) return;
    const uniqueIds = [...new Set(productIds)];
    if (!uniqueIds.length) {
      setFeedback({ type: "error", message: "Selecciona productos para aplicar cambios masivos" });
      return;
    }

    const normalizedMax = normalizeMaxForRules(values.stockMax);
    if (values.stockMin != null && normalizedMax != null && values.stockMin > normalizedMax) {
      setFeedback({ type: "error", message: "El stock mínimo no puede ser mayor al máximo" });
      return;
    }

    const payload: Partial<Product> = {};
    if ("stockMin" in values) payload.stock_min = values.stockMin ?? null;
    if ("stockMax" in values) payload.stock_max = values.stockMax ?? null;

    if (!Object.keys(payload).length) {
      setFeedback({ type: "error", message: "Indica al menos mínimo o máximo para aplicar" });
      return;
    }

    setIsSubmitting(true);
    let updated = 0;
    let failed = 0;
    try {
      for (const productId of uniqueIds) {
        try {
          const res = await productsService.update(tenantId, productId, payload);
          patchProductInState(productId, payload);
          if (res) upsertProductInStore(res);
          updated += 1;
        } catch {
          failed += 1;
        }
      }

      await auditService.createSafe(tenantId, {
        user_id: userId,
        module: "stock",
        action: "bulk_threshold_update",
        entity_type: "product",
        entity_id: null,
        description: "Actualización masiva de umbrales de stock",
        metadata: {
          product_ids: uniqueIds,
          stock_min: payload.stock_min ?? null,
          stock_max: payload.stock_max ?? null,
          updated,
          failed,
        },
      });

      if (failed > 0) {
        setFeedback({
          type: "error",
          message: `Actualización parcial. Actualizados: ${updated} | Errores: ${failed}`,
        });
      } else {
        setFeedback({
          type: "success",
          message: `Umbrales actualizados en ${updated} producto(s)`,
        });
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const disableStockTracking = async (productId: string): Promise<boolean> => {
    if (!tenantId) return false;

    const product = products.find((item) => item.id === productId);
    if (!product) return false;

    const nextDescription = serializeStockTracking(product.description, false);
    setIsSubmitting(true);
    try {
      const updated = await productsService.update(tenantId, productId, {
        description: nextDescription,
      });
      patchProductInState(productId, { description: nextDescription });
      upsertProductInStore(updated ?? { ...product, description: nextDescription });

      await auditService.createSafe(tenantId, {
        user_id: userId,
        module: "stock",
        action: "disable_stock_tracking",
        entity_type: "product",
        entity_id: productId,
        description: `Seguimiento de stock desactivado desde Control de Stock para: ${product.name}`,
        metadata: {
          previous_track_stock: true,
          next_track_stock: false,
        },
      });

      setFeedback({
        type: "success",
        message: `"${product.name}" fue quitado del seguimiento de stock.`,
      });
      return true;
    } catch {
      setFeedback({
        type: "error",
        message: "No se pudo quitar el producto del seguimiento de stock.",
      });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const productsById = useMemo(
    () => new Map(products.map((product) => [product.id, product])),
    [products]
  );

  const movementRows = useMemo(() => {
    return movements.filter((movement) => {
      if (movementTypeFilter !== "all" && movement.movement_type !== movementTypeFilter) {
        return false;
      }

      if (dateFrom && movement.created_at.slice(0, 10) < dateFrom) return false;
      if (dateTo && movement.created_at.slice(0, 10) > dateTo) return false;

      return true;
    });
  }, [movements, movementTypeFilter, dateFrom, dateTo]);

  const activeProducts = useMemo(() => products.filter((product) => product.is_active), [products]);

  const categoryOptions = useMemo(
    () =>
      [...new Set(activeProducts.map((product) => product.category).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b)
      ),
    [activeProducts]
  );

  const summary = useMemo(() => {
    let lowStock = 0;
    let overMax = 0;
    let unassigned = 0;

    for (const product of activeProducts) {
      if (!isStockTrackingEnabled(product.description)) continue;
      const min = product.stock_min;
      const max = product.stock_max != null && product.stock_max > 0 ? product.stock_max : null;

      if (min == null && max == null) {
        unassigned += 1;
      } else if (min != null && product.stock_current <= min) {
        lowStock += 1;
      } else if (max != null && product.stock_current > max) {
        overMax += 1;
      }
    }

    return {
      activeProducts: activeProducts.length,
      lowStock,
      overMax,
      unassigned,
    };
  }, [activeProducts]);

  return {
    products,
    stockSettings,
    productsById,
    movementRows,
    summary,
    movementTypeFilter,
    setMovementTypeFilter,
    dateFrom,
    setDateFrom,
    dateTo,
    setDateTo,
    isLoading,
    isSubmitting,
    feedback,
    clearFeedback,
    reload: () => loadStockData(true),
    applyManualAdjustmentsBulk,
    updateStockThreshold,
    updateStockThresholdBulk,
    disableStockTracking,
    categoryOptions,
  };
};

