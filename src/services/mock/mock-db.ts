import type {
  CashMovement,
  CashSession,
  CurrentAccountMovement,
  Customer,
  PaymentMethod,
  PermissionProfileRecord,
  PromotionBarcode,
  PromotionItem,
  Promotion,
  PriceList,
  PriceListItem,
  Purchase,
  PurchaseItem,
  Product,
  ProductBarcode,
  Receipt,
  Invoice,
  CreditNote,
  AuditLog,
  TenantSettings,
  Sale,
  SaleItem,
  SalePayment,
  Supplier,
  TenantRecord,
  UserRecord,
  StockMovement,
  BankAccount,
  OriginBank,
  InstallmentPlan,
  GeneralCashMovement,
  SupplierCurrentAccountMovement,
  BankAccountMovement,
  Employee,
  EmployeeAttendance,
  EmployeeCurrentAccountMovement,
  EmployeeInternalConsumption,
  EmployeeSalaryPayment,
  StoreOrder,
  Recipe,
  RecipeItem,
  ProductionOrder,
  PurchaseOrder,
  ProductionStockItem,
  ProductionStockMovement,
  PriceUpdateAlert,
} from "@/types/entities";
import type { DbTableName } from "@/lib/database/tables";

const MOCK_DB_STORAGE_KEY = "pos-v2-mock-db";

export interface MockDatabase {
  tenants: TenantRecord[];
  permission_profiles: PermissionProfileRecord[];
  users: UserRecord[];
  products: Product[];
  product_barcodes: ProductBarcode[];
  customers: Customer[];
  suppliers: Supplier[];
  payment_methods: PaymentMethod[];
  bank_accounts: BankAccount[];
  origin_banks: OriginBank[];
  installment_plans: InstallmentPlan[];
  promotions: Promotion[];
  promotion_items: PromotionItem[];
  promotion_barcodes: PromotionBarcode[];
  price_lists: PriceList[];
  price_list_items: PriceListItem[];
  purchases: Purchase[];
  purchase_items: PurchaseItem[];
  current_account_movements: CurrentAccountMovement[];
  sales: Sale[];
  sale_items: SaleItem[];
  receipts: Receipt[];
  invoices: Invoice[];
  credit_notes: CreditNote[];
  audit_logs: AuditLog[];
  tenant_settings: TenantSettings[];
  stock_movements: StockMovement[];
  cash_sessions: CashSession[];
  cash_movements: CashMovement[];
  general_cash_movements: GeneralCashMovement[];
  supplier_current_account_movements: SupplierCurrentAccountMovement[];
  bank_account_movements: BankAccountMovement[];
  employees: Employee[];
  employee_attendance: EmployeeAttendance[];
  employee_current_account_movements: EmployeeCurrentAccountMovement[];
  employee_internal_consumptions: EmployeeInternalConsumption[];
  employee_salary_payments: EmployeeSalaryPayment[];
  sale_payments: SalePayment[];
  store_orders: StoreOrder[];
  recipes: Recipe[];
  recipe_items: RecipeItem[];
  production_orders: ProductionOrder[];
  purchase_orders: PurchaseOrder[];
  production_stock: ProductionStockItem[];
  production_stock_movements: ProductionStockMovement[];
  price_update_alerts: PriceUpdateAlert[];
}

const createEmptyMockDatabase = (): MockDatabase => ({
  tenants: [],
  permission_profiles: [],
  users: [],
  products: [],
  product_barcodes: [],
  customers: [],
  suppliers: [],
  payment_methods: [],
  bank_accounts: [],
  origin_banks: [],
  installment_plans: [],
  promotions: [],
  promotion_items: [],
  promotion_barcodes: [],
  price_lists: [],
  price_list_items: [],
  purchases: [],
  purchase_items: [],
  current_account_movements: [],
  sales: [],
  sale_items: [],
  receipts: [],
  invoices: [],
  credit_notes: [],
  audit_logs: [],
  tenant_settings: [],
  stock_movements: [],
  cash_sessions: [],
  cash_movements: [],
  general_cash_movements: [],
  supplier_current_account_movements: [],
  bank_account_movements: [],
  employees: [],
  employee_attendance: [],
  employee_current_account_movements: [],
  employee_internal_consumptions: [],
  employee_salary_payments: [],
  sale_payments: [],
  store_orders: [],
  recipes: [],
  recipe_items: [],
  production_orders: [],
  purchase_orders: [],
  production_stock: [],
  production_stock_movements: [],
  price_update_alerts: [],
});

