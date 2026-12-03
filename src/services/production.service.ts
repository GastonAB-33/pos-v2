import { dbTables } from "@/lib/database/tables";
import {
  TenantCrudService,
  type CreateEntityInput,
  type UpdateEntityInput,
} from "@/services/base/tenant-crud.service";
import { productsService } from "@/services/products.service";
import { stockService, type CreateStockMovementInput } from "@/services/stock.service";
import type {
  Product,
  ProductionIngredientSnapshot,
  ProductionInputMode,
  ProductionOrder,
  ProductionStockItem,
  ProductionStockMovement,
  Recipe,
  RecipeInputUnit,
  RecipeItem,
  RecipeYieldUnit,
} from "@/types/entities";

const recipesCrud = new TenantCrudService<Recipe>(dbTables.recipes);
const recipeItemsCrud = new TenantCrudService<RecipeItem>(dbTables.recipe_items);
const productionOrdersCrud = new TenantCrudService<ProductionOrder>(dbTables.production_orders);
const productionStockCrud = new TenantCrudService<ProductionStockItem>(dbTables.production_stock);
const productionStockMovementsCrud = new TenantCrudService<ProductionStockMovement>(
  dbTables.production_stock_movements
);

export type CreateRecipeInput = CreateEntityInput<Recipe>;
export type UpdateRecipeInput = UpdateEntityInput<Recipe>;

export interface RecipeItemDraft {
  ingredient_product_id: string;
  quantity_per_batch: number;
  input_unit: RecipeInputUnit;
  unit_content?: number | null;
}

export interface SaveRecipePayload {
  id?: string;
  product_id: string;
  name: string;
  batch_yield: number;
  yield_unit: RecipeYieldUnit;
  indirect_cost: number;
  notes?: string | null;
  is_active?: boolean;
  items: RecipeItemDraft[];
  syncProductPricing?: boolean;
  targetSalePrice?: number;
}

export interface RecipeFinancialSummary {
  ingredientsCostPerBatch: number;
  totalCostPerBatch: number;
  unitCost: number;
  salePrice: number;
  unitProfit: number;
  marginPercent: number;
  maxProducibleFromProduction: number | null;
  maxProducibleUnits: number | null;
  limitingIngredientName: string | null;
}

export interface ExecuteProductionPayload {
  recipe: Recipe;
  items: RecipeItem[];
  finishedProduct: Product;
  productsById: Map<string, Product>;
  productionStockByProductId: Map<string, ProductionStockItem>;
  inputMode: ProductionInputMode;
  amount: number;
  wasteUnits?: number;
  allowGeneralStockFallback?: boolean;
  notes?: string;
  userId?: string | null;
}

export interface TransferProductionStockPayload {
  product: Product;
  quantity: number;
  direction: "to_production" | "to_general";
  notes?: string;
  userId?: string | null;
}

export interface TransferProductionStockBatchPayload {
  items: Array<{ product: Product; quantity: number }>;
  direction: "to_production" | "to_general";
  productionStockByProductId: Map<string, ProductionStockItem>;
  notes?: string;
  userId?: string | null;
}

const round3 = (n: number): number => Number(n.toFixed(3));
const round4 = (n: number): number => Number(n.toFixed(4));
const round2 = (n: number): number => Number(n.toFixed(2));

/**
 * Convierte la cantidad cargada en la receta (ej. 350 g, 100 ml) a la unidad base
 * en la que se almacena el stock del producto insumo (ej. 0.350 kg, o 0.1111 botellas de 900ml).
 */
export const convertInputToStockQuantity = (
  quantity: number,
  inputUnit: RecipeInputUnit,
  ingredientSaleMode: Product["sale_mode"],
  unitContent?: number | null
): number => {
  if (ingredientSaleMode === "weight") {
    if (inputUnit === "g" || inputUnit === "ml") return round4(quantity / 1000);
    return round4(quantity);
  }
  // Producto almacenado por unidad (ej. botella de 900 ml, paquete de 500 g, bidón de 5 L)
  if (inputUnit === "unit") return round4(quantity);
  if (inputUnit === "ml" || inputUnit === "g") {
    const content = unitContent && unitContent > 0 ? unitContent : 1000;
    return round4(quantity / content);
  }
  if (inputUnit === "l" || inputUnit === "kg") {
    const content = unitContent && unitContent > 0 ? unitContent : 1;
    return round4(quantity / content);
  }
  return round4(quantity);
};

