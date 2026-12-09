import { dbTables } from "@/lib/database/tables";
import { TenantCrudService } from "@/services/base/tenant-crud.service";
import type { PriceUpdateAlert, PriceUpdateAlertSource } from "@/types/entities";

const alertsCrud = new TenantCrudService<PriceUpdateAlert>(dbTables.price_update_alerts);

export const PRICE_ALERTS_UPDATED_EVENT = "pos:price-alerts-updated";

export const emitPriceAlertsUpdated = () => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(PRICE_ALERTS_UPDATED_EVENT));
  }
};

export interface RecordPriceChangeItem {
  productId: string;
  productName: string;
  barcode?: string | null;
  imageUrl?: string | null;
  previousPrice: number;
  newPrice: number;
  isNewProduct?: boolean;
}

export const priceUpdateAlertsService = {
  async getPendingByTenant(tenantId: string): Promise<PriceUpdateAlert[]> {
    const rows = await alertsCrud.query(tenantId, {
      order: { column: "created_at", ascending: false },
      limit: 300,
    });
    return rows.filter((row) => !row.acknowledged_at);
  },

  async recordPriceChanges(
    tenantId: string,
    items: RecordPriceChangeItem[],
    options: {
      sourceType: PriceUpdateAlertSource;
      purchaseId?: string | null;
      approvedBy?: string | null;
    }
  ): Promise<void> {
    const changed = items.filter(
      (item) =>
        item.newPrice > 0 &&
        (item.isNewProduct ||
          Math.abs(Number(item.newPrice) - Number(item.previousPrice)) >= 0.01)
    );
    if (!changed.length) return;

    try {
      const existingPending = await this.getPendingByTenant(tenantId);
      const pendingByProductId = new Map(existingPending.map((a) => [a.product_id, a]));

      for (const item of changed) {
        const prevAlert = pendingByProductId.get(item.productId);
        const normalizedPrevPrice = item.isNewProduct
          ? 0
          : Number(item.previousPrice.toFixed(2));
        if (prevAlert) {
          await alertsCrud.update(tenantId, prevAlert.id, {
            product_name: item.productName,
            barcode: item.barcode ?? prevAlert.barcode ?? null,
            image_url: item.imageUrl ?? prevAlert.image_url ?? null,
            new_price: Number(item.newPrice.toFixed(2)),
            source_type: options.sourceType,
            purchase_id: options.purchaseId ?? prevAlert.purchase_id ?? null,
            approved_by: options.approvedBy ?? prevAlert.approved_by ?? null,
          });
        } else {
          await alertsCrud.create(tenantId, {
            product_id: item.productId,
            product_name: item.productName,
            barcode: item.barcode ?? null,
            image_url: item.imageUrl ?? null,
            previous_price: normalizedPrevPrice,
            new_price: Number(item.newPrice.toFixed(2)),
            source_type: options.sourceType,
            purchase_id: options.purchaseId ?? null,
            approved_by: options.approvedBy ?? null,
            acknowledged_by: null,
            acknowledged_at: null,
          });
        }
      }

      emitPriceAlertsUpdated();
    } catch (err) {
      console.warn("[priceUpdateAlertsService] No se pudieron registrar alertas de precio:", err);
    }
  },

  async acknowledgeOne(
    tenantId: string,
    alertId: string,
    userId: string | null
  ): Promise<boolean> {
    const updated = await alertsCrud.update(tenantId, alertId, {
      acknowledged_by: userId,
      acknowledged_at: new Date().toISOString(),
    });
    if (updated) {
      emitPriceAlertsUpdated();
      return true;
    }
    return false;
  },

  async acknowledgeAll(
    tenantId: string,
    alertIds: string[],
    userId: string | null
  ): Promise<boolean> {
    if (!alertIds.length) return true;
    const now = new Date().toISOString();
    for (const id of alertIds) {
      await alertsCrud.update(tenantId, id, {
        acknowledged_by: userId,
        acknowledged_at: now,
      });
    }
    emitPriceAlertsUpdated();
    return true;
  },
};