const getSafeStorage = (): Storage | null => {
  if (typeof window === "undefined") return null;

  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

const normalizeProducts = (rows: unknown[]): Product[] =>
  rows.map((row) => {
    const product = row as Product &
      Partial<Record<"supplier" | "is_favorite" | "is_active", unknown>>;
    return {
      ...product,
      supplier: typeof product.supplier === "string" ? product.supplier : null,
      is_favorite: Boolean(product.is_favorite),
      is_active: product.is_active !== false,
    };
  });

const normalizeProductBarcodes = (rows: unknown[]): ProductBarcode[] => {
  const barcodes = rows as ProductBarcode[];
  const byProduct: Record<string, ProductBarcode[]> = {};

  for (const row of barcodes) {
    if (!row || !row.product_id || !row.barcode) continue;
    if (!byProduct[row.product_id]) {
      byProduct[row.product_id] = [];
    }
    byProduct[row.product_id].push(row);
  }

  const activeRows: ProductBarcode[] = [];

  for (const items of Object.values(byProduct)) {
    if (items.length > 1) {
      items.sort((a, b) => {
        const timeA = new Date(a.updated_at || a.created_at || 0).getTime();
        const timeB = new Date(b.updated_at || b.created_at || 0).getTime();
        if (timeA !== timeB) return timeB - timeA;
        if (a.is_primary && !b.is_primary) return -1;
        if (!a.is_primary && b.is_primary) return 1;
        return 0;
      });
    }

    const chosen = items[0];
    const cleanBarcode = chosen.barcode.trim();
    if (cleanBarcode) {
      activeRows.push({
        ...chosen,
        barcode: cleanBarcode,
        is_primary: true,
      });
    }
  }

  return activeRows;
};

const normalizeDatabase = (candidate: Partial<MockDatabase>): MockDatabase => {
  const empty = createEmptyMockDatabase();
  const tableNames = Object.keys(empty) as DbTableName[];

  for (const table of tableNames) {
    const rawRows = candidate[table];
    const rows = Array.isArray(rawRows) ? rawRows : [];

    if (table === "products") {
      (empty[table] as Product[]) = normalizeProducts(rows);
      continue;
    }

    if (table === "product_barcodes") {
      (empty[table] as ProductBarcode[]) = normalizeProductBarcodes(rows);
      continue;
    }

    (empty[table] as unknown[]) = [...rows];
  }

  return empty;
};

const loadPersistedMockDatabase = (): MockDatabase | null => {
  const storage = getSafeStorage();
  if (!storage) return null;

  try {
    const raw = storage.getItem(MOCK_DB_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MockDatabase>;
    return normalizeDatabase(parsed);
  } catch {
    return null;
  }
};

const persisted = loadPersistedMockDatabase();

export const mockDb: MockDatabase = persisted ?? createEmptyMockDatabase();
let storageInitialized = Boolean(persisted);

const replaceMockDatabase = (next: MockDatabase): void => {
  const tables = Object.keys(next) as DbTableName[];
  for (const table of tables) {
    const nextRows = next[table] as unknown[];
    // Si la tabla entrante está vacía pero en memoria ya teníamos registros de empleados/asistencia/sueldos,
    // preservamos los datos en lugar de vaciarlos.
    if (
      (table === "employees" ||
        table === "employee_attendance" ||
        table === "employee_current_account_movements" ||
        table === "employee_salary_payments") &&
      nextRows.length === 0 &&
      (mockDb[table] as unknown[]).length > 0
    ) {
      continue;
    }

    (mockDb[table] as unknown[]).length = 0;
    (mockDb[table] as unknown[]).push(...nextRows);
  }
};

const syncMockDatabaseFromStorage = (): void => {
  const latest = loadPersistedMockDatabase();
  if (!latest) {
    if (!storageInitialized) {
      persistMockDatabase();
      storageInitialized = true;
    }
    return;
  }
  replaceMockDatabase(latest);
  storageInitialized = true;
};

export const persistMockDatabase = (): void => {
  const storage = getSafeStorage();
  if (!storage) return;

  try {
    storage.setItem(MOCK_DB_STORAGE_KEY, JSON.stringify(mockDb));
  } catch (err) {
    console.warn("[mockDb] Fallo al persistir mock database en localStorage:", err);
  }
};

export const getMockTable = <TTable extends DbTableName>(table: TTable): MockDatabase[TTable] => {
  syncMockDatabaseFromStorage();
  return mockDb[table];
};

export const resetMockDatabase = (): void => {
  const tables = Object.keys(mockDb) as DbTableName[];

  for (const table of tables) {
    mockDb[table].length = 0;
  }

  persistMockDatabase();
};

export const seedMockDatabase = (seed: Partial<MockDatabase>): void => {
  const tables = Object.keys(seed) as DbTableName[];

  for (const table of tables) {
    const rows = seed[table];
    if (!rows) continue;
    (mockDb[table] as unknown[]).push(...(rows as unknown[]));
  }

  const normalized = normalizeDatabase(mockDb);
  replaceMockDatabase(normalized);

  persistMockDatabase();
};
