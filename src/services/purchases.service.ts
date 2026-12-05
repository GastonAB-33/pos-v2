import { dbTables } from "@/lib/database/tables";
import { supabase } from "@/lib/supabase/client";
import { dataProvider } from "@/services/config/data-provider";
import {
  TenantCrudService,
  type CreateEntityInput,
  type UpdateEntityInput,
} from "@/services/base/tenant-crud.service";
import type { Purchase, PurchaseItem, PurchaseOrder } from "@/types/entities";

export interface SupplierReorderHistoryItem {
  product_id: string;
  last_qty: number;
  last_cost: number;
  last_date: string;
}

const purchasesCrud = new TenantCrudService<Purchase>(dbTables.purchases);
const purchaseItemsCrud = new TenantCrudService<PurchaseItem>(dbTables.purchase_items);
const purchaseOrdersCrud = new TenantCrudService<PurchaseOrder>(dbTables.purchase_orders);

export type CreatePurchaseInput = CreateEntityInput<Purchase>;
export type UpdatePurchaseInput = UpdateEntityInput<Purchase>;
export type CreatePurchaseItemInput = CreateEntityInput<PurchaseItem>;
export type UpdatePurchaseItemInput = UpdateEntityInput<PurchaseItem>;

export const purchasesService = {
  getAllByTenant: (tenantId: string) => purchasesCrud.getAllByTenant(tenantId),
  getById: (tenantId: string, id: string) => purchasesCrud.getById(tenantId, id),
  getByIds: async (tenantId: string, purchaseIds: string[]): Promise<Purchase[]> => {
    if (purchaseIds.length === 0) return [];
    return purchasesCrud.query(tenantId, { in: { id: purchaseIds } });
  },
  create: (tenantId: string, input: CreatePurchaseInput) => purchasesCrud.create(tenantId, input),
  update: (tenantId: string, id: string, input: UpdatePurchaseInput) =>
    purchasesCrud.update(tenantId, id, input),
  delete: (tenantId: string, id: string) => purchasesCrud.delete(tenantId, id),

  createItem: (tenantId: string, input: CreatePurchaseItemInput) =>
    purchaseItemsCrud.create(tenantId, input),
  updateItem: (tenantId: string, id: string, input: UpdatePurchaseItemInput) =>
    purchaseItemsCrud.update(tenantId, id, input),

  getAllItemsByTenant: (tenantId: string) => purchaseItemsCrud.getAllByTenant(tenantId),

  getRecentByTenant: (tenantId: string, limit = 100) =>
    purchasesCrud.query(tenantId, { order: { column: "created_at", ascending: false }, limit }),
  getBySupplierId: (tenantId: string, supplierId: string, limit = 200) =>
    purchasesCrud.query(tenantId, {
      eq: { supplier_id: supplierId },
      order: { column: "created_at", ascending: false },
      limit,
    }),

  getPurchasesSince: (tenantId: string, sinceIso: string) =>
    purchasesCrud.query(tenantId, {
      gte: { created_at: sinceIso },
      order: { column: "created_at", ascending: false },
    }),

  getItemsByPurchaseIds: async (tenantId: string, purchaseIds: string[]): Promise<PurchaseItem[]> => {
    if (purchaseIds.length === 0) return [];
    return purchaseItemsCrud.query(tenantId, { in: { purchase_id: purchaseIds } });
  },

  getItemsByPurchaseId: (tenantId: string, purchaseId: string) =>
    purchaseItemsCrud.query(tenantId, { eq: { purchase_id: purchaseId } }),
  getReorderProductsBySupplier: async (
    tenantId: string,
    supplierId: string
  ): Promise<SupplierReorderHistoryItem[]> => {
    if (dataProvider === "supabase") {
      const { data, error } = await supabase.rpc("get_supplier_reorder_products", {
        p_tenant_id: tenantId,
        p_supplier_id: supplierId,
      });

      if (!error && Array.isArray(data)) {
        return data
          .filter((row): row is { product_id: string; last_qty: number; last_cost: number; last_date: string } =>
            Boolean(row && row.product_id)
          )
          .map((row) => ({
            product_id: row.product_id,
            last_qty: Number(row.last_qty) || 0,
            last_cost: Number(row.last_cost) || 0,
            last_date: String(row.last_date || ""),
          }));
      }
    }

    // Fallback liviano (últimas 50 compras del proveedor) si la RPC aún no se ejecutó o en modo mock
    const supplierPurchases = await purchasesCrud.query(tenantId, {
      eq: { supplier_id: supplierId },
      order: { column: "created_at", ascending: false },
      limit: 50,
    });
    const validPurchases = supplierPurchases.filter((p) => p.status !== "cancelled");
    if (validPurchases.length === 0) return [];

    const purchaseDateById = new Map(
      validPurchases.map((p) => [p.id, p.issue_date || p.created_at])
    );
    const items = await purchasesService.getItemsByPurchaseIds(
      tenantId,
      validPurchases.map((p) => p.id)
    );

    const latestByProduct = new Map<string, SupplierReorderHistoryItem>();
    const sorted = [...items].sort((a, b) => {
      const da = purchaseDateById.get(a.purchase_id) ?? a.created_at;
      const db = purchaseDateById.get(b.purchase_id) ?? b.created_at;
      return db.localeCompare(da);
    });

    for (const item of sorted) {
      if (!item.product_id || latestByProduct.has(item.product_id)) continue;
      latestByProduct.set(item.product_id, {
        product_id: item.product_id,
        last_qty: Number(item.quantity) || 0,
        last_cost: Number(item.unit_cost) || 0,
        last_date: purchaseDateById.get(item.purchase_id) ?? item.created_at,
      });
    }

    return Array.from(latestByProduct.values());
  },
};

export const purchaseOrdersService = {
  getByTenant: (tenantId: string, limit = 100) =>
    purchaseOrdersCrud.query(tenantId, {
      order: { column: "created_at", ascending: false },
      limit,
    }),
  getPendingByTenant: (tenantId: string) =>
    purchaseOrdersCrud.query(tenantId, {
      eq: { status: "pending" },
      order: { column: "created_at", ascending: false },
      limit: 100,
    }),
  create: (tenantId: string, input: CreateEntityInput<PurchaseOrder>) =>
    purchaseOrdersCrud.create(tenantId, input),
  update: (tenantId: string, id: string, input: UpdateEntityInput<PurchaseOrder>) =>
    purchaseOrdersCrud.update(tenantId, id, input),
  delete: (tenantId: string, id: string) =>
    purchaseOrdersCrud.delete(tenantId, id),
};

