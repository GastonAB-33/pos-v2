import type { PermissionProfile } from "@/types/permissions";

export interface TenantScopedEntity {
  id: string;
  tenant_id: string;
  created_at: string;
  updated_at: string;
}

export interface TenantRecord {
  id: string;
  legal_name: string;
  trade_name: string;
  slug?: string | null;
  cuit: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  subscription_status?: string | null;
  trial_ends_at?: string | null;
  subscription_ends_at?: string | null;
  plan_id?: string | null;
  mrr_amount?: number | null;
}

export interface UserRecord extends TenantScopedEntity {
  auth_user_id?: string | null;
  email: string | null;
  username: string | null;
  full_name: string;
  role_code: string | null;
  permission_profile_id: string;
  is_active: boolean;
}

export interface PermissionProfileRecord extends TenantScopedEntity {
  name: string;
  description: string | null;
  is_active: boolean;
  permissions: PermissionProfile;
}

export interface Product extends TenantScopedEntity {
  code: string | null;
  name: string;
  image_url?: string | null;
  brand: string | null;
  supplier: string | null;
  is_favorite: boolean;
  description: string | null;
  price: number;
  cost_price: number;
  stock_current: number;
  stock_min: number | null;
  stock_max: number | null;
  category: string;
  subcategory: string | null;
  sale_mode: "unit" | "weight";
  currency_code: string;
  price_without_vat?: number | null;
  vat_percent?: number | null;
  profit_percent?: number | null;
  is_active: boolean;
  is_published_web?: boolean;
  is_featured_web?: boolean;
}

export interface ProductBarcode extends TenantScopedEntity {
  product_id: string;
  barcode: string;
  is_primary: boolean;
}

export interface Customer extends TenantScopedEntity {
  code: string;
  full_name: string;
  document_type: "dni" | "cuit";
  document_number: string;
  fiscal_business_name?: string | null;
  fiscal_address?: string | null;
  fiscal_condition?: string | null;
  price_list_id: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  observations: string | null;
  current_balance: number;
  current_account_enabled?: boolean | null;
  current_account_limit?: number | null;
  discount_percent?: number | null;
  current_account_pricing_mode?: CurrentAccountPricingMode | null;
  current_account_surcharge_percent?: number | null;
  current_account_surcharge_amount?: number | null;
  current_account_pricing_updated_at?: string | null;
  is_active: boolean;
}

export interface Supplier extends TenantScopedEntity {
  code: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  tax_id?: string | null;
  observations: string | null;
  current_balance?: number;
  is_active: boolean;
}

export interface Employee extends TenantScopedEntity {
  code: string;
  full_name: string;
  document_type: string;
  document_number: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  position: string;
  base_salary: number;
  hourly_rate?: number | null;
  hire_date?: string | null;
  current_balance: number;
  current_account_enabled: boolean;
  current_account_limit?: number | null;
  discount_percent?: number | null;
  observations: string | null;
  is_active: boolean;
}

export type PaymentMethodType =
  | "cash"
  | "card_debit"
  | "card_credit"
  | "transfer"
  | "mercado_pago"
  | "cheque"
  | "current_account";

export interface PaymentMethod extends TenantScopedEntity {
  name: string;
  code: string;
  type: PaymentMethodType;
  is_active: boolean;
  affects_cash: boolean;
  surcharge_percent: number;
  discount_percent: number;
  notes: string | null;
}

export type BankAccountType =
  | "caja_ahorro"
  | "cuenta_corriente"
  | "billetera_virtual"
  | "otro";

export interface BankAccount extends TenantScopedEntity {
  bank_name: string;
  account_type: BankAccountType;
  holder_name: string;
  cbu: string | null;
  alias: string | null;
  currency_code: string;
  notes: string | null;
  is_active: boolean;
  is_pos_available?: boolean;
  current_balance?: number;
}

export type BankAccountMovementType = "income" | "expense";

export type BankAccountMovementOriginType =
  | "pos_sale"
  | "customer_collection"
  | "supplier_payment"
  | "service_expense"
  | "manual_income"
  | "manual_expense"
  | "account_transfer";

export interface BankAccountMovement extends TenantScopedEntity {
  bank_account_id: string;
  type: BankAccountMovementType;
  origin_type: BankAccountMovementOriginType;
  concept: string;
  amount: number;
  balance_after: number;
  reference_id?: string | null;
  voucher_number?: string | null;
  notes?: string | null;
  created_by?: string | null;
}