/**
 * Calcula costos de tanda, costo por unidad, ganancia y máximo producible
 * tanto con el Stock de Producción como con el Stock combinado (Producción + General).
 */
export const calculateRecipeFinancials = (
  recipe: Pick<Recipe, "batch_yield" | "indirect_cost">,
  items: Array<
    Pick<RecipeItem, "ingredient_product_id" | "quantity_per_batch" | "input_unit" | "unit_content">
  >,
  finishedProduct: Product | undefined,
  productsById: Map<string, Product>,
  productionStockByProductId?: Map<string, ProductionStockItem>
): RecipeFinancialSummary => {
  const safeYield = Math.max(0.001, Number(recipe.batch_yield) || 1);
  let ingredientsCostPerBatch = 0;
  let maxProducibleFromProduction: number | null = null;
  let maxProducibleUnits: number | null = null;
  let limitingIngredientName: string | null = null;

  for (const item of items) {
    const ing = productsById.get(item.ingredient_product_id);
    if (!ing) continue;

    const stockQtyPerBatch = convertInputToStockQuantity(
      Number(item.quantity_per_batch) || 0,
      item.input_unit,
      ing.sale_mode,
      item.unit_content
    );
    const ingCost = Number(ing.cost_price) || 0;
    ingredientsCostPerBatch += stockQtyPerBatch * ingCost;

    if (stockQtyPerBatch > 0) {
      const prodStock = Math.max(
        0,
        Number(productionStockByProductId?.get(ing.id)?.quantity) || 0
      );
      const generalStock = Math.max(0, Number(ing.stock_current) || 0);
      const combinedStock = prodStock + generalStock;

      const prodUnitsPossible = Math.floor((prodStock / stockQtyPerBatch) * safeYield * 1000) / 1000;
      if (maxProducibleFromProduction === null || prodUnitsPossible < maxProducibleFromProduction) {
        maxProducibleFromProduction = Math.max(0, round3(prodUnitsPossible));
      }

      const totalUnitsPossible =
        Math.floor((combinedStock / stockQtyPerBatch) * safeYield * 1000) / 1000;
      if (maxProducibleUnits === null || totalUnitsPossible < maxProducibleUnits) {
        maxProducibleUnits = Math.max(0, round3(totalUnitsPossible));
        limitingIngredientName = ing.name;
      }
    }
  }

  const indirect = Math.max(0, Number(recipe.indirect_cost) || 0);
  const totalCostPerBatch = round2(ingredientsCostPerBatch + indirect);
  const unitCost = round2(totalCostPerBatch / safeYield);
  const salePrice = Number(finishedProduct?.price) || 0;
  const unitProfit = round2(salePrice - unitCost);
  const marginPercent = salePrice > 0 ? round2((unitProfit / salePrice) * 100) : 0;

  return {
    ingredientsCostPerBatch: round2(ingredientsCostPerBatch),
    totalCostPerBatch,
    unitCost,
    salePrice,
    unitProfit,
    marginPercent,
    maxProducibleFromProduction,
    maxProducibleUnits,
    limitingIngredientName,
  };
};

