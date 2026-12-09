import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { auditService } from "@/services/audit.service";
import { cashService } from "@/services/cash.service";
import { productsService } from "@/services/products.service";
import { priceUpdateAlertsService, type RecordPriceChangeItem } from "@/services/price-update-alerts.service";
import { useProductsStore } from "@/features/products/store/products.store";
import { useAuthStore } from "@/features/auth/store/auth.store";
import { usePurchasesStore } from "@/modules/compras/store/purchases.store";
import { bankAccountMovementsService } from "@/services/bank-account-movements.service";
import { generalCashService } from "@/services/general-cash.service";
import { purchasesService } from "@/services/purchases.service";
import { settingsService } from "@/services/settings.service";
import { stockService } from "@/services/stock.service";
import { suppliersService } from "@/services/suppliers.service";
import { supplierCurrentAccountsService } from "@/services/supplier-current-accounts.service";
import { dataProvider } from "@/services/config/data-provider";
import type {
  Product,
  Purchase,
  Supplier,
} from "@/types/entities";
import type { ProductFormModalValues } from "@/modules/productos/types/product.types";
import type {
  PurchaseCheckoutValues,
  PurchaseHeaderValues,
  PurchasePaymentValues,
} from "@/modules/compras/schemas/purchase-checkout.schema";
import type { SupplierFormValues } from "@/modules/proveedores/schemas/supplier-form.schema";
import type { PurchaseReturnPayload } from "@/modules/compras/components/PurchaseReturnModal";
import type { PurchaseCartItemView, PurchaseSummary } from "@/modules/compras/components/PurchaseCart";
import { toSupplierServiceInput } from "@/modules/proveedores/utils/supplier-input";
import { computePricingForward, computePricingBackward } from "@/modules/productos/utils/product-pricing";
import { searchAndRankProducts } from "@/utils/search";

type FeedbackType = "success" | "error";

interface PurchaseFeedback {
  type: FeedbackType;
  message: string;
}

const roundAmount = (value: number): number => Number(value.toFixed(2));
const roundQty = (value: number): number => Number(value.toFixed(3));
const currency = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  maximumFractionDigits: 2,
});
const normalizeText = (value: string): string =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const normalizeBarcode = (value: string | null | undefined): string =>
  (value ?? "").replace(/\s+/g, "").trim();

const similarityScore = (left: string, right: string): number => {
  const leftTokens = new Set(normalizeText(left).split(" ").filter(Boolean));
  const rightTokens = new Set(normalizeText(right).split(" ").filter(Boolean));
  if (!leftTokens.size || !rightTokens.size) return 0;

  const intersection = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  const union = new Set([...leftTokens, ...rightTokens]).size;
  return union > 0 ? intersection / union : 0;
};

export const computeRealCost = (unitCost: number, discountPercent: number): number => {
  const discount = Math.max(0, Math.min(100, discountPercent || 0));
  if (discount <= 0) return roundAmount(unitCost);
  return roundAmount(unitCost * (1 - discount / 100));
};

const toProductCreateInput = (values: ProductFormModalValues) => ({
  code: values.codigoProducto?.trim() || null,
  name: values.nombre,
  image_url: values.imagenUrl?.trim() || null,
  brand: null,
  supplier: null,
  is_favorite: values.favorito ?? false,
  description: null,
  price: roundAmount(values.precioFinal),
  cost_price: roundAmount(values.precioCosto),
  stock_current: roundQty(values.stock),
  stock_min: null,
  stock_max: null,
  category: values.categoria || "General",
  subcategory: values.subcategoria?.trim() || null,
  sale_mode: values.saleMode,
  currency_code: "ARS",
  price_without_vat: roundAmount(values.precioSinIva),
  vat_percent: roundAmount(values.porcentajeIva),
  profit_percent: roundAmount(values.porcentajeGanancia),
  is_active: values.estadoActivo,
});

const toOptimisticProduct = (tenantId: string, tempId: string, values: ProductFormModalValues): Product => ({
  id: tempId,
  tenant_id: tenantId,
  code: values.codigoProducto?.trim() || null,
  name: values.nombre.trim(),
  image_url: values.imagenUrl?.trim() || null,
  brand: null,
  supplier: null,
  is_favorite: values.favorito ?? false,
  description: null,
  price: roundAmount(values.precioFinal),
  cost_price: roundAmount(values.precioCosto),
  stock_current: roundQty(values.stock),
  stock_min: null,
  stock_max: null,
  category: values.categoria || "General",
  subcategory: values.subcategoria?.trim() || null,
  sale_mode: values.saleMode,
  currency_code: "ARS",
  price_without_vat: roundAmount(values.precioSinIva),
  vat_percent: roundAmount(values.porcentajeIva),
  profit_percent: roundAmount(values.porcentajeGanancia),
  is_active: values.estadoActivo,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
});

export interface PurchaseReviewItemPayload {
  purchaseItemId: string;
  productId: string;
  quantity: number;
  bonifiedQuantity: number;
  unitCost: number;
  discountPercent: number;
  lineTotal: number;
  vatPercent: number;
  profitPercent: number;
  newSalePrice: number;
  priceWithoutVat: number;
}

export interface PurchaseReviewConfirmationPayload {
  purchaseId: string;
  items: PurchaseReviewItemPayload[];
  subtotal: number;
  vatTotal: number;
  total: number;
  finalize?: boolean;
}

export interface PurchasePricingItemUpdate {
  purchaseItemId: string;
  productId: string;
  vatPercent: number;
  profitPercent: number;
  newSalePrice: number;
  priceWithoutVat?: number;
}