export interface OriginBank extends TenantScopedEntity {
  code: string;
  name: string;
  is_active: boolean;
}

export interface InstallmentPlan extends TenantScopedEntity {
  code: string;
  name: string;
  installments: number;
  interest_percent: number;
  card_brand: string | null;
  notes: string | null;
  is_active: boolean;
}

export type PriceMode = "percentage" | "fixed";

export interface PriceList extends TenantScopedEntity {
  name: string;
  code: string;
  description: string | null;
  is_active: boolean;
  price_mode: PriceMode;
  percentage_adjustment: number | null;
}

export interface PriceListItem extends TenantScopedEntity {
  price_list_id: string;
  product_id: string;
  fixed_price: number;
}

export type PromotionType = "percentage_discount" | "fixed_discount" | "combo_price";
export type PromotionScope = "product" | "cart" | "bundle";

export interface Promotion extends TenantScopedEntity {
  name: string;
  code: string;
  description: string | null;
  type: PromotionType;
  scope: PromotionScope;
  product_id: string | null;
  min_quantity: number | null;
  discount_percent: number | null;
  discount_amount: number | null;
  combo_price: number | null;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
}

export interface PromotionItem extends TenantScopedEntity {
  promotion_id: string;
  product_id: string;
  quantity: number;
}

export interface PromotionBarcode extends TenantScopedEntity {
  promotion_id: string;
  barcode: string;
  is_primary: boolean;
}

export type PurchaseStatus = "confirmed" | "cancelled" | "partial_return" | "returned" | "pending_pricing";

export interface Purchase extends TenantScopedEntity {
  supplier_id: string;
  purchase_number: string;
  document_type?: string | null;
  document_number?: string | null;
  issue_date?: string | null;
  payment_method?: string | null;
  status: PurchaseStatus;
  subtotal: number;
  vat_total?: number;
  total: number;
  returned_total?: number;
  notes: string | null;
  invoice_photo_url?: string | null;
  created_by: string | null;
  items?: PurchaseItem[];
  supplier?: Supplier | null;
}

export interface PurchaseItem extends TenantScopedEntity {
  purchase_id: string;
  product_id: string;
  product_name_snapshot: string;
  quantity: number;
  unit_cost: number;
  vat_percent?: number;
  vat_amount?: number;
  bonified_quantity?: number;
  returned_quantity?: number;
  line_total: number;
  sale_price?: number;
  product?: Product | null;
}

export type CurrentAccountMovementType = "debt" | "payment" | "adjustment";
export type CurrentAccountPricingMode =
  | "original"
  | "today_prices"
  | "surcharge_percentage"
  | "surcharge_fixed";

export interface CurrentAccountMovement extends TenantScopedEntity {
  customer_id: string;
  sale_id: string | null;
  type: CurrentAccountMovementType;
  amount: number;
  balance_after: number;
  notes: string | null;
  created_by: string | null;
  payment_type?: 'salary' | 'advance';
  advances_discount_applied?: number;
}

export type SupplierCurrentAccountMovementType = "debt" | "payment" | "adjustment";

export interface SupplierCurrentAccountMovement extends TenantScopedEntity {
  supplier_id: string;
  purchase_id: string | null;
  type: SupplierCurrentAccountMovementType;
  amount: number;
  balance_after: number;
  payment_method_code: string | null;
  payment_method_id?: string | null;
  notes: string | null;
  created_by: string | null;
  payment_type?: 'salary' | 'advance';
  advances_discount_applied?: number;
}

export type EmployeeAttendanceStatus = "present" | "late" | "absent" | "justified" | "early_leave";

export interface EmployeeAttendance extends TenantScopedEntity {
  employee_id: string;
  date: string;
  check_in: string;
  check_out: string | null;
  total_hours: number | null;
  status: EmployeeAttendanceStatus;
  notes: string | null;
  created_by: string | null;
  payment_type?: 'salary' | 'advance';
  advances_discount_applied?: number;
}

export type EmployeeCurrentAccountMovementType = "debt" | "payment" | "adjustment";
export type EmployeeCurrentAccountCategory =
  | "product_purchase"
  | "salary_deduction"
  | "advance"
  | "cash_payment"
  | "adjustment"
  | "other";

export interface EmployeeCurrentAccountMovement extends TenantScopedEntity {
  employee_id: string;
  sale_id: string | null;
  type: EmployeeCurrentAccountMovementType;
  amount: number;
  balance_after: number;
  category: EmployeeCurrentAccountCategory;
  notes: string | null;
  created_by: string | null;
}