export const productionService = {
  getRecipesByTenant: (tenantId: string) =>
    recipesCrud.query(tenantId, { order: { column: "name", ascending: true } }),

  getRecipeItemsByTenant: (tenantId: string) => recipeItemsCrud.getAllByTenant(tenantId),

  getOrdersByTenant: (tenantId: string, limit = 300) =>
    productionOrdersCrud.query(tenantId, {
      order: { column: "created_at", ascending: false },
      limit,
    }),

  getProductionStockByTenant: (tenantId: string) =>
    productionStockCrud.getAllByTenant(tenantId),

  getProductionStockMovementsByTenant: (tenantId: string, limit = 150) =>
    productionStockMovementsCrud.query(tenantId, {
      order: { column: "created_at", ascending: false },
      limit,
    }),

  /**
   * Transfiere mercadería entre el Stock General (Ventas) y el Stock Interno de Producción.
   */
  async transferProductionStock(
    tenantId: string,
    payload: TransferProductionStockPayload
  ): Promise<void> {
    const { product, quantity, direction, notes, userId } = payload;
    const qty = round4(Math.max(0, Number(quantity) || 0));
    if (qty <= 0) throw new Error("La cantidad a transferir debe ser mayor a 0");

    const existingList = await productionStockCrud.query(tenantId, {
      eq: { product_id: product.id },
    });
    const existingProd = existingList[0] ?? null;
    const currentProdQty = Number(existingProd?.quantity) || 0;
    const currentGeneralQty = Number(product.stock_current) || 0;

    if (direction === "to_production") {
      if (qty > currentGeneralQty) {
        throw new Error(
          `Stock general insuficiente para "${product.name}". Disponible: ${currentGeneralQty}`
        );
      }

      const nextGeneral = round4(Math.max(0, currentGeneralQty - qty));
      const nextProd = round4(currentProdQty + qty);

      await productsService.update(tenantId, product.id, { stock_current: nextGeneral });

      if (existingProd) {
        await productionStockCrud.update(tenantId, existingProd.id, { quantity: nextProd });
      } else {
        await productionStockCrud.create(tenantId, {
          product_id: product.id,
          quantity: nextProd,
        });
      }

      const noteText = notes?.trim() || `Apartado a Stock de Producción: ${product.name}`;
      await Promise.all([
        stockService.create(tenantId, {
          product_id: product.id,
          movement_type: "out",
          quantity: qty,
          reference_type: "production_transfer",
          reference_id: null,
          notes: noteText,
          created_by: userId ?? null,
        }),
        productionStockMovementsCrud.create(tenantId, {
          product_id: product.id,
          movement_type: "transfer_in",
          quantity: qty,
          reference_id: null,
          notes: noteText,
          created_by: userId ?? null,
        }),
      ]);
    } else {
      if (qty > currentProdQty) {
        throw new Error(
          `Stock de producción insuficiente para devolver "${product.name}". Disponible: ${currentProdQty}`
        );
      }

      const nextProd = round4(Math.max(0, currentProdQty - qty));
      const nextGeneral = round4(currentGeneralQty + qty);

      if (existingProd) {
        await productionStockCrud.update(tenantId, existingProd.id, { quantity: nextProd });
      }

      await productsService.update(tenantId, product.id, { stock_current: nextGeneral });

      const noteText = notes?.trim() || `Devuelto a Stock General: ${product.name}`;
      await Promise.all([
        productionStockMovementsCrud.create(tenantId, {
          product_id: product.id,
          movement_type: "transfer_out",
          quantity: qty,
          reference_id: null,
          notes: noteText,
          created_by: userId ?? null,
        }),
        stockService.create(tenantId, {
          product_id: product.id,
          movement_type: "in",
          quantity: qty,
          reference_type: "production_transfer",
          reference_id: null,
          notes: noteText,
          created_by: userId ?? null,
        }),
      ]);
    }
  },

  /**
   * Transfiere múltiples productos en lote entre Stock General y Stock de Producción
   * usando operaciones paralelas y batch inserts para máxima velocidad.
   */
  async transferProductionStockBatch(
    tenantId: string,
    payload: TransferProductionStockBatchPayload
  ): Promise<void> {
    const { items, direction, productionStockByProductId, notes, userId } = payload;
    const validItems = items
      .map((i) => ({ product: i.product, qty: round4(Math.max(0, Number(i.quantity) || 0)) }))
      .filter((i) => i.qty > 0);

    if (validItems.length === 0) {
      throw new Error("Agregá al menos un insumo con cantidad mayor a 0");
    }

    // Validar disponibilidad antes de ejecutar
    for (const { product, qty } of validItems) {
      const currentGeneral = Number(product.stock_current) || 0;
      const currentProd = Number(productionStockByProductId.get(product.id)?.quantity) || 0;
      if (direction === "to_production" && qty > currentGeneral) {
        throw new Error(
          `Stock general insuficiente para "${product.name}". Disponible: ${currentGeneral}`
        );
      }
      if (direction === "to_general" && qty > currentProd) {
        throw new Error(
          `Stock de producción insuficiente para devolver "${product.name}". Disponible: ${currentProd}`
        );
      }
    }

    const stockMovements: CreateStockMovementInput[] = [];
    const prodMovements: Array<CreateEntityInput<ProductionStockMovement>> = [];

    await Promise.all(
      validItems.map(async ({ product, qty }) => {
        const existingProd = productionStockByProductId.get(product.id) ?? null;
        const currentProdQty = Number(existingProd?.quantity) || 0;
        const currentGeneralQty = Number(product.stock_current) || 0;

        const nextGeneral =
          direction === "to_production"
            ? round4(Math.max(0, currentGeneralQty - qty))
            : round4(currentGeneralQty + qty);
        const nextProd =
          direction === "to_production"
            ? round4(currentProdQty + qty)
            : round4(Math.max(0, currentProdQty - qty));

        const noteText =
          notes?.trim() ||
          (direction === "to_production"
            ? `Apartado a Stock de Producción: ${product.name}`
            : `Devuelto a Stock General: ${product.name}`);

        await Promise.all([
          productsService.update(tenantId, product.id, { stock_current: nextGeneral }),
          existingProd
            ? productionStockCrud.update(tenantId, existingProd.id, { quantity: nextProd })
            : productionStockCrud.create(tenantId, {
                product_id: product.id,
                quantity: nextProd,
              }),
        ]);

        stockMovements.push({
          product_id: product.id,
          movement_type: direction === "to_production" ? "out" : "in",
          quantity: qty,
          reference_type: "production_transfer",
          reference_id: null,
          notes: noteText,
          created_by: userId ?? null,
        });

        prodMovements.push({
          product_id: product.id,
          movement_type: direction === "to_production" ? "transfer_in" : "transfer_out",
          quantity: qty,
          reference_id: null,
          notes: noteText,
          created_by: userId ?? null,
        });
      })
    );

    await Promise.all([
      stockMovements.length ? stockService.createMany(tenantId, stockMovements) : Promise.resolve(),
      prodMovements.length
        ? productionStockMovementsCrud.createMany(tenantId, prodMovements)
        : Promise.resolve(),
    ]);
  },

  async saveRecipeWithItems(
    tenantId: string,
    payload: SaveRecipePayload,
    productsById: Map<string, Product>
  ): Promise<{ recipe: Recipe; items: RecipeItem[] }> {
    const cleanItems = payload.items.filter(
      (i) => i.ingredient_product_id && Number(i.quantity_per_batch) > 0
    );

    const recipeData: CreateRecipeInput = {
      product_id: payload.product_id,
      name: payload.name.trim(),
      batch_yield: Math.max(0.001, Number(payload.batch_yield) || 1),
      yield_unit: payload.yield_unit,
      indirect_cost: Math.max(0, Number(payload.indirect_cost) || 0),
      notes: payload.notes?.trim() || null,
      is_active: payload.is_active ?? true,
    };

    let savedRecipe: Recipe;
    if (payload.id) {
      const updatedRecipe = await recipesCrud.update(tenantId, payload.id, recipeData);
      if (!updatedRecipe) {
        throw new Error("No se encontró la receta a actualizar");
      }
      savedRecipe = updatedRecipe;
      const existingItems = await recipeItemsCrud.query(tenantId, {
        eq: { recipe_id: payload.id },
      });
      await Promise.all(
        existingItems.map((oldItem) => recipeItemsCrud.delete(tenantId, oldItem.id))
      );
    } else {
      savedRecipe = await recipesCrud.create(tenantId, recipeData);
    }

    const itemInputs = cleanItems.map((item) => ({
      recipe_id: savedRecipe.id,
      ingredient_product_id: item.ingredient_product_id,
      quantity_per_batch: round4(Number(item.quantity_per_batch)),
      input_unit: item.input_unit,
      unit_content:
        item.unit_content && Number(item.unit_content) > 0
          ? round3(Number(item.unit_content))
          : null,
    }));

    const savedItems = itemInputs.length
      ? await recipeItemsCrud.createMany(tenantId, itemInputs)
      : [];

    if (payload.syncProductPricing) {
      const finishedProduct = productsById.get(payload.product_id);
      const summary = calculateRecipeFinancials(
        savedRecipe,
        cleanItems,
        finishedProduct,
        productsById
      );
      const nextPrice =
        payload.targetSalePrice !== undefined && payload.targetSalePrice >= 0
          ? round2(payload.targetSalePrice)
          : finishedProduct?.price ?? 0;
      const profitPercent =
        summary.unitCost > 0
          ? round2(((nextPrice - summary.unitCost) / summary.unitCost) * 100)
          : 0;

      await productsService.update(tenantId, payload.product_id, {
        cost_price: summary.unitCost,
        price: nextPrice,
        profit_percent: profitPercent,
      });
    }

    return { recipe: savedRecipe, items: savedItems };
  },

  async deleteRecipe(tenantId: string, recipeId: string): Promise<void> {
    const items = await recipeItemsCrud.query(tenantId, {
      eq: { recipe_id: recipeId },
    });
    await Promise.all(items.map((item) => recipeItemsCrud.delete(tenantId, item.id)));
    await recipesCrud.delete(tenantId, recipeId);
  },

  /**
   * Ejecuta un lote de producción (por unidades o por tandas):
   * 1. Descuenta primero del Stock de Producción (`production_stock`).
   * 2. Si falta stock en Producción y `allowGeneralStockFallback === true`, descuenta la diferencia del Stock General (`products.stock_current`).
   * 3. Registra la orden en `production_orders` con el detalle de cuánto salió de cada stock.
   * 4. Suma unidades producidas al producto terminado en `products` (disponible para venta).
   */
  async executeProductionOrder(
    tenantId: string,
    payload: ExecuteProductionPayload
  ): Promise<ProductionOrder> {
    const {
      recipe,
      items,
      finishedProduct,
      productsById,
      productionStockByProductId,
      inputMode,
      amount,
      wasteUnits = 0,
      allowGeneralStockFallback = false,
      notes,
      userId,
    } = payload;

    const safeYield = Math.max(0.001, Number(recipe.batch_yield) || 1);
    const safeAmount = Math.max(0.001, Number(amount) || 0);
    const safeWaste = Math.max(0, Number(wasteUnits) || 0);

    let batchesCount: number;
    let unitsProduced: number;

    if (inputMode === "batches") {
      batchesCount = round4(safeAmount);
      const grossUnits = safeAmount * safeYield;
      unitsProduced = Math.max(0.001, round3(grossUnits - safeWaste));
    } else {
      unitsProduced = round3(safeAmount);
      batchesCount = round4((safeAmount + safeWaste) / safeYield);
    }

    const snapshots: ProductionIngredientSnapshot[] = [];
    let ingredientsCost = 0;

    for (const item of items) {
      const ing = productsById.get(item.ingredient_product_id);
      if (!ing) continue;

      const qtyUsedInInputUnit = round4(Number(item.quantity_per_batch) * batchesCount);
      const stockDeducted = convertInputToStockQuantity(
        qtyUsedInInputUnit,
        item.input_unit,
        ing.sale_mode,
        item.unit_content
      );
      const prodStockItem = productionStockByProductId.get(ing.id);
      const availProd = Math.max(0, Number(prodStockItem?.quantity) || 0);
      const fromProduction = round4(Math.min(availProd, stockDeducted));
      const fromGeneral = round4(Math.max(0, stockDeducted - fromProduction));

      if (fromGeneral > 0 && !allowGeneralStockFallback) {
        throw new Error(
          `Stock de producción insuficiente para "${ing.name}". Confirmá tomar la diferencia del Stock General.`
        );
      }

      const unitCost = Number(ing.cost_price) || 0;
      const lineCost = round2(stockDeducted * unitCost);
      ingredientsCost += lineCost;

      snapshots.push({
        ingredient_product_id: ing.id,
        ingredient_name: ing.name,
        input_unit: item.input_unit,
        quantity_used: qtyUsedInInputUnit,
        stock_deducted: stockDeducted,
        from_production_stock: fromProduction,
        from_general_stock: fromGeneral,
        unit_cost: unitCost,
        total_cost: lineCost,
      });
    }

    const indirectTotal = round2((Number(recipe.indirect_cost) || 0) * batchesCount);
    const totalCost = round2(ingredientsCost + indirectTotal);
    const unitCost = round2(totalCost / unitsProduced);
    const estimatedSaleTotal = round2(unitsProduced * (Number(finishedProduct.price) || 0));
    const estimatedProfit = round2(estimatedSaleTotal - totalCost);

    const order = await productionOrdersCrud.create(tenantId, {
      recipe_id: recipe.id,
      product_id: finishedProduct.id,
      product_name_snapshot: finishedProduct.name,
      input_mode: inputMode,
      batches_count: batchesCount,
      units_produced: unitsProduced,
      waste_units: safeWaste,
      total_cost: totalCost,
      unit_cost: unitCost,
      estimated_sale_total: estimatedSaleTotal,
      estimated_profit: estimatedProfit,
      status: "completed",
      ingredients_snapshot: snapshots,
      notes: notes?.trim() || null,
      created_by: userId ?? null,
    });

    const yieldUnitLabel = recipe.yield_unit === "kg" ? "kg" : recipe.yield_unit === "l" ? "L" : "u.";
    const movementNotesOut = `Consumo producción: ${finishedProduct.name} (${unitsProduced} ${yieldUnitLabel})`;
    const movementNotesIn = `Alta por producción: ${unitsProduced} ${yieldUnitLabel} (${round2(batchesCount)} tanda/s)`;

    const stockMovementInputs: CreateStockMovementInput[] = [];

    // Descontar insumos de Stock Producción y/o Stock General
    await Promise.all(
      snapshots.map(async (s) => {
        const fromProd = s.from_production_stock ?? 0;
        const fromGen = s.from_general_stock ?? 0;

        if (fromProd > 0) {
          const prodItem = productionStockByProductId.get(s.ingredient_product_id);
          if (prodItem) {
            const nextProdQty = round4(Math.max(0, (Number(prodItem.quantity) || 0) - fromProd));
            await productionStockCrud.update(tenantId, prodItem.id, { quantity: nextProdQty });
          }
          await productionStockMovementsCrud.create(tenantId, {
            product_id: s.ingredient_product_id,
            movement_type: "consume",
            quantity: fromProd,
            reference_id: order.id,
            notes: movementNotesOut,
            created_by: userId ?? null,
          });
        }

        if (fromGen > 0) {
          const ing = productsById.get(s.ingredient_product_id);
          if (ing) {
            const nextStock = round3(Math.max(0, (Number(ing.stock_current) || 0) - fromGen));
            await productsService.update(tenantId, ing.id, { stock_current: nextStock });
          }
          stockMovementInputs.push({
            product_id: s.ingredient_product_id,
            movement_type: "out",
            quantity: fromGen,
            reference_type: "production",
            reference_id: order.id,
            notes: `${movementNotesOut} (desde Stock General)`,
            created_by: userId ?? null,
          });
        }
      })
    );

    // Sumar producto terminado y actualizar su último costo unitario
    const nextFinishedStock = round3((Number(finishedProduct.stock_current) || 0) + unitsProduced);
    const nextProfitPercent =
      unitCost > 0
        ? round2((((Number(finishedProduct.price) || 0) - unitCost) / unitCost) * 100)
        : finishedProduct.profit_percent ?? 0;

    await productsService.update(tenantId, finishedProduct.id, {
      stock_current: nextFinishedStock,
      cost_price: unitCost,
      profit_percent: nextProfitPercent,
    });

    stockMovementInputs.push({
      product_id: finishedProduct.id,
      movement_type: "in",
      quantity: unitsProduced,
      reference_type: "production",
      reference_id: order.id,
      notes: movementNotesIn,
      created_by: userId ?? null,
    });

    if (stockMovementInputs.length) {
      await stockService.createMany(tenantId, stockMovementInputs);
    }

    return order;
  },

  /**
   * Anula una orden de producción completada: revierte el stock de insumos
   * (a Producción y/o General según de dónde salió) y descuenta las unidades del producto terminado.
   */
  async cancelProductionOrder(
    tenantId: string,
    order: ProductionOrder,
    productsById: Map<string, Product>,
    productionStockByProductId: Map<string, ProductionStockItem>,
    userId?: string | null
  ): Promise<ProductionOrder> {
    if (order.status === "cancelled") return order;

    const updated =
      (await productionOrdersCrud.update(tenantId, order.id, {
        status: "cancelled",
      })) ?? { ...order, status: "cancelled" as const };

    const movements: CreateStockMovementInput[] = [];

    for (const snap of order.ingredients_snapshot ?? []) {
      const hasSplit =
        snap.from_production_stock !== undefined || snap.from_general_stock !== undefined;
      const restoreProd = hasSplit ? snap.from_production_stock ?? 0 : 0;
      const restoreGen = hasSplit ? snap.from_general_stock ?? 0 : snap.stock_deducted;

      if (restoreProd > 0) {
        const prodItem = productionStockByProductId.get(snap.ingredient_product_id);
        if (prodItem) {
          const restored = round4((Number(prodItem.quantity) || 0) + restoreProd);
          await productionStockCrud.update(tenantId, prodItem.id, { quantity: restored });
        } else {
          await productionStockCrud.create(tenantId, {
            product_id: snap.ingredient_product_id,
            quantity: round4(restoreProd),
          });
        }
        await productionStockMovementsCrud.create(tenantId, {
          product_id: snap.ingredient_product_id,
          movement_type: "reversal",
          quantity: restoreProd,
          reference_id: order.id,
          notes: `Reversión por anulación de producción: ${order.product_name_snapshot}`,
          created_by: userId ?? null,
        });
      }

      if (restoreGen > 0) {
        const ing = productsById.get(snap.ingredient_product_id);
        if (ing) {
          const restored = round3((Number(ing.stock_current) || 0) + restoreGen);
          await productsService.update(tenantId, ing.id, { stock_current: restored });
        }
        movements.push({
          product_id: snap.ingredient_product_id,
          movement_type: "in",
          quantity: restoreGen,
          reference_type: "production_reversal",
          reference_id: order.id,
          notes: `Reversión por anulación de producción: ${order.product_name_snapshot}`,
          created_by: userId ?? null,
        });
      }
    }

    const finished = productsById.get(order.product_id);
    if (finished && order.units_produced > 0) {
      const reverted = round3(
        Math.max(0, (Number(finished.stock_current) || 0) - order.units_produced)
      );
      await productsService.update(tenantId, finished.id, { stock_current: reverted });
      movements.push({
        product_id: order.product_id,
        movement_type: "out",
        quantity: order.units_produced,
        reference_type: "production_reversal",
        reference_id: order.id,
        notes: `Anulación alta de producción: ${order.product_name_snapshot}`,
        created_by: userId ?? null,
      });
    }

    if (movements.length) {
      await stockService.createMany(tenantId, movements);
    }

    return updated;
  },
};