export const usePurchasesModule = (tenantId: string | null, userId: string | null) => {
  const {
    products,
    productBarcodes,
    suppliers,
    purchases,
    bankAccounts,
    openCashSession,
    usersById,
    isLoading,
    isBackgroundRefreshing,
    setSuppliers,
    setProducts,
    setProductBarcodes,
    setPurchases,
  } = usePurchasesStore();

  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<PurchaseCartItemView[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<PurchaseFeedback | null>(null);
  const [purchaseVatPercent, setPurchaseVatPercent] = useState<number>(0);
  const [purchaseIibbPercent, setPurchaseIibbPercent] = useState<number>(0);
  const [purchaseIibbAmount, setPurchaseIibbAmount] = useState<number>(0);
  const [purchaseExtraTaxAmount, setPurchaseExtraTaxAmount] = useState<number>(0);
  const pendingProductCreations = useRef<Map<string, Promise<Product | null>>>(new Map());
  const tempIdToRealIdMap = useRef<Map<string, string>>(new Map());

  const clearFeedback = () => setFeedback(null);

  const loadData = useCallback(
    async (force = false) => {
      if (!tenantId) {
        usePurchasesStore.getState().clearCache();
        setCart([]);
        return;
      }

      try {
        await usePurchasesStore.getState().loadPurchasesData(tenantId, userId, force);
      } catch {
        setFeedback({ type: "error", message: "No se pudieron cargar datos de compras" });
      }
    },
    [tenantId, userId]
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const barcodesByProductId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const b of productBarcodes) {
      const list = map.get(b.product_id) ?? [];
      list.push(b.barcode);
      map.set(b.product_id, list);
    }
    return map;
  }, [productBarcodes]);

  const filteredProducts = useMemo(() => {
    const rawSearch = search.trim();
    const activeProducts = products.filter((product) => product.is_active);
    if (!rawSearch) return activeProducts;

    return searchAndRankProducts(
      activeProducts,
      rawSearch,
      "all",
      barcodesByProductId,
      activeProducts.length
    );
  }, [barcodesByProductId, products, search]);

  const addProductToCart = (
    product: Product,
    initialQuantity?: number,
    customUnitCost?: number,
    customVatPercent?: number,
    customBonifiedQuantity?: number,
    customDiscountPercent?: number
  ) => {
    const qtyToAdd = initialQuantity && initialQuantity > 0 ? initialQuantity : 1;
    const discountPct =
      customDiscountPercent != null && customDiscountPercent >= 0
        ? Math.max(0, Math.min(100, roundAmount(customDiscountPercent)))
        : 0;

    setCart((prev) => {
      const existing = prev.find((item) => item.product_id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.product_id === product.id
            ? {
                ...item,
                quantity: roundQty(item.quantity + qtyToAdd),
                unit_cost:
                  customUnitCost != null && customUnitCost >= 0
                    ? roundAmount(customUnitCost)
                    : item.unit_cost,
                vat_percent:
                  customVatPercent != null && customVatPercent >= 0
                    ? customVatPercent
                    : item.vat_percent,
                bonified_quantity:
                  customBonifiedQuantity != null && customBonifiedQuantity >= 0
                    ? roundQty(item.bonified_quantity + customBonifiedQuantity)
                    : item.bonified_quantity,
                discount_percent:
                  customDiscountPercent != null && customDiscountPercent >= 0
                    ? discountPct
                    : (item.discount_percent ?? 0),
                sale_mode: product.sale_mode,
                stock_current: product.stock_current,
              }
            : item
        );
      }

      const costPrice =
        customUnitCost != null && customUnitCost >= 0
          ? roundAmount(customUnitCost)
          : (product.cost_price ?? 0);
      const salePrice = product.price ?? 0;
      const vatPercent =
        customVatPercent != null && customVatPercent >= 0
          ? customVatPercent
          : (product.vat_percent ?? 21);
      const bonifiedQty =
        customBonifiedQuantity != null && customBonifiedQuantity >= 0
          ? roundQty(customBonifiedQuantity)
          : 0;

      // Determinar % de ganancia configurado o calcularlo hacia atrás
      const effectiveProfit = (() => {
        if (typeof product.profit_percent === "number" && product.profit_percent >= 0) {
          return product.profit_percent;
        }
        if (costPrice > 0 && salePrice > 0) {
          return computePricingBackward({
            precioCosto: costPrice,
            precioFinal: salePrice,
            porcentajeIva: vatPercent,
          }).porcentajeGanancia;
        }
        return 0;
      })();

      // Precio de venta calculado con % de ganancia e IVA aplicado sobre el costo unitario base
      const calculatedNewSale = computePricingForward({
        precioCosto: costPrice,
        porcentajeGanancia: effectiveProfit,
        porcentajeIva: vatPercent,
      }).precioFinal;

      return [
        ...prev,
        {
          product_id: product.id,
          name: product.name,
          sale_mode: product.sale_mode,
          quantity: qtyToAdd,
          unit_cost: costPrice,
          vat_percent: vatPercent,
          bonified_quantity: bonifiedQty,
          discount_percent: discountPct,
          stock_current: product.stock_current ?? 0,
          previous_cost: costPrice,
          current_sale_price: salePrice,
          profit_percent: effectiveProfit,
          update_sale_price: false,
          new_sale_price: calculatedNewSale || salePrice,
        },
      ];
    });
  };

  const setItemDiscountPercent = (productId: string, discountPercent: number) => {
    const normalized = Math.max(0, Math.min(100, roundAmount(discountPercent)));
    if (!Number.isFinite(normalized)) return;

    setCart((prev) =>
      prev.map((item) => {
        if (item.product_id !== productId) return item;
        // El descuento de proveedor se aplica directamente sobre el total a pagar del producto, no sobre el precio de venta al público
        return {
          ...item,
          discount_percent: normalized,
        };
      })
    );
  };

  const setItemQuantity = (productId: string, quantity: number) => {
    const normalized = roundQty(quantity);
    if (!Number.isFinite(normalized) || normalized < 0) return;

    setCart((prev) =>
      prev.map((item) => (item.product_id === productId ? { ...item, quantity: normalized } : item))
    );
  };

  const setItemUnitCost = (productId: string, unitCost: number) => {
    const normalized = roundAmount(unitCost);
    if (!Number.isFinite(normalized) || normalized < 0) return;

    setCart((prev) =>
      prev.map((item) => {
        if (item.product_id !== productId) return item;
        const forward = computePricingForward({
          precioCosto: normalized,
          porcentajeGanancia: item.profit_percent,
          porcentajeIva: item.vat_percent || 0,
        });
        return {
          ...item,
          unit_cost: normalized,
          new_sale_price: forward.precioFinal,
        };
      })
    );
  };

  const setItemProfitPercent = (productId: string, profitPercent: number) => {
    const normalized = Math.max(0, roundAmount(profitPercent));
    if (!Number.isFinite(normalized)) return;

    setCart((prev) =>
      prev.map((item) => {
        if (item.product_id !== productId) return item;
        const forward = computePricingForward({
          precioCosto: item.unit_cost,
          porcentajeGanancia: normalized,
          porcentajeIva: item.vat_percent || 0,
        });
        return {
          ...item,
          profit_percent: normalized,
          new_sale_price: forward.precioFinal,
          update_sale_price: true,
        };
      })
    );
  };

  const setItemSalePrice = (productId: string, salePrice: number) => {
    const normalized = roundAmount(salePrice);
    if (!Number.isFinite(normalized) || normalized < 0) return;

    setCart((prev) =>
      prev.map((item) => {
        if (item.product_id !== productId) return item;
        const backward = computePricingBackward({
          precioCosto: item.unit_cost,
          precioFinal: normalized,
          porcentajeIva: item.vat_percent || 0,
        });
        return {
          ...item,
          profit_percent: backward.porcentajeGanancia,
          new_sale_price: normalized,
          update_sale_price: true,
        };
      })
    );
  };

  const setItemVatPercent = (productId: string, vatPercent: number) => {
    const normalized = Number(vatPercent);
    if (!Number.isFinite(normalized) || normalized < 0) return;

    setCart((prev) =>
      prev.map((item) => {
        if (item.product_id !== productId) return item;
        const forward = computePricingForward({
          precioCosto: item.unit_cost,
          porcentajeGanancia: item.profit_percent,
          porcentajeIva: normalized || 0,
        });
        return {
          ...item,
          vat_percent: normalized,
          new_sale_price: forward.precioFinal,
        };
      })
    );
  };

  const setItemBonifiedQuantity = (productId: string, bonifiedQty: number) => {
    const normalized = roundQty(bonifiedQty);
    if (!Number.isFinite(normalized) || normalized < 0) return;

    setCart((prev) =>
      prev.map((item) =>
        item.product_id === productId ? { ...item, bonified_quantity: normalized } : item
      )
    );
  };

  const setItemUpdateSalePrice = (productId: string, updateSalePrice: boolean) => {
    setCart((prev) =>
      prev.map((item) =>
        item.product_id === productId
          ? {
              ...item,
              update_sale_price: updateSalePrice,
            }
          : item
      )
    );
  };

  const removeItem = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.product_id !== productId));
  };

  const clearCart = () => {
    setCart([]);
    setPurchaseVatPercent(0);
    setPurchaseIibbPercent(0);
    setPurchaseIibbAmount(0);
    setPurchaseExtraTaxAmount(0);
  };

  const summary: PurchaseSummary = useMemo(() => {
    let subtotal = 0;
    let totalUnits = 0;
    let totalDiscountAmount = 0;

    for (const item of cart) {
      const grossLineTotal = roundAmount(item.quantity * item.unit_cost);
      const discountPct = Math.max(0, Math.min(100, item.discount_percent || 0));
      const lineSavings = roundAmount(grossLineTotal * (discountPct / 100));
      const netLineTotal = roundAmount(grossLineTotal - lineSavings);

      subtotal += netLineTotal;
      totalDiscountAmount += lineSavings;
      totalUnits += item.quantity + (item.bonified_quantity || 0);
    }

    subtotal = roundAmount(subtotal);
    const vatTotal = roundAmount(subtotal * ((purchaseVatPercent || 0) / 100));
    const calculatedIibb =
      purchaseIibbAmount > 0
        ? purchaseIibbAmount
        : roundAmount(subtotal * ((purchaseIibbPercent || 0) / 100));
    const iibbTotal = roundAmount(calculatedIibb);
    const extraTaxTotal = roundAmount(purchaseExtraTaxAmount || 0);
    const total = roundAmount(subtotal + vatTotal + iibbTotal + extraTaxTotal);
    totalUnits = roundQty(totalUnits);
    totalDiscountAmount = roundAmount(totalDiscountAmount);

    return {
      subtotal,
      vatPercent: purchaseVatPercent,
      vatTotal,
      iibbPercent: purchaseIibbPercent,
      iibbTotal,
      extraTaxAmount: purchaseExtraTaxAmount,
      extraTaxTotal,
      total,
      totalUnits,
      totalDiscountAmount,
    };
  }, [cart, purchaseVatPercent, purchaseIibbPercent, purchaseIibbAmount, purchaseExtraTaxAmount]);

  const confirmPurchase = async (
    headerOrCheckoutValues: PurchaseHeaderValues | PurchaseCheckoutValues,
    optionalPaymentValues?: PurchasePaymentValues
  ): Promise<Purchase | null> => {
    if (!tenantId) return null;

    const canWritePurchases = useAuthStore.getState().hasPermission("compras", "write");
    if (!canWritePurchases) {
      setFeedback({ type: "error", message: "No tienes permiso para registrar compras." });
      return null;
    }

    if (!cart.length) {
      setFeedback({ type: "error", message: "No se puede registrar una compra sin ítems" });
      return null;
    }

    const hasInvalid = cart.some(
      (item) => (item.quantity <= 0 && (item.bonified_quantity || 0) <= 0) || item.unit_cost < 0
    );
    if (hasInvalid) {
      setFeedback({ type: "error", message: "Revisar cantidades y costos del carrito" });
      return null;
    }

    // Si hay productos optimistas creándose en segundo plano, esperar a que finalice su persistencia
    if (cart.some((item) => item.product_id.startsWith("temp-"))) {
      const pendingIds = cart
        .filter((item) => item.product_id.startsWith("temp-"))
        .map((item) => item.product_id);
      try {
        await Promise.all(
          pendingIds.map((id) => pendingProductCreations.current.get(id)).filter(Boolean)
        );
      } catch {
        setFeedback({
          type: "error",
          message: "Uno o más productos nuevos no pudieron guardarse en la base de datos.",
        });
        return null;
      }
    }

    const headerValues: PurchaseHeaderValues = {
      supplierId: headerOrCheckoutValues.supplierId,
      documentType: headerOrCheckoutValues.documentType,
      documentNumber: headerOrCheckoutValues.documentNumber,
      issueDate: headerOrCheckoutValues.issueDate,
      vatPercent: headerOrCheckoutValues.vatPercent ?? purchaseVatPercent,
      iibbPercent: headerOrCheckoutValues.iibbPercent ?? purchaseIibbPercent,
      iibbAmount: headerOrCheckoutValues.iibbAmount ?? purchaseIibbAmount,
      extraTaxAmount: headerOrCheckoutValues.extraTaxAmount ?? purchaseExtraTaxAmount,
      notes: headerOrCheckoutValues.notes,
      invoicePhotoUrl: headerOrCheckoutValues.invoicePhotoUrl,
    };

    // Validar existencia real del proveedor para evitar violación de Foreign Key
    let targetSupplier = suppliers.find((s) => s.id === headerValues.supplierId);
    if (!targetSupplier) {
      try {
        const direct = await suppliersService.getById(tenantId, headerValues.supplierId);
        if (direct) {
          targetSupplier = direct;
          setSuppliers((prev) => [direct, ...prev.filter((s) => s.id !== direct.id)]);
        }
      } catch {
        // Fallback silencioso
      }
    }

    if (!targetSupplier) {
      setFeedback({
        type: "error",
        message:
          "El proveedor seleccionado no existe en el sistema o fue eliminado. Por favor vuelve a seleccionarlo de la lista o créalo.",
      });
      return null;
    }

    // Si el proveedor tiene un ID local de mock (creado previamente antes de sincronizar con Supabase),
    // lo persistimos en Supabase inmediatamente para obtener su UUID real y que la compra no falle por Foreign Key.
    if (dataProvider !== "mock" && targetSupplier.id.startsWith("mock-")) {
      try {
        const syncedSupplier = await suppliersService.create(tenantId, {
          name: targetSupplier.name,
          code: targetSupplier.code || "",
          phone: targetSupplier.phone ?? null,
          email: targetSupplier.email ?? null,
          address: targetSupplier.address ?? null,
          observations: targetSupplier.observations ?? null,
          tax_id: targetSupplier.tax_id ?? null,
          is_active: true,
        });
        if (syncedSupplier && !syncedSupplier.id.startsWith("mock-")) {
          headerValues.supplierId = syncedSupplier.id;
          targetSupplier = syncedSupplier;
          setSuppliers((prev) => [
            syncedSupplier,
            ...prev.filter((s) => s.id !== targetSupplier!.id && s.id !== syncedSupplier.id),
          ]);
        }
      } catch (err) {
        console.warn("[usePurchasesModule] No se pudo migrar el proveedor mock a Supabase:", err);
      }
    }

    const paymentValues: PurchasePaymentValues =
      optionalPaymentValues ?? {
        paymentMethod:
          "paymentMethod" in headerOrCheckoutValues
            ? (headerOrCheckoutValues.paymentMethod as PurchasePaymentValues["paymentMethod"])
            : "cash_daily",
        bankAccountId:
          "bankAccountId" in headerOrCheckoutValues
            ? (headerOrCheckoutValues.bankAccountId as string | undefined)
            : undefined,
        voucherNumber:
          "voucherNumber" in headerOrCheckoutValues
            ? (headerOrCheckoutValues.voucherNumber as string | undefined)
            : undefined,
        dueDate:
          "dueDate" in headerOrCheckoutValues
            ? (headerOrCheckoutValues.dueDate as string | undefined)
            : undefined,
        paymentNotes:
          "paymentNotes" in headerOrCheckoutValues
            ? (headerOrCheckoutValues.paymentNotes as string | undefined)
            : undefined,
        isSplitPayment:
          "isSplitPayment" in headerOrCheckoutValues
            ? Boolean(headerOrCheckoutValues.isSplitPayment)
            : false,
        payments:
          "payments" in headerOrCheckoutValues
            ? headerOrCheckoutValues.payments
            : undefined,
      };

    setIsSubmitting(true);
    try {
      const isSplit = Boolean(
        paymentValues.isSplitPayment &&
          paymentValues.payments &&
          paymentValues.payments.length > 0
      );

      const splitPayments = isSplit ? paymentValues.payments! : [];
      const dailyCashAmount = isSplit
        ? splitPayments
            .filter((p) => p.paymentMethod === "cash_daily")
            .reduce((acc, p) => acc + p.amount, 0)
        : paymentValues.paymentMethod === "cash_daily"
        ? summary.total
        : 0;

      const hasDailyCash = dailyCashAmount > 0;

      const generalCashAmount = isSplit
        ? splitPayments
            .filter((p) => p.paymentMethod === "cash_general")
            .reduce((acc, p) => acc + p.amount, 0)
        : paymentValues.paymentMethod === "cash_general"
        ? summary.total
        : 0;

      const hasGeneralCash = generalCashAmount > 0;
      let activeCashSession = null;

      if (hasDailyCash) {
        activeCashSession =
          userId != null
            ? (await cashService.getOpenSessionByUser(tenantId, userId)) ??
              (await cashService.getOpenSession(tenantId))
            : await cashService.getOpenSession(tenantId);
        usePurchasesStore.setState({ openCashSession: activeCashSession });
      }

      const selectedBank =
        !isSplit && paymentValues.paymentMethod === "transfer" && paymentValues.bankAccountId
          ? bankAccounts.find((b) => b.id === paymentValues.bankAccountId) ?? null
          : null;

      const methodNames: Record<string, string> = {
        cash_daily: "Caja Diaria",
        cash_general: "Caja General",
        cash: "Efectivo Directo",
        transfer: "Transferencia",
        current_account: "Cta. Cte. Proveedor",
      };

      const paymentDetailNotes = isSplit
        ? `Pago Combinado: ${splitPayments
            .map((p) => {
              const b = p.bankAccountId ? bankAccounts.find((acc) => acc.id === p.bankAccountId) : null;
              const details = [
                methodNames[p.paymentMethod] || p.paymentMethod,
                b ? `(${b.bank_name})` : null,
                p.voucherNumber ? `Comp. ${p.voucherNumber}` : null,
                `$${p.amount.toFixed(2)}`,
              ]
                .filter(Boolean)
                .join(" ");
              return details;
            })
            .join(" + ")}`
        : [
            paymentValues.paymentMethod === "cash_daily" && !activeCashSession
              ? "(Sin caja diaria abierta)"
              : null,
            paymentValues.paymentMethod === "cash_general" ? "Pago Caja General" : null,
            paymentValues.paymentMethod === "cash" ? "Pago Efectivo Directo" : null,
            paymentValues.paymentMethod === "transfer"
              ? `Transf. bancaria ${selectedBank ? `(${selectedBank.bank_name})` : ""}`
              : null,
            paymentValues.voucherNumber ? `Comp. ${paymentValues.voucherNumber}` : null,
            paymentValues.dueDate ? `Vence: ${paymentValues.dueDate}` : null,
            paymentValues.paymentNotes?.trim() || null,
          ]
            .filter(Boolean)
            .join(" - ");

      const fiscalParts = [
        headerValues.vatPercent > 0 ? `IVA ${headerValues.vatPercent}%: $${summary.vatTotal.toFixed(2)}` : null,
        (summary.iibbTotal ?? 0) > 0
          ? `Percep. IIBB${headerValues.iibbPercent > 0 ? ` ${headerValues.iibbPercent}%` : ""}: $${(summary.iibbTotal ?? 0).toFixed(2)}`
          : null,
        (summary.extraTaxTotal ?? 0) > 0
          ? `Imp. Agregado: $${(summary.extraTaxTotal ?? 0).toFixed(2)}`
          : null,
      ].filter(Boolean);
      const fiscalNotes = fiscalParts.length > 0 ? `[Fiscal: ${fiscalParts.join(" | ")}]` : null;

      const combinedNotes =
        [fiscalNotes, headerValues.notes?.trim(), paymentDetailNotes].filter(Boolean).join(" | ") || null;

      const canAdjustProfitMargin = useAuthStore.getState().hasPermission("compras_margen", "write");
      const tenantSettings = await settingsService.getByTenant(tenantId).catch(() => null);
      // Si el usuario tiene permiso total para ver/editar márgenes y precios de venta,
      // sus propias facturas se confirman directamente; la doble confirmación aplica solo a terceros.
      const isDoubleConfirmationConfigured = !canAdjustProfitMargin;
      const autoConfirmNoPriceChange = Boolean(
        tenantSettings?.stock?.purchase_double_confirmation_enabled &&
          tenantSettings?.stock?.purchase_auto_confirm_no_price_change
      );
      const hasAnyPriceVariation = cart.some((item) => {
        const prevCost = Number(item.previous_cost || 0);
        if (prevCost <= 0) return true;
        return Math.abs(item.unit_cost - prevCost) >= 0.005;
      });
      const wasAutoConfirmed = isDoubleConfirmationConfigured && autoConfirmNoPriceChange && !hasAnyPriceVariation;
      const isDoubleConfirmation = isDoubleConfirmationConfigured && !wasAutoConfirmed;
      const initialStatus = isDoubleConfirmation ? "pending_pricing" : "confirmed";

      // Generar correlativo humano y ordenado: CP-00001, CP-00002...
      const existingSeq = purchases
        .map((p) => {
          const match = p.purchase_number?.match(/^CP-(\d+)$/i);
          if (!match) return 0;
          const num = parseInt(match[1], 10);
          return num > 0 && num < 1_000_000 ? num : 0;
        })
        .filter(Boolean);

      const nextNumber = existingSeq.length > 0 ? Math.max(...existingSeq) + 1 : purchases.length + 1;
      const formattedPurchaseNumber = `CP-${String(nextNumber).padStart(5, "0")}`;

      const purchase = await purchasesService.create(tenantId, {
        supplier_id: headerValues.supplierId,
        purchase_number: formattedPurchaseNumber,
        document_type: headerValues.documentType,
        document_number: headerValues.documentNumber?.trim() || null,
        issue_date: headerValues.issueDate,
        payment_method: isSplit ? "other" : paymentValues.paymentMethod,
        status: initialStatus,
        subtotal: summary.subtotal,
        vat_total: summary.vatTotal,
        total: summary.total,
        notes: combinedNotes,
        invoice_photo_url: headerValues.invoicePhotoUrl?.trim() || null,
        created_by: userId,
      });

      const changedPriceAlerts: RecordPriceChangeItem[] = [];

      for (const item of cart) {
        const resolvedProductId = tempIdToRealIdMap.current.get(item.product_id) || item.product_id;
        const grossLineTotal = roundAmount(item.quantity * item.unit_cost);
        const discountPct = Math.max(0, Math.min(100, item.discount_percent || 0));
        const lineSavings = roundAmount(grossLineTotal * (discountPct / 100));
        const lineTotal = roundAmount(grossLineTotal - lineSavings);
        const totalIncomingQty = roundQty(item.quantity + (item.bonified_quantity || 0));

        await purchasesService.createItem(tenantId, {
          purchase_id: purchase.id,
          product_id: resolvedProductId,
          product_name_snapshot: item.name,
          quantity: item.quantity,
          unit_cost: item.unit_cost,
          vat_percent: item.vat_percent,
          vat_amount: 0,
          bonified_quantity: item.bonified_quantity || 0,
          line_total: lineTotal,
        });

        await stockService.create(tenantId, {
          product_id: resolvedProductId,
          movement_type: "purchase",
          quantity: totalIncomingQty,
          reference_type: "purchase",
          reference_id: purchase.id,
          notes: `Compra ${purchase.purchase_number}${
            item.bonified_quantity ? ` (inc. ${item.bonified_quantity} bonif.)` : ""
          }`,
          created_by: userId,
        });

        const currentProduct = await productsService.getById(tenantId, resolvedProductId);
        const currentStock = currentProduct?.stock_current ?? item.stock_current;
        const newStock = roundQty(currentStock + totalIncomingQty);

        if (isDoubleConfirmation) {
          // Doble confirmación activada: se actualiza stock físico sin alterar cost_price ni precio de venta
          // para que el aprobador vea la variación real respecto al costo anterior del catálogo.
          const updated = await productsService.update(tenantId, resolvedProductId, {
            stock_current: newStock,
            stock: newStock,
          } as Partial<Product>);
          if (updated) {
            useProductsStore.getState().upsertProduct(updated);
          }
        } else {
          const forward = computePricingForward({
            precioCosto: item.unit_cost,
            porcentajeGanancia: item.profit_percent,
            porcentajeIva: item.vat_percent || 0,
          });

          const productUpdatePayload: Partial<Product> = {
            stock_current: newStock,
            cost_price: item.unit_cost > 0 ? item.unit_cost : currentProduct?.cost_price,
            vat_percent: item.vat_percent,
            profit_percent: item.profit_percent,
            price: item.update_sale_price ? (item.new_sale_price || forward.precioFinal) : (currentProduct?.price ?? item.current_sale_price),
            price_without_vat: forward.precioSinIva,
          };

          if (!item.update_sale_price && (currentProduct?.price || item.current_sale_price)) {
            const backward = computePricingBackward({
              precioCosto: item.unit_cost,
              precioFinal: currentProduct?.price ?? item.current_sale_price,
              porcentajeIva: item.vat_percent || 0,
            });
            productUpdatePayload.price = currentProduct?.price ?? item.current_sale_price;
            productUpdatePayload.price_without_vat = backward.precioSinIva;
            productUpdatePayload.profit_percent = backward.porcentajeGanancia;
          }

          const updated = await productsService.update(tenantId, resolvedProductId, {
            ...productUpdatePayload,
            stock: newStock,
            cost: productUpdatePayload.cost_price,
          } as Partial<Product>);
          if (updated) {
            useProductsStore.getState().upsertProduct(updated);
          }

          const nextPrice = Number(productUpdatePayload.price ?? 0);
          const prevPrice = Number(currentProduct?.price ?? item.current_sale_price ?? 0);
          const isRecentlyCreated = currentProduct?.created_at
            ? Date.now() - new Date(currentProduct.created_at).getTime() < 24 * 60 * 60 * 1000
            : false;
          const isNewProductEntry = prevPrice <= 0 || (currentStock <= 0 && isRecentlyCreated);
          if (
            nextPrice > 0 &&
            (isNewProductEntry || (item.update_sale_price && Math.abs(nextPrice - prevPrice) >= 0.01))
          ) {
            changedPriceAlerts.push({
              productId: resolvedProductId,
              productName: item.name,
              barcode: barcodesByProductId.get(resolvedProductId)?.[0] ?? currentProduct?.code ?? null,
              imageUrl: currentProduct?.image_url ?? null,
              previousPrice: isNewProductEntry ? 0 : prevPrice,
              newPrice: nextPrice,
              isNewProduct: isNewProductEntry,
            });
          }
        }
      }

      if (changedPriceAlerts.length > 0) {
        void priceUpdateAlertsService.recordPriceChanges(tenantId, changedPriceAlerts, {
          sourceType: "purchase",
          purchaseId: purchase.id,
          approvedBy: userId,
        });
      }

      let cashMovementId: string | null = null;
      if (hasDailyCash && activeCashSession && dailyCashAmount > 0) {
        const cashMovement = await cashService.createMovement(tenantId, {
          cash_session_id: activeCashSession.id,
          movement_type: "expense",
          amount: dailyCashAmount,
          currency_code: "ARS",
          reference_type: "purchase_payment",
          reference_id: purchase.id,
          notes: `Pago compra ${purchase.purchase_number} - ${headerValues.documentType} ${
            headerValues.documentNumber || ""
          }${isSplit ? ` (Parcial caja diaria: $${dailyCashAmount.toFixed(2)})` : ""}`.trim(),
          created_by: userId,
        });
        cashMovementId = cashMovement.id;
      }

      const currentAccountDebtAmount = isSplit
        ? splitPayments
            .filter((p) => p.paymentMethod === "current_account")
            .reduce((acc, p) => acc + p.amount, 0)
        : paymentValues.paymentMethod === "current_account"
        ? summary.total
        : 0;

      if (currentAccountDebtAmount > 0 && purchase.supplier_id) {
        try {
          const splitCtaCteItem = isSplit
            ? splitPayments.find((p) => p.paymentMethod === "current_account")
            : null;
          const debtDueDate = splitCtaCteItem?.dueDate || paymentValues.dueDate;
          const debtNotes = [
            `Compra a crédito #${purchase.purchase_number}${
              isSplit ? ` (Parcial cta. cte.: $${currentAccountDebtAmount.toFixed(2)})` : ""
            }`,
            headerValues.documentType
              ? `${headerValues.documentType} ${headerValues.documentNumber || ""}`.trim()
              : null,
            debtDueDate ? `Vencimiento: ${debtDueDate}` : null,
            paymentValues.paymentNotes?.trim() || null,
          ]
            .filter(Boolean)
            .join(" - ");

          await supplierCurrentAccountsService.registerDebt(tenantId, {
            supplierId: purchase.supplier_id,
            purchaseId: purchase.id,
            amount: currentAccountDebtAmount,
            notes: debtNotes,
            createdBy: userId ?? undefined,
          });
        } catch (debtError) {
          console.error("Error al registrar deuda en cuenta corriente de proveedor:", debtError);
        }
      }

      // Registrar egreso en cuenta bancaria si se pagó por transferencia desde cuenta propia
      const transferItems = isSplit
        ? splitPayments.filter(
            (p) => p.paymentMethod === "transfer" && p.bankAccountId && p.amount > 0
          )
        : paymentValues.paymentMethod === "transfer" && paymentValues.bankAccountId
        ? [
            {
              bankAccountId: paymentValues.bankAccountId,
              amount: summary.total,
              voucherNumber: paymentValues.voucherNumber,
            },
          ]
        : [];

      for (const item of transferItems) {
        if (!item.bankAccountId) continue;
        try {
          await bankAccountMovementsService.createMovement(tenantId, {
            bank_account_id: item.bankAccountId,
            type: "expense",
            origin_type: "supplier_payment",
            concept: `Pago Compra #${purchase.purchase_number}${
              headerValues.documentNumber
                ? ` - ${headerValues.documentType} ${headerValues.documentNumber}`
                : ""
            }`,
            amount: item.amount,
            reference_id: purchase.id,
            voucher_number: item.voucherNumber || null,
            notes: `Pago a proveedor desde cuenta bancaria`,
            created_by: userId,
          });
        } catch (bErr) {
          console.error("Error al registrar egreso en cuenta bancaria:", bErr);
        }
      }

      // Registrar egreso en caja general si se pagó desde caja general
      if (hasGeneralCash && generalCashAmount > 0) {
        try {
          await generalCashService.createMovement(tenantId, {
            type: "expense",
            amount: generalCashAmount,
            origin_type: "supplier_payment",
            concept: `Pago Compra #${purchase.purchase_number}${
              headerValues.documentNumber
                ? ` - ${headerValues.documentType} ${headerValues.documentNumber}`
                : ""
            }`,
            reference_id: purchase.id,
            created_by: userId,
            notes: `Pago a proveedor desde Caja General`,
          });
        } catch (gcErr) {
          console.error("Error al registrar egreso en caja general:", gcErr);
        }
      }

      await auditService.createSafe(tenantId, {
        user_id: userId,
        module: "compras",
        action: "confirm_purchase",
        entity_type: "purchase",
        entity_id: purchase.id,
        description: `Compra confirmada: ${purchase.purchase_number}`,
        metadata: {
          supplier_id: purchase.supplier_id,
          document_type: headerValues.documentType,
          document_number: headerValues.documentNumber,
          item_count: cart.length,
          total: purchase.total,
          vat_total: summary.vatTotal,
          total_units: summary.totalUnits,
          payment_method: isSplit ? "split" : paymentValues.paymentMethod,
          is_split_payment: isSplit,
          split_payments: isSplit ? splitPayments : undefined,
          bank_account_id: paymentValues.bankAccountId ?? null,
          cash_session_id: activeCashSession?.id ?? null,
          cash_movement_id: cashMovementId,
        },
      });

      let methodDesc = "en efectivo";
      if (isSplit) {
        methodDesc = `con pago combinado (${splitPayments.length} medios de pago)`;
      } else if (paymentValues.paymentMethod === "cash_daily") {
        methodDesc = activeCashSession ? "debitada de la caja diaria" : "en efectivo (sin caja abierta)";
      } else if (paymentValues.paymentMethod === "cash_general") {
        methodDesc = "con fondos de caja general";
      } else if (paymentValues.paymentMethod === "transfer") {
        methodDesc = `por transferencia bancaria ${selectedBank ? `(${selectedBank.bank_name})` : ""}`;
      } else if (paymentValues.paymentMethod === "current_account") {
        methodDesc = "asentada en cuenta corriente del proveedor";
      }

      setFeedback({
        type: "success",
        message: isDoubleConfirmation
          ? `Compra ${purchase.purchase_number} registrada correctamente (${methodDesc}). Mercadería ingresada al stock y egreso asentado. Pendiente fijar precios por administración.`
          : wasAutoConfirmed
            ? `Compra ${purchase.purchase_number} autoconfirmada (${methodDesc}) sin variaciones de precio.`
            : `Compra ${purchase.purchase_number} registrada correctamente (${methodDesc})`,
      });
      clearCart();
      useProductsStore.getState().loadCatalog(tenantId, true).catch(() => {});
      await loadData(true);
      return purchase;
    } catch (error) {
      console.error("[usePurchasesModule] confirmPurchase failed:", error);
      const raw =
        error instanceof Error && error.message
          ? error.message
          : typeof error === "object" && error !== null && "message" in error
          ? String((error as { message: unknown }).message)
          : String(error ?? "");
      let message = raw || "No se pudo registrar la compra";
      if (
        raw.toLowerCase().includes("purchases_supplier_id_fkey") ||
        raw.toLowerCase().includes("foreign key")
      ) {
        message =
          "Error de proveedor: El proveedor seleccionado no existe en la base de datos remota. Por favor recarga los proveedores o pulsa '+ Nuevo' para darlo de alta.";
      } else if (
        raw.toLowerCase().includes("purchases_tenant_id_purchase_number_key") ||
        raw.toLowerCase().includes("purchase_number") ||
        (raw.toLowerCase().includes("duplicate key") && raw.toLowerCase().includes("purchase"))
      ) {
        message =
          "El número interno de compra generado ya existe o tu lista de compras en pantalla está desactualizada. Por favor, recargá la página (F5 o botón de recargar) para actualizar el contador de compras y volvé a confirmar. Si el inconveniente continúa, comunicate con soporte indicando el código de referencia: [ERR-CP-NUM-DUP-409].";
      }
      setFeedback({ type: "error", message });
      return null;
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmPurchasePricing = async (
    purchaseId: string,
    itemsUpdates: PurchasePricingItemUpdate[]
  ): Promise<boolean> => {
    if (!tenantId) return false;

    const canApprovePricing = useAuthStore.getState().hasPermission("compras_doble_confirmacion", "write");
    if (!canApprovePricing) {
      setFeedback({
        type: "error",
        message: "No tienes permiso para aprobar precios ni finalizar la doble confirmación de compras.",
      });
      return false;
    }

    setIsSubmitting(true);
    try {
      for (const item of itemsUpdates) {
        // 1. Actualizar catálogo del producto con el nuevo precio e IVA
        const updated = await productsService.update(tenantId, item.productId, {
          price: item.newSalePrice,
          price_without_vat: item.priceWithoutVat,
          vat_percent: item.vatPercent,
          profit_percent: item.profitPercent,
        } as Partial<Product>);
        if (updated) {
          useProductsStore.getState().upsertProduct(updated);
        }

        // 2. Actualizar el snapshot del item de la compra
        await purchasesService.updateItem(tenantId, item.purchaseItemId, {
          sale_price: item.newSalePrice,
          vat_percent: item.vatPercent,
        });
      }

      // 3. Pasar la compra a estado confirmed
      await purchasesService.update(tenantId, purchaseId, {
        status: "confirmed",
      });

      // 4. Actualizar store local de compras reactivamente
      setPurchases((prev) =>
        prev.map((p) =>
          p.id === purchaseId
            ? {
                ...p,
                status: "confirmed",
                items: p.items.map((pi) => {
                  const matched = itemsUpdates.find((u) => u.purchaseItemId === pi.id);
                  if (!matched) return pi;
                  return {
                    ...pi,
                    sale_price: matched.newSalePrice,
                    vat_percent: matched.vatPercent,
                  };
                }),
              }
            : p
        )
      );

      await auditService.createSafe(tenantId, {
        user_id: userId,
        module: "compras",
        action: "confirm_purchase_pricing",
        entity_type: "purchase",
        entity_id: purchaseId,
        description: `Confirmación de precios de venta para compra ID: ${purchaseId}`,
        metadata: {
          itemsCount: itemsUpdates.length,
        },
      });

      setFeedback({
        type: "success",
        message: "Precios de venta confirmados y actualizados en el catálogo con éxito.",
      });

      useProductsStore.getState().loadCatalog(tenantId, true).catch(() => {});
      await loadData(true);
      return true;
    } catch (error) {
      console.error("[usePurchasesModule] confirmPurchasePricing failed:", error);
      setFeedback({
        type: "error",
        message: "Error al confirmar los precios de venta. Intenta nuevamente.",
      });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmPurchaseReview = async (
    payload: PurchaseReviewConfirmationPayload
  ): Promise<boolean> => {
    if (!tenantId) return false;

    const isFinalizing = payload.finalize !== false;
    if (isFinalizing) {
      const canApprovePricing = useAuthStore.getState().hasPermission("compras_doble_confirmacion", "write");
      if (!canApprovePricing) {
        setFeedback({
          type: "error",
          message: "No tienes permiso para aprobar la doble confirmación de compras ni fijar precios.",
        });
        return false;
      }
    }

    setIsSubmitting(true);
    try {
      const existingPurchase = purchases.find((p) => p.id === payload.purchaseId);
      const changedReviewAlerts: RecordPriceChangeItem[] = [];

      for (const item of payload.items) {
        // 1. Verificar si hubo corrección en la cantidad cargada originalmente por el empleado
        const originalItem = existingPurchase?.items?.find((pi) => pi.id === item.purchaseItemId);
        const originalIncomingQty = originalItem
          ? originalItem.quantity + (originalItem.bonified_quantity || 0)
          : item.quantity + item.bonifiedQuantity;
        const newIncomingQty = item.quantity + item.bonifiedQuantity;
        const deltaQty = roundQty(newIncomingQty - originalIncomingQty);

        const currentProduct = await productsService.getById(tenantId, item.productId);
        const currentStock = currentProduct?.stock_current ?? 0;
        const updatedStock = roundQty(currentStock + deltaQty);

        if (deltaQty !== 0) {
          // Registrar movimiento de ajuste si el admin corrigió cantidades físicas
          await stockService.create(tenantId, {
            product_id: item.productId,
            movement_type: deltaQty > 0 ? "in" : "out",
            quantity: Math.abs(deltaQty),
            reference_type: "purchase_adjustment",
            reference_id: payload.purchaseId,
            notes: `Corrección en 2da confirmación compra ${existingPurchase?.purchase_number || payload.purchaseId}`,
            created_by: userId,
          });
        }

        // 2. Si se finaliza, actualizar catálogo con nuevo precio de venta, alícuota y margen
        if (isFinalizing) {
          const updated = await productsService.update(tenantId, item.productId, {
            price: item.newSalePrice,
            price_without_vat: item.priceWithoutVat,
            vat_percent: item.vatPercent,
            profit_percent: item.profitPercent,
            cost_price: item.unitCost,
            cost: item.unitCost,
            stock_current: updatedStock,
            stock: updatedStock,
          } as Partial<Product>);
          if (updated) {
            useProductsStore.getState().upsertProduct(updated);
          }

          const prevPrice = Number(currentProduct?.price ?? 0);
          const createdNearPurchase =
            currentProduct?.created_at && existingPurchase?.created_at
              ? Math.abs(
                  new Date(currentProduct.created_at).getTime() -
                    new Date(existingPurchase.created_at).getTime()
                ) <
                24 * 60 * 60 * 1000
              : false;
          const isNewProductEntry = prevPrice <= 0 || createdNearPurchase;
          if (
            item.newSalePrice > 0 &&
            (isNewProductEntry || Math.abs(item.newSalePrice - prevPrice) >= 0.01)
          ) {
            changedReviewAlerts.push({
              productId: item.productId,
              productName: currentProduct?.name ?? originalItem?.product_name_snapshot ?? "Producto",
              barcode: barcodesByProductId.get(item.productId)?.[0] ?? currentProduct?.code ?? null,
              imageUrl: currentProduct?.image_url ?? null,
              previousPrice: isNewProductEntry ? 0 : prevPrice,
              newPrice: item.newSalePrice,
              isNewProduct: isNewProductEntry,
            });
          }
        } else if (deltaQty !== 0) {
          // Si guardó progreso pero cambió stock físico, sincronizar solo stock (sin pisar cost_price hasta confirmar)
          const updated = await productsService.update(tenantId, item.productId, {
            stock_current: updatedStock,
            stock: updatedStock,
          } as Partial<Product>);
          if (updated) {
            useProductsStore.getState().upsertProduct(updated);
          }
        }

        // 3. Actualizar el registro del ítem de la compra
        await purchasesService.updateItem(tenantId, item.purchaseItemId, {
          quantity: item.quantity,
          bonified_quantity: item.bonifiedQuantity,
          unit_cost: item.unitCost,
          line_total: item.lineTotal,
          sale_price: item.newSalePrice,
          vat_percent: item.vatPercent,
        });
      }

      // 4. Actualizar estado de la compra: "confirmed" si finalizó, o "pending_pricing" si guardó progreso
      const newStatus = isFinalizing ? "confirmed" : "pending_pricing";
      await purchasesService.update(tenantId, payload.purchaseId, {
        status: newStatus,
        subtotal: payload.subtotal,
        vat_total: payload.vatTotal,
        total: payload.total,
      });

      if (isFinalizing && changedReviewAlerts.length > 0) {
        void priceUpdateAlertsService.recordPriceChanges(tenantId, changedReviewAlerts, {
          sourceType: "purchase",
          purchaseId: payload.purchaseId,
          approvedBy: userId,
        });
      }

      // 4b. Sincronizar egreso en Caja Diaria si cambió el total de la compra durante la revisión
      if (existingPurchase && Math.abs(payload.total - existingPurchase.total) >= 0.01) {
        try {
          await cashService.syncPurchaseCashMovement(tenantId, {
            purchaseId: payload.purchaseId,
            purchaseNumber: existingPurchase.purchase_number,
            previousTotal: existingPurchase.total,
            newTotal: payload.total,
            userId,
          });
        } catch (syncCashErr) {
          console.warn(
            "[usePurchasesModule] No se pudo sincronizar el movimiento de caja tras revisar compra:",
            syncCashErr
          );
        }
      }

      // 5. Actualizar store local reactivamente
      setPurchases((prev) =>
        prev.map((p) =>
          p.id === payload.purchaseId
            ? {
                ...p,
                status: newStatus,
                subtotal: payload.subtotal,
                vat_total: payload.vatTotal,
                total: payload.total,
                items: p.items.map((pi) => {
                  const matched = payload.items.find((u) => u.purchaseItemId === pi.id);
                  if (!matched) return pi;
                  return {
                    ...pi,
                    quantity: matched.quantity,
                    bonified_quantity: matched.bonifiedQuantity,
                    unit_cost: matched.unitCost,
                    line_total: matched.lineTotal,
                    sale_price: matched.newSalePrice,
                    vat_percent: matched.vatPercent,
                  };
                }),
              }
            : p
        )
      );

      await auditService.createSafe(tenantId, {
        user_id: userId,
        module: "compras",
        action: isFinalizing ? "confirm_purchase_review_step2" : "save_draft_purchase_review_step2",
        entity_type: "purchase",
        entity_id: payload.purchaseId,
        description: isFinalizing
          ? `2da Confirmación de precios y revisión de compra ID: ${payload.purchaseId}`
          : `Guardado parcial de 2da confirmación compra ID: ${payload.purchaseId}`,
        metadata: {
          itemsCount: payload.items.length,
          total: payload.total,
          isFinalizing,
        },
      });

      setFeedback({
        type: "success",
        message: isFinalizing
          ? "Compra totalmente confirmada. Precios de venta actualizados en el catálogo con éxito."
          : "Progreso guardado correctamente. La compra continúa pendiente para finalizar después.",
      });

      if (isFinalizing) {
        useProductsStore.getState().loadCatalog(tenantId, true).catch(() => {});
      }
      await loadData(true);
      return true;
    } catch (error) {
      console.error("[usePurchasesModule] confirmPurchaseReview failed:", error);
      setFeedback({
        type: "error",
        message: isFinalizing
          ? "Error al confirmar la revisión de la compra. Intenta nuevamente."
          : "Error al guardar el progreso de la compra. Intenta nuevamente.",
      });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const createPurchaseReturn = async (payload: PurchaseReturnPayload): Promise<boolean> => {
    if (!tenantId) return false;

    const purchase = purchases.find((p) => p.id === payload.purchaseId);
    if (!purchase) {
      setFeedback({ type: "error", message: "Compra no encontrada" });
      return false;
    }

    setIsSubmitting(true);
    try {
      let openCashSession = null;
      if (payload.refundToCash && payload.totalRefund > 0) {
        openCashSession =
          userId != null
            ? (await cashService.getOpenSessionByUser(tenantId, userId)) ??
              (await cashService.getOpenSession(tenantId))
            : await cashService.getOpenSession(tenantId);

        if (!openCashSession) {
          setFeedback({
            type: "error",
            message: "Debes tener una caja abierta para registrar el reintegro de dinero",
          });
          return false;
        }
      }

      const purchaseItems = await purchasesService.getItemsByPurchaseId(tenantId, purchase.id);

      for (const returnedItem of payload.items) {
        const itemRecord = purchaseItems.find((i) => i.product_id === returnedItem.productId);
        if (itemRecord) {
          const updatedReturnedQty = roundQty(
            (itemRecord.returned_quantity || 0) + returnedItem.returnQuantity
          );
          await purchasesService.updateItem(tenantId, itemRecord.id, {
            returned_quantity: updatedReturnedQty,
          });
        }

        await stockService.create(tenantId, {
          product_id: returnedItem.productId,
          movement_type: "adjustment",
          quantity: -returnedItem.returnQuantity,
          reference_type: "purchase_return",
          reference_id: purchase.id,
          notes: `Devolución compra ${purchase.purchase_number}: ${payload.reason}`,
          created_by: userId,
        });

        const product = await productsService.getById(tenantId, returnedItem.productId);
        if (product) {
          const nextStock = roundQty(product.stock_current - returnedItem.returnQuantity);
          await productsService.updateStock(tenantId, product.id, nextStock);
        }
      }

      let cashMovementId: string | null = null;
      if (payload.refundToCash && openCashSession && payload.totalRefund > 0) {
        const movement = await cashService.createMovement(tenantId, {
          cash_session_id: openCashSession.id,
          movement_type: "income",
          amount: payload.totalRefund,
          currency_code: "ARS",
          reference_type: "purchase_refund",
          reference_id: purchase.id,
          notes: `Reintegro devolución compra ${purchase.purchase_number}: ${payload.reason}`,
          created_by: userId,
        });
        cashMovementId = movement.id;
      }

      if (purchase.payment_method === "current_account" && purchase.supplier_id && payload.totalRefund > 0) {
        try {
          await supplierCurrentAccountsService.registerPayment(tenantId, {
            supplierId: purchase.supplier_id,
            amount: payload.totalRefund,
            notes: `Crédito por devolución en compra #${purchase.purchase_number}: ${payload.reason}`,
            createdBy: userId ?? undefined,
          });
        } catch (returnDebtErr) {
          console.error("Error al registrar ajuste en cuenta corriente de proveedor:", returnDebtErr);
        }
      }

      const newReturnedTotal = roundAmount((purchase.returned_total || 0) + payload.totalRefund);
      const isFullyReturned = newReturnedTotal >= purchase.total;

      const appendNotes = [
        purchase.notes,
        `[Devolución ${new Date().toLocaleDateString("es-AR")}]: ${payload.reason} (-${payload.totalRefund})`,
      ]
        .filter(Boolean)
        .join(" | ");

      await purchasesService.update(tenantId, purchase.id, {
        status: isFullyReturned ? "returned" : "partial_return",
        returned_total: newReturnedTotal,
        notes: appendNotes,
      });

      await auditService.createSafe(tenantId, {
        user_id: userId,
        module: "compras",
        action: "purchase_return",
        entity_type: "purchase",
        entity_id: purchase.id,
        description: `Devolución registrada en compra ${purchase.purchase_number}: ${currency.format(
          payload.totalRefund
        )}`,
        metadata: {
          purchase_id: purchase.id,
          reason: payload.reason,
          refund_to_cash: payload.refundToCash,
          total_refund: payload.totalRefund,
          cash_session_id: openCashSession?.id ?? null,
          cash_movement_id: cashMovementId,
          items: payload.items,
        },
      });

      setFeedback({
        type: "success",
        message: `Devolución de ${currency.format(payload.totalRefund)} confirmada${
          payload.refundToCash ? " y acreditada en la caja diaria" : ""
        }`,
      });
      await loadData(true);
      return true;
    } catch {
      setFeedback({ type: "error", message: "No se pudo procesar la devolución" });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const suppliersById = useMemo(
    () => new Map(suppliers.map((supplier) => [supplier.id, supplier])),
    [suppliers]
  );

  const categoryOptions = useMemo(
    () => [...new Set(products.map((product) => product.category).filter(Boolean))].sort(),
    [products]
  );

  const subcategoryOptions = useMemo(
    () =>
      [...new Set(products.map((product) => product.subcategory).filter(Boolean) as string[])].sort(),
    [products]
  );

  const findPotentialDuplicateProducts = (values: ProductFormModalValues): Product[] => {
    const code = values.codigoProducto?.trim().toUpperCase();
    const barcode = normalizeBarcode(values.codigoBarras);
    const byId = new Map(products.map((product) => [product.id, product]));

    if (code) {
      const codeMatch = products.find((p) => p.code && p.code.trim().toUpperCase() === code);
      if (codeMatch) return [codeMatch];

      const barcodeWithCode = productBarcodes.find((row) => normalizeBarcode(row.barcode).toUpperCase() === code);
      const productByBarcode = barcodeWithCode ? byId.get(barcodeWithCode.product_id) : null;
      if (productByBarcode) return [productByBarcode];
    }

    if (barcode) {
      const barcodeMatch = productBarcodes.find((row) => normalizeBarcode(row.barcode) === barcode);
      const product = barcodeMatch ? byId.get(barcodeMatch.product_id) : null;
      if (product) return [product];

      const codeWithBarcode = products.find((p) => p.code && p.code.trim().toUpperCase() === barcode.toUpperCase());
      if (codeWithBarcode) return [codeWithBarcode];
    }

    const normalizedName = normalizeText(values.nombre);
    if (!normalizedName) return [];

    return products
      .map((product) => ({
        product,
        score:
          normalizeText(product.name).includes(normalizedName) ||
          normalizedName.includes(normalizeText(product.name))
            ? 1
            : similarityScore(values.nombre, product.name),
      }))
      .filter((item) => item.score >= 0.45)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((item) => item.product);
  };

  const addProductByBarcode = async (
    rawBarcode: string
  ): Promise<{ ok: boolean; product?: Product; error?: string }> => {
    if (!tenantId) return { ok: false, error: "No hay un comercio activo" };

    const barcode = normalizeBarcode(rawBarcode);
    if (!barcode) return { ok: false, error: "Ingresa un código de barras" };
    const numericBarcode = barcode.replace(/^0+/, "");

    let barcodeRow =
      productBarcodes.find(
        (row) => normalizeBarcode(row.barcode) === barcode && row.is_primary
      ) ?? productBarcodes.find((row) => normalizeBarcode(row.barcode) === barcode);

    if (!barcodeRow && numericBarcode) {
      barcodeRow = productBarcodes.find(
        (row) => normalizeBarcode(row.barcode).replace(/^0+/, "") === numericBarcode
      );
    }

    let product = barcodeRow
      ? products.find((candidate) => candidate.id === barcodeRow.product_id) ?? null
      : products.find((candidate) => Boolean(candidate.code) && normalizeBarcode(candidate.code) === barcode) ?? null;

    if (!product && numericBarcode) {
      // Coincidencia quitando ceros a la izquierda en código de producto (ej: 0045 -> 45)
      product =
        products.find(
          (p) =>
            Boolean(p.code) &&
            normalizeBarcode(p.code).replace(/^0+/, "") === numericBarcode
        ) ?? null;
    }

    // Coincidencia única por prefijo/sufijo si el lector omitió el primer dígito o el dígito verificador
    if (!product && barcode.length >= 8 && /^\d+$/.test(barcode)) {
      const partialMatches = products.filter((p) => {
        if (!p.is_active) return false;
        const pBarcodes = productBarcodes
          .filter((b) => b.product_id === p.id)
          .map((b) => normalizeBarcode(b.barcode));
        const pCode = p.code ? normalizeBarcode(p.code) : "";
        const allCodes = [...pBarcodes, ...(pCode ? [pCode] : [])];
        return allCodes.some(
          (c) => c.startsWith(barcode) || c.endsWith(barcode) || c.includes(barcode)
        );
      });
      if (partialMatches.length === 1) {
        product = partialMatches[0];
      }
    }

    let detectedWeight: number | undefined = undefined;

    // Reconocimiento de códigos de balanza estándar (EAN-13 que comienzan con 20..29)
    if (!product && barcode.length === 13 && /^\d{13}$/.test(barcode)) {
      const prefix = barcode.slice(0, 2);
      if (["20", "21", "22", "23", "24", "25", "26", "27", "28", "29"].includes(prefix)) {
        const candidatePlu5 = barcode.slice(2, 7);
        const candidatePlu4 = barcode.slice(2, 6);
        const normPlu5 = candidatePlu5.replace(/^0+/, "");
        const normPlu4 = candidatePlu4.replace(/^0+/, "");

        const matchedByPlu = products.find((p) => {
          if (!p.code) return false;
          const pCodeNorm = normalizeBarcode(p.code).replace(/^0+/, "");
          return (
            pCodeNorm === normPlu5 ||
            pCodeNorm === normPlu4 ||
            p.code === candidatePlu5 ||
            p.code === candidatePlu4
          );
        });

        if (matchedByPlu) {
          product = matchedByPlu;
          const weightRaw = Number(barcode.slice(7, 12));
          if (!Number.isNaN(weightRaw) && weightRaw > 0) {
            detectedWeight = Number((weightRaw / 1000).toFixed(3));
          }
        }
      }
    }

    if (!product) {
      try {
        product = await productsService.getByBarcode(tenantId, barcode);
      } catch {
        return { ok: false, error: "No se pudo consultar el código de barras" };
      }
    }

    if (!product || !product.is_active) {
      return { ok: false, error: `No se encontró un producto activo para ${barcode}` };
    }

    addProductToCart(product, detectedWeight);
    return { ok: true, product };
  };

  const createProductAndAddToCart = async (
    values: ProductFormModalValues
  ): Promise<Product | null> => {
    if (!tenantId) return null;

    const tempId = `temp-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const optimistic = toOptimisticProduct(tenantId, tempId, values);

    // 1. Inmediatamente agregamos de forma optimista al carrito y al inventario local
    addProductToCart(optimistic);
    setProducts((current) => [optimistic, ...current.filter((p) => p.id !== tempId)]);
    if (values.codigoBarras?.trim()) {
      setProductBarcodes((prev) => [
        {
          id: `temp-bc-${tempId}`,
          tenant_id: tenantId,
          product_id: tempId,
          barcode: values.codigoBarras!.trim(),
          is_primary: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
        ...prev,
      ]);
    }

    // 2. Persistir en Supabase en segundo plano
    const creationPromise = (async () => {
      try {
        let created = await productsService.create(tenantId, toProductCreateInput(values));

        if (values.imagenFile) {
          const imageUrl = await productsService.uploadProductImage(
            tenantId,
            created.id,
            values.imagenFile
          );
          created = (await productsService.update(tenantId, created.id, { image_url: imageUrl })) ?? {
            ...created,
            image_url: imageUrl,
          };
        }

        await productsService.setPrimaryBarcode(tenantId, created.id, values.codigoBarras ?? "");

        // Registrar mapeo del tempId al UUID real de Supabase
        tempIdToRealIdMap.current.set(tempId, created.id);

        // Actualizar el carrito con el UUID definitivo preservando ediciones del usuario en la tabla
        setCart((prev) =>
          prev.map((item) =>
            item.product_id === tempId
              ? {
                  ...item,
                  product_id: created.id,
                  name: created.name,
                  sale_mode: created.sale_mode,
                }
              : item
          )
        );

        setProducts((current) => [
          created,
          ...current.filter((product) => product.id !== tempId && product.id !== created.id),
        ]);

        if (values.codigoBarras?.trim()) {
          const refreshedBarcodes = await productsService.getBarcodesByTenant(tenantId);
          setProductBarcodes(refreshedBarcodes);
        }

        useProductsStore.getState().upsertProduct(created);

        await auditService.createSafe(tenantId, {
          user_id: userId,
          module: "compras",
          action: "create_product_from_purchase",
          entity_type: "product",
          entity_id: created.id,
          description: `Producto creado desde compras: ${created.name}`,
          metadata: {
            code: created.code,
            barcode: normalizeBarcode(values.codigoBarras),
            sale_mode: created.sale_mode,
          },
        });

        return created;
      } catch (error) {
        // En caso de fallo, retirar el ítem temporal del carrito y de productos
        setCart((prev) => prev.filter((item) => item.product_id !== tempId));
        setProducts((current) => current.filter((product) => product.id !== tempId));
        if (values.codigoBarras?.trim()) {
          setProductBarcodes((prev) => prev.filter((b) => b.product_id !== tempId));
        }
        const message =
          error instanceof Error && error.message ? error.message : "No se pudo crear el producto";
        setFeedback({ type: "error", message });
        throw error;
      } finally {
        pendingProductCreations.current.delete(tempId);
      }
    })();

    pendingProductCreations.current.set(tempId, creationPromise);
    return creationPromise;
  };

  const createSupplier = async (values: SupplierFormValues): Promise<Supplier | null> => {
    if (!tenantId) return null;

    setIsSubmitting(true);
    try {
      const created = await suppliersService.create(tenantId, toSupplierServiceInput(values));
      setSuppliers((current) =>
        [created, ...current.filter((supplier) => supplier.id !== created.id)].sort((a, b) =>
          a.name.localeCompare(b.name)
        )
      );
      setFeedback({ type: "success", message: `Proveedor ${created.name} creado` });
      return created;
    } catch {
      setFeedback({ type: "error", message: "No se pudo crear el proveedor" });
      return null;
    } finally {
      setIsSubmitting(false);
    }
  };

  const updateSupplier = async (supplierId: string, values: SupplierFormValues): Promise<Supplier | null> => {
    if (!tenantId) return null;

    setIsSubmitting(true);
    try {
      const updated = await suppliersService.update(tenantId, supplierId, toSupplierServiceInput(values));
      if (!updated) {
        setFeedback({ type: "error", message: "No se encontró el proveedor a actualizar" });
        return null;
      }
      setSuppliers((current) =>
        current.map((supplier) => (supplier.id === supplierId ? updated : supplier)).sort((a, b) =>
          a.name.localeCompare(b.name)
        )
      );
      setFeedback({ type: "success", message: `Proveedor ${updated.name} actualizado` });
      return updated;
    } catch {
      setFeedback({ type: "error", message: "No se pudo actualizar el proveedor" });
      return null;
    } finally {
      setIsSubmitting(false);
    }
  };

  const updatePurchasePhotos = async (
    purchaseId: string,
    nextPhotoUrl: string | null
  ): Promise<boolean> => {
    if (!tenantId) return false;
    try {
      await purchasesService.update(tenantId, purchaseId, {
        invoice_photo_url: nextPhotoUrl,
      });

      setPurchases((prev) =>
        prev.map((p) =>
          p.id === purchaseId
            ? {
                ...p,
                invoice_photo_url: nextPhotoUrl,
              }
            : p
        )
      );

      await auditService.createSafe(tenantId, {
        user_id: userId,
        module: "compras",
        action: "update_invoice_photos",
        entity_type: "purchase",
        entity_id: purchaseId,
        description: `Fotografías de factura actualizadas para compra ${purchaseId}`,
        metadata: { has_photos: Boolean(nextPhotoUrl) },
      });

      setFeedback({
        type: "success",
        message: "Fotografías de la factura actualizadas.",
      });
      return true;
    } catch {
      setFeedback({
        type: "error",
        message: "No se pudieron actualizar las fotografías de la factura.",
      });
      return false;
    }
  };

  return {
    products: filteredProducts,
    allProducts: products,
    barcodesByProductId,
    categoryOptions,
    subcategoryOptions,
    suppliers,
    purchases,
    bankAccounts,
    openCashSession,
    suppliersById,
    cart,
    summary,
    search,
    setSearch,
    isLoading,
    isBackgroundRefreshing,
    isSubmitting,
    feedback,
    clearFeedback,
    reload: (force = true) => loadData(force),
    addProductToCart,
    addProductByBarcode,
    setItemQuantity,
    setItemUnitCost,
    setItemDiscountPercent,
    setItemProfitPercent,
    setItemSalePrice,
    setItemVatPercent,
    setItemBonifiedQuantity,
    setItemUpdateSalePrice,
    removeItem,
    clearCart,
    confirmPurchase,
    confirmPurchasePricing,
    confirmPurchaseReview,
    updatePurchasePhotos,
    usersById,
    createPurchaseReturn,
    findPotentialDuplicateProducts,
    createProductAndAddToCart,
    createSupplier,
    updateSupplier,
    purchaseVatPercent,
    setPurchaseVatPercent,
    purchaseIibbPercent,
    setPurchaseIibbPercent,
    purchaseIibbAmount,
    setPurchaseIibbAmount,
    purchaseExtraTaxAmount,
    setPurchaseExtraTaxAmount,
  };
};