export interface EmployeeInternalConsumptionItem {
  product_id: string | null;
  product_name: string;
  quantity: number;
  unit?: string;
  unit_price: number;
  unit_cost: number;
  line_sale_total: number;
  line_cost_total: number;
}

export interface EmployeeInternalConsumption extends TenantScopedEntity {
  employee_id: string;
  items: EmployeeInternalConsumptionItem[];
  total_sale_value: number;
  total_cost_value: number;
  notes: string | null;
  created_by: string | null;
}

export interface EmployeeSalaryPayment extends TenantScopedEntity {
  employee_id: string;
  period: string;
  gross_amount: number;
  deductions_amount: number;
  current_account_discount_applied: number;
  bonuses_amount: number;
  net_amount_paid: number;
  payment_method_code: string;
  payment_date: string;
  notes: string | null;
  created_by: string | null;
  payment_type?: 'salary' | 'advance';
  advances_discount_applied?: number;
}

export type GeneralCashMovementType = "income" | "expense";
export type GeneralCashOriginType =
  | "daily_cash_close"
  | "daily_cash_open"
  | "manual_income"
  | "manual_expense"
  | "bank_deposit"
  | "supplier_payment";

export interface GeneralCashMovement extends TenantScopedEntity {
  type: GeneralCashMovementType;
  amount: number;
  origin_type: GeneralCashOriginType;
  concept: string;
  balance_after: number;
  reference_id: string | null;
  notes: string | null;
  created_by: string | null;
  payment_type?: 'salary' | 'advance';
  advances_discount_applied?: number;
}

export type SaleStatus = "draft" | "completed" | "cancelled";

export interface Sale extends TenantScopedEntity {
  sale_number: string;
  customer_id: string | null;
  cash_session_id: string | null;
  status: SaleStatus;
  subtotal: number;
  discount_total: number;
  tax_total: number;
  total: number;
  currency_code: string;
  notes: string | null;
  current_account_id: string | null;
  arca_document_id: string | null;
  mercado_pago_preference_id: string | null;
  items?: SaleItem[];
  payments?: SalePayment[];
  customer?: Customer | null;
}

export interface SaleItem extends TenantScopedEntity {
  sale_id: string;
  product_id: string;
  product_name_snapshot: string;
  quantity: number;
  unit_price: number;
  discount_total: number;
  tax_total: number;
  line_total: number;
  metadata: Record<string, unknown> | null;
}

export interface SalePayment extends TenantScopedEntity {
  sale_id: string;
  payment_method_code: string;
  provider: "internal" | "mercado_pago" | "arca" | (string & {});
  provider_code: "internal" | "mercado_pago" | "arca" | (string & {});
  amount: number;
  currency_code: string;
  status: "pending" | "approved" | "rejected" | "cancelled" | "expired";
  provider_status: "pending" | "approved" | "rejected" | "cancelled" | "expired";
  provider_reference: string | null;
  provider_metadata: Record<string, unknown> | null;
  external_reference: string | null;
  metadata: Record<string, unknown> | null;
}

export type ReceiptPaymentMethod = PaymentMethodType;

export interface ReceiptItemSnapshot {
  name: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
}

export interface Receipt extends TenantScopedEntity {
  sale_id: string;
  sale_number: string;
  receipt_number: string;
  issued_at: string;
  customer_name: string | null;
  payment_method: ReceiptPaymentMethod;
  items: ReceiptItemSnapshot[];
  total: number;
  notes: string | null;
  created_by: string | null;
  payment_type?: 'salary' | 'advance';
  advances_discount_applied?: number;
}

