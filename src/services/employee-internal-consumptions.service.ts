import { dbTables } from "@/lib/database/tables";
import {
  TenantCrudService,
  type CreateEntityInput,
} from "@/services/base/tenant-crud.service";
import { productsService } from "@/services/products.service";
import { stockService } from "@/services/stock.service";
import type {
  EmployeeInternalConsumption,
  EmployeeInternalConsumptionItem,
} from "@/types/entities";

const crud = new TenantCrudService<EmployeeInternalConsumption>(
  dbTables.employee_internal_consumptions
);

export type CreateEmployeeInternalConsumptionInput = {
  employee_id: string;
  employee_name?: string;
  items: EmployeeInternalConsumptionItem[];
  total_sale_value: number;
  total_cost_value: number;
  notes: string | null;
  created_by: string | null;
};

export const employeeInternalConsumptionsService = {
  getByTenant: async (tenantId: string): Promise<EmployeeInternalConsumption[]> => {
    const rows = await crud.getAllByTenant(tenantId);
    return rows.map((row) => ({
      ...row,
      items: Array.isArray(row.items) ? row.items : [],
    }));
  },

  getByEmployee: async (
    tenantId: string,
    employeeId: string
  ): Promise<EmployeeInternalConsumption[]> => {
    const rows = await crud.query(tenantId, {
      eq: { employee_id: employeeId },
      order: { column: "created_at", ascending: false },
    });
    return rows.map((row) => ({
      ...row,
      items: Array.isArray(row.items) ? row.items : [],
    }));
  },

  create: async (
    tenantId: string,
    payload: CreateEmployeeInternalConsumptionInput
  ): Promise<EmployeeInternalConsumption> => {
    const createPayload: CreateEntityInput<EmployeeInternalConsumption> = {
      employee_id: payload.employee_id,
      items: payload.items,
      total_sale_value: Number(payload.total_sale_value.toFixed(2)),
      total_cost_value: Number(payload.total_cost_value.toFixed(2)),
      notes: payload.notes,
      created_by: payload.created_by,
    };

    const created = await crud.create(tenantId, createPayload);

    // Descontar stock en inventario y registrar movimiento de stock (no toca saldo de cuenta corriente)
    for (const item of payload.items) {
      if (
        item.product_id &&
        !item.product_id.startsWith("manual-") &&
        !item.product_id.startsWith("temp-")
      ) {
        try {
          const currentProduct = await productsService.getById(tenantId, item.product_id);
          if (currentProduct) {
            const nextStock = Math.max(
              0,
              Number(((currentProduct.stock_current ?? 0) - item.quantity).toFixed(3))
            );
            await productsService.updateStock(tenantId, item.product_id, nextStock);
            await stockService.create(tenantId, {
              product_id: item.product_id,
              movement_type: "out",
              quantity: -Math.abs(item.quantity),
              reference_type: "employee_internal_consumption",
              reference_id: created.id,
              notes: `Consumo propio en local${payload.employee_name ? ` - ${payload.employee_name}` : ""}`,
              created_by: payload.created_by,
            });
          }
        } catch (err) {
          console.warn("[employeeInternalConsumptionsService] No se pudo ajustar stock:", err);
        }
      }
    }

    return created;
  },

  delete: async (
    tenantId: string,
    consumption: EmployeeInternalConsumption,
    restoreStock = true
  ): Promise<void> => {
    await crud.delete(tenantId, consumption.id);

    if (restoreStock && Array.isArray(consumption.items)) {
      for (const item of consumption.items) {
        if (
          item.product_id &&
          !item.product_id.startsWith("manual-") &&
          !item.product_id.startsWith("temp-")
        ) {
          try {
            const currentProduct = await productsService.getById(tenantId, item.product_id);
            if (currentProduct) {
              const nextStock = Number(
                ((currentProduct.stock_current ?? 0) + item.quantity).toFixed(3)
              );
              await productsService.updateStock(tenantId, item.product_id, nextStock);
              await stockService.create(tenantId, {
                product_id: item.product_id,
                movement_type: "in",
                quantity: Math.abs(item.quantity),
                reference_type: "employee_internal_consumption_reversal",
                reference_id: consumption.id,
                notes: "Reversión por eliminación de consumo propio en local",
                created_by: consumption.created_by,
              });
            }
          } catch (err) {
            console.warn("[employeeInternalConsumptionsService] Error restaurando stock:", err);
          }
        }
      }
    }
  },
};