export interface AuditLog {
  id: string;
  tenant_id: string;
  user_id: string | null;
  module: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  description: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export type UiDensity = "standard" | "compact";

export interface BusinessSettings {
  trade_name: string;
  legal_name: string;
  cuit: string;
  address: string;
  phone: string;
  email: string;
  logo_url: string | null;
  currency_code: string;
  timezone: string;
}

export type PosCartBehavior = "merge_same_product" | "separate_lines";

export type PosRoundingRule = "none" | "integer" | "10" | "50" | "100" | "500" | "1000";
export type PosRoundingMode = "nearest" | "up" | "down";
export type PosRoundingTarget = "cash_only" | "all_methods";

export interface PosSettings {
  default_customer_id: string | null;
  default_payment_method_id: string | null;
  auto_print_receipt: boolean;
  allow_sale_without_customer: boolean;
  allow_negative_stock: boolean;
  barcode_scan_quantity: number;
  cart_behavior: PosCartBehavior;
  rounding_enabled?: boolean;
  rounding_rule?: PosRoundingRule;
  rounding_mode?: PosRoundingMode;
  rounding_target?: PosRoundingTarget;
  employee_discount_percent?: number;
  employee_discount_excluded_categories?: string[];
}

export interface ReturnablePackageType {
  name: string;
  suggestedPrice?: number;
}

export interface StockSettings {
  use_min_max: boolean;
  alerts_active: boolean;
  global_low_stock_threshold: number;
  allow_manual_adjustments: boolean;
  allow_negative_stock: boolean;
  allow_purchases_profit_margin_adjustment?: boolean;
  purchase_double_confirmation_enabled?: boolean;
  purchase_auto_confirm_no_price_change?: boolean;
  notify_price_changes_from_catalog?: boolean;
  returnable_packages?: ReturnablePackageType[];
}

export type PriceUpdateAlertSource = "purchase" | "manual";

export interface PriceUpdateAlert extends TenantScopedEntity {
  product_id: string;
  product_name: string;
  barcode?: string | null;
  image_url?: string | null;
  previous_price: number;
  new_price: number;
  source_type: PriceUpdateAlertSource;
  purchase_id?: string | null;
  approved_by?: string | null;
  acknowledged_by?: string | null;
  acknowledged_at?: string | null;
}

export type CashReconciliationMode = "cash_only" | "full";

export interface CashSettings {
  require_open_session_for_sale: boolean;
  default_opening_amount: number;
  allow_manual_movements: boolean;
  require_notes_on_manual_movements: boolean;
  blind_cash_closing?: boolean;
  cash_reconciliation_mode?: CashReconciliationMode;
}

export interface CustomerRequiredFieldsSettings {
  document_number: boolean;
  phone: boolean;
  email: boolean;
  address: boolean;
}

export interface SupplierRequiredFieldsSettings {
  tax_id: boolean;
  phone: boolean;
  email: boolean;
  address: boolean;
}

export interface EntityRequirementsSettings {
  customer: CustomerRequiredFieldsSettings;
  supplier: SupplierRequiredFieldsSettings;
}

export interface PaymentMethodInvoiceRules {
  mandatory_methods: string[];
  disabled_methods: string[];
}

export interface FacturacionSettings {
  document_sequences: {
    A: number;
    B: number;
    C: number;
    PRESUPUESTO: number;
  };
  default_document_type: InvoiceDocumentType;
  allow_budget_without_customer: boolean;
  issuer_tax_name: string;
  issuer_cuit: string;
  issuer_address: string;
  issuer_fiscal_condition: string;
  arca: ArcaSettings;
  entity_requirements?: EntityRequirementsSettings;
  payment_method_rules?: PaymentMethodInvoiceRules;
}

export type ArcaMode = "mock" | "sandbox" | "real";
export type ArcaFiscalEnvironment = "homologacion" | "produccion";

export interface ArcaSettings {
  enabled: boolean;
  mode: ArcaMode;
  cuit_emisor: string;
  punto_venta: number;
  certificado_alias: string;
  fiscal_environment: ArcaFiscalEnvironment;
  force_unavailable: boolean;
  allow_internal_fallback: boolean;
  certificate_crt?: string | null;
  certificate_key?: string | null;
  certificate_expiration?: string | null;
  last_connection_status?: "connected" | "error" | "untested";
  last_connection_message?: string | null;
}

export type BarcodeScaleMode = "weight" | "total_price";

export interface BarcodeScaleSettings {
  scale_parser_enabled: boolean;
  scale_mode: BarcodeScaleMode;
  scale_prefix: string;
  code_length: number;
  plu_start: number;
  plu_length: number;
  weight_start: number;
  weight_length: number;
  weight_decimals: number;
  amount_start: number;
  amount_length: number;
  amount_decimals: number;
  ean13_enabled: boolean;
}

export type UiFontSize = "compact" | "normal" | "large" | "extra-large";

export type UiTheme = "light" | "midnight" | "dark";
export type SidebarTheme = "auto" | "dark" | "light";

export interface AppearanceSettings {
  default_theme: UiTheme;
  sidebar_theme?: SidebarTheme;
  accent_color: string;
  display_name: string;
  density: UiDensity;
  font_size?: UiFontSize;
}

export interface SystemSettings {
  show_dev_flags: boolean;
  data_provider: "mock" | "supabase";
  version: string;
  enable_mock_auth_bypass: boolean;
  allow_placeholder_export_import: boolean;
  mercado_pago: MercadoPagoSettings;
}

export type MercadoPagoMode = "mock" | "sandbox" | "real";

export interface MercadoPagoSettings {
  enabled: boolean;
  mode: MercadoPagoMode;
  access_token: string;
  public_key: string;
  force_unavailable: boolean;
}

export interface StoreCatalogList {
  id: string;
  name: string;
  icon?: string;
  product_ids: string[];
}

export interface StoreSettings {
  is_enabled: boolean;
  store_name: string;
  store_description: string;
  banner_url: string | null;
  logo_url: string | null;
  whatsapp_phone: string;
  social_instagram: string;
  categories_mode: "all" | "custom";
  featured_categories: string[];
  navigation_mode?: "categories" | "lists";
  custom_lists?: StoreCatalogList[];
  only_show_listed_products?: boolean;
  hide_out_of_stock: boolean;
  allow_out_of_stock_orders: boolean;
  price_list_id: string | null;
  delivery_mode: "takeaway_only" | "delivery_only" | "both";
  delivery_cost_type: "free" | "fixed" | "custom";
  delivery_cost_amount: number;
  delivery_free_threshold: number;
  delivery_min_order: number;
  delivery_zones_notes: string;
  takeaway_address: string;
  takeaway_instructions: string;
  down_payment_policy: "none" | "partial_percent" | "full_100";
  down_payment_percent: number;
  payment_instructions: string;
  bank_name: string;
  bank_alias: string;
  bank_cbu: string;
  bank_account_holder: string;
  schedule_active: boolean;
  schedule_text: string;
  allow_orders_outside_hours: boolean;
}

export interface StoreOrderItem {
  product_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
  sale_mode: "unit" | "weight";
  image_url?: string | null;
}

export interface StoreOrder extends TenantScopedEntity {
  order_number: number;
  customer_name: string;
  customer_phone: string;
  customer_address: string | null;
  delivery_mode: "takeaway" | "delivery";
  delivery_cost: number;
  subtotal: number;
  total: number;
  down_payment_required: number;
  remaining_balance: number;
  payment_status: "pending" | "partial_paid" | "paid";
  order_status: "new" | "confirmed" | "preparing" | "ready" | "delivered" | "cancelled";
  notes: string | null;
  items: StoreOrderItem[];
}

export interface TenantSettings extends TenantScopedEntity {
  negocio: BusinessSettings;
  pos: PosSettings;
  stock: StockSettings;
  caja: CashSettings;
  facturacion: FacturacionSettings;
  codigos_balanza: BarcodeScaleSettings;
  apariencia: AppearanceSettings;
  sistema: SystemSettings;
  tienda: StoreSettings;
}

export type TenantSettingsSectionKey =
  | "negocio"
  | "pos"
  | "stock"
  | "caja"
  | "facturacion"
  | "codigos_balanza"
  | "apariencia"
  | "sistema"
  | "tienda";

export interface FiscalCustomerSnapshot {
  customer_id: string | null;
  full_name: string;
  business_name: string | null;
  document_type: "dni" | "cuit" | (string & {});
  document_number: string;
  address: string | null;
  fiscal_condition: string | null;
}

export interface InvoiceItemSnapshot {
  product_id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
  tax_total: number;
  total: number;
}

export type InvoiceDocumentType = "A" | "B" | "C" | "PRESUPUESTO";
export type InvoiceStatus = "draft" | "issued" | "cancelled";
export type ArcaInvoiceStatus = "pending" | "not_sent" | "accepted" | "rejected";

export interface Invoice extends TenantScopedEntity {
  sale_id: string | null;
  customer_id: string | null;
  document_type: InvoiceDocumentType;
  document_number: string;
  issue_date: string;
  customer_snapshot: FiscalCustomerSnapshot | null;
  items_snapshot: InvoiceItemSnapshot[];
  subtotal: number;
  tax_total: number;
  total: number;
  status: InvoiceStatus;
  arca_status: ArcaInvoiceStatus;
  arca_reference: string | null;
  arca_message: string | null;
  cae?: string | null;
  cae_due_date?: string | null;
  qr_data_url?: string | null;
  notes: string | null;
}

export type CreditNoteStatus = "draft" | "issued" | "cancelled";
export type CreditNoteReason = "return" | "price_adjustment" | "cancellation" | "other";

export interface CreditNote extends TenantScopedEntity {
  invoice_id: string | null;
  sale_id: string | null;
  customer_id: string | null;
  document_number: string;
  issue_date: string;
  reason: CreditNoteReason;
  subtotal: number;
  tax_total: number;
  total: number;
  status: CreditNoteStatus;
  arca_status: ArcaInvoiceStatus;
  arca_reference: string | null;
  cae?: string | null;
  cae_due_date?: string | null;
  qr_data_url?: string | null;
  notes: string | null;
}

export type StockMovementType = "in" | "out" | "adjustment" | "sale" | "purchase";

export interface StockMovement extends TenantScopedEntity {
  product_id: string;
  movement_type: StockMovementType;
  quantity: number;
  reference_type: string;
  reference_id: string | null;
  notes: string | null;
  created_by?: string | null;
}

export type CashSessionStatus = "open" | "closed";

export interface CashSession extends TenantScopedEntity {
  branch_id: string | null;
  opened_by_user_id: string;
  closed_by_user_id: string | null;
  status: CashSessionStatus;
  opened_at: string;
  closed_at: string | null;
  opening_amount: number;
  closing_amount: number | null;
  expected_closing_amount: number | null;
  closing_difference: number | null;
  notes: string | null;
  closing_bill_counts?: Record<string, number> | null;
  closing_coins_amount?: number | null;
  opening_bill_counts?: Record<string, number> | null;
  opening_coins_amount?: number | null;
}

export type CashMovementType = "income" | "expense" | "sale_payment" | "adjustment";

export interface CashMovement extends TenantScopedEntity {
  cash_session_id: string;
  movement_type: CashMovementType;
  amount: number;
  currency_code: string;
  reference_type: string;
  reference_id: string | null;
  notes: string | null;
  created_by?: string | null;
}

export type RecipeInputUnit = "unit" | "kg" | "g" | "l" | "ml";
export type RecipeYieldUnit = "unit" | "kg" | "l";
export type ProductionInputMode = "units" | "batches";
export type ProductionOrderStatus = "completed" | "cancelled";
export type ProductionStockMovementType =
  | "transfer_in"
  | "transfer_out"
  | "consume"
  | "reversal"
  | "adjustment";

export interface Recipe extends TenantScopedEntity {
  product_id: string;
  name: string;
  batch_yield: number;
  yield_unit: RecipeYieldUnit;
  indirect_cost: number;
  notes: string | null;
  is_active: boolean;
}

export interface RecipeItem extends TenantScopedEntity {
  recipe_id: string;
  ingredient_product_id: string;
  quantity_per_batch: number;
  input_unit: RecipeInputUnit;
  unit_content?: number | null;
}

export interface ProductionStockItem extends TenantScopedEntity {
  product_id: string;
  quantity: number;
}

export interface ProductionStockMovement extends TenantScopedEntity {
  product_id: string;
  movement_type: ProductionStockMovementType;
  quantity: number;
  reference_id?: string | null;
  notes: string | null;
  created_by?: string | null;
}

export interface ProductionIngredientSnapshot {
  ingredient_product_id: string;
  ingredient_name: string;
  input_unit: RecipeInputUnit;
  quantity_used: number;
  stock_deducted: number;
  from_production_stock?: number;
  from_general_stock?: number;
  unit_cost: number;
  total_cost: number;
}

export interface ProductionOrder extends TenantScopedEntity {
  recipe_id: string;
  product_id: string;
  product_name_snapshot: string;
  input_mode: ProductionInputMode;
  batches_count: number;
  units_produced: number;
  waste_units: number;
  total_cost: number;
  unit_cost: number;
  estimated_sale_total: number;
  estimated_profit: number;
  status: ProductionOrderStatus;
  ingredients_snapshot: ProductionIngredientSnapshot[];
  notes: string | null;
  created_by?: string | null;
}

export type PurchaseOrderStatus = "pending" | "received" | "cancelled";

export interface PurchaseOrderItem {
  product_id: string;
  product_name: string;
  sale_mode: "unit" | "weight";
  ordered_quantity: number;
  estimated_unit_cost: number;
}

export interface PurchaseOrder extends TenantScopedEntity {
  supplier_id: string;
  supplier_name_snapshot: string;
  order_number: string;
  status: PurchaseOrderStatus;
  items: PurchaseOrderItem[];
  notes: string | null;
  received_purchase_id?: string | null;
  created_by?: string | null;
}
