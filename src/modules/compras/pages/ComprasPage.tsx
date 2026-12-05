import { useCallback, useEffect, useState } from "react";
import { PagePlaceholder } from "@/components/ui/PagePlaceholder";
import { LoadingState } from "@/components/ui/UiStates";
import { IconButton } from "@/components/ui/IconButton";
import { ArrowLeft, ClipboardList, Clock, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { useAuthStore } from "@/features/auth/store/auth.store";
import { usePermissions } from "@/features/auth/hooks/usePermissions";
import { useTenant } from "@/features/tenant/hooks/useTenant";
import { PurchaseCart } from "@/modules/compras/components/PurchaseCart";
import { PurchaseCheckoutPanel } from "@/modules/compras/components/PurchaseCheckoutPanel";
import { PurchaseProductSelectModal } from "@/modules/compras/components/PurchaseProductSelectModal";
import { PurchasesHistoryTable } from "@/modules/compras/components/PurchasesHistoryTable";
import { PurchaseReturnModal } from "@/modules/compras/components/PurchaseReturnModal";
import { PurchasePricingConfirmationModal } from "@/modules/compras/components/PurchasePricingConfirmationModal";
import { SupplierReorderModal } from "@/modules/compras/components/SupplierReorderModal";
import { PendingPurchaseOrdersModal } from "@/modules/compras/components/PendingPurchaseOrdersModal";
import { PurchaseOrderReceiveModal } from "@/modules/compras/components/PurchaseOrderReceiveModal";
import { purchaseOrdersService } from "@/services/purchases.service";
import { PurchasePricingReviewPanel } from "@/modules/compras/components/PurchasePricingReviewPanel";
import { PurchasePaymentModal } from "@/modules/compras/components/PurchasePaymentModal";
import { usePurchasesModule } from "@/modules/compras/hooks/usePurchasesModule";
import { ProductFormModal } from "@/modules/productos/components/ProductFormModal";
import { SupplierForm } from "@/modules/proveedores/components/SupplierForm";
import { useToast } from "@/components/ui/useToast";
import type { ProductFormModalValues } from "@/modules/productos/types/product.types";
import type {
  PurchaseHeaderValues,
  PurchasePaymentValues,
} from "@/modules/compras/schemas/purchase-checkout.schema";
import type { SupplierFormValues } from "@/modules/proveedores/schemas/supplier-form.schema";
import type { Product, Purchase, PurchaseOrder, PurchaseOrderItem, Supplier } from "@/types/entities";

interface DuplicateReviewState {
  values: ProductFormModalValues;
  matches: Product[];
}

const DuplicateProductReviewModal = ({
  review,
  disabled,
  onUseExisting,
  onCreateAnyway,
  onEditProduct,
  onClose,
}: {
  review: DuplicateReviewState;
  disabled?: boolean;
  onUseExisting: (product: Product) => void;
  onCreateAnyway: () => void;
  onEditProduct: () => void;
  onClose: () => void;
}) => {
  const enteredCode = review.values.codigoProducto?.trim().toUpperCase();

  const exactCodeMatch = enteredCode
    ? review.matches.find((p) => p.code && p.code.trim().toUpperCase() === enteredCode)
    : null;

  const isStrictDuplicate = Boolean(exactCodeMatch);

  return (
    <section className="fixed inset-0 z-[60] flex items-center justify-center bg-[var(--ui-overlay)] p-4">
      <div className="w-full max-w-2xl rounded-2xl sm:rounded-3xl border border-slate-200/90 bg-white p-5 sm:p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {isStrictDuplicate ? "Código de producto ya registrado" : "Productos parecidos encontrados"}
            </h3>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {isStrictDuplicate
                ? `Ya existe un producto con el código "${review.values.codigoProducto}". No se permite duplicar códigos de producto en el sistema.`
                : `Antes de crear "${review.values.nombre}", revisa si ya existe para evitar duplicados.`}
            </p>
          </div>
          <IconButton icon={X} label="Cerrar" onClick={onClose} disabled={disabled} />
        </div>

        {isStrictDuplicate && exactCodeMatch ? (
          <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-700/80 dark:bg-amber-950/40 dark:text-amber-300">
            El código <span className="font-semibold">{review.values.codigoProducto}</span> ya pertenece a{" "}
            <span className="font-semibold">"{exactCodeMatch.name}"</span>. Para mantener la integridad de tu inventario no podés tener 2 productos con el mismo código. Podés usar este producto existente o modificar el código del nuevo producto.
          </div>
        ) : null}

        <div className="mt-4 space-y-2">
          {review.matches.map((product) => (
            <article
              key={product.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700/80 dark:bg-slate-800/50"
            >
              <div>
                <p className="font-semibold text-slate-900 dark:text-slate-100">{product.name}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {product.code ? `Código: ${product.code} | ` : ""}Stock: {(product.sale_mode === "weight" ? product.stock_current * 1000 : product.stock_current).toLocaleString("es-AR")}{" "}
                  {product.sale_mode === "weight" ? "g" : "u."}
                </p>
              </div>
              <button
                type="button"
                className="rounded-xl bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 active:scale-95 disabled:opacity-50 transition-all"
                onClick={() => onUseExisting(product)}
                disabled={disabled}
              >
                Usar existente
              </button>
            </article>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isStrictDuplicate
              ? "Para no duplicar el código, modifica los datos o usa el producto existente."
              : "Si ninguno coincide realmente, puedes crear el nuevo producto igual."}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="rounded-xl border border-slate-200/90 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 shadow-xs hover:border-slate-300 hover:bg-slate-50 active:scale-95 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-all"
              onClick={onEditProduct}
              disabled={disabled}
            >
              Modificar datos
            </button>
            {!isStrictDuplicate ? (
              <button
                type="button"
                className="rounded-xl border border-slate-200/90 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 shadow-xs hover:border-slate-300 hover:bg-slate-50 active:scale-95 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-all"
                onClick={onCreateAnyway}
                disabled={disabled}
              >
                Crear de todos modos
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
};

export const ComprasPage = () => {
  const { tenantId } = useTenant();
  const user = useAuthStore((state) => state.user);
  const { canRead, canWrite } = usePermissions();
  const canReadPurchases = canRead("compras");
  const canWritePurchases = canWrite("compras");
  const canAdjustProfitMargin = canWrite("compras_margen");
  const canApprovePricing = canWrite("compras_doble_confirmacion");

  // Si el usuario no tiene el permiso compras_margen, no puede ver ni modificar márgenes ni precios de venta

  const [viewMode, setViewMode] = useState<"history" | "create" | "review">("history");
  const [reviewPurchaseTarget, setReviewPurchaseTarget] = useState<{
    purchase: Purchase;
    supplier: Supplier | null;
  } | null>(null);
  const [isSelectProductModalOpen, setIsSelectProductModalOpen] = useState(false);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [isSupplierModalOpen, setIsSupplierModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [newSupplierInitialName, setNewSupplierInitialName] = useState<string>("");
  const [newProductPrefill, setNewProductPrefill] = useState<{
    initialBarcode?: string | null;
    initialName?: string | null;
    initialValues?: Partial<ProductFormModalValues> | null;
  }>({});
  const [preferredSupplierId, setPreferredSupplierId] = useState<string>();
  const [reorderModalState, setReorderModalState] = useState<{
    open: boolean;
    supplierId?: string | null;
  }>({ open: false });
  const [pendingOrders, setPendingOrders] = useState<PurchaseOrder[]>([]);
  const [isPendingOrdersModalOpen, setIsPendingOrdersModalOpen] = useState(false);
  const [receiveOrderTarget, setReceiveOrderTarget] = useState<PurchaseOrder | null>(null);
  const [duplicateReview, setDuplicateReview] = useState<DuplicateReviewState | null>(null);
  const [returnToProductSelectAfterCreate, setReturnToProductSelectAfterCreate] = useState(false);
  const [returnModalTarget, setReturnModalTarget] = useState<{
    purchase: Purchase;
    supplier: Supplier | null;
  } | null>(null);
  const [pricingModalTarget, setPricingModalTarget] = useState<{
    purchase: Purchase;
    supplier: Supplier | null;
  } | null>(null);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [pendingHeaderValues, setPendingHeaderValues] = useState<PurchaseHeaderValues | null>(null);
  const [checkoutResetSignal, setCheckoutResetSignal] = useState(0);

  const {
    allProducts,
    barcodesByProductId,
    suppliers,
    purchases,
    bankAccounts,
    openCashSession,
    suppliersById,
    cart,
    summary,
    categoryOptions,
    subcategoryOptions,
    search,
    setSearch,
    isLoading,
    isBackgroundRefreshing,
    isSubmitting,
    feedback,
    clearFeedback,
    reload,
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
  } = usePurchasesModule(tenantId, user?.id ?? null);
  const toast = useToast();
  const [backgroundSavingProduct, setBackgroundSavingProduct] = useState<string | null>(null);

  const loadPendingOrders = useCallback(async () => {
    if (!tenantId) {
      setPendingOrders([]);
      return;
    }
    try {
      const orders = await purchaseOrdersService.getPendingByTenant(tenantId);
      setPendingOrders(orders);
    } catch {
      // ignore if table not migrated yet
    }
  }, [tenantId]);

  useEffect(() => {
    void loadPendingOrders();
  }, [loadPendingOrders]);

  const handleSavePurchaseOrder = async (payload: {
    supplierId: string;
    supplierName: string;
    items: PurchaseOrderItem[];
  }) => {
    if (!tenantId) return;
    const orderNumber = `PED-${Date.now().toString().slice(-6)}`;
    const created = await purchaseOrdersService.create(tenantId, {
      supplier_id: payload.supplierId,
      supplier_name_snapshot: payload.supplierName,
      order_number: orderNumber,
      status: "pending",
      items: payload.items,
      notes: null,
      created_by: user?.id ?? null,
    });
    setPendingOrders((prev) => [created, ...prev]);
    toast.success(`Pedido ${orderNumber} guardado para ${payload.supplierName}.`);
  };

  const handleReceiveOrderToCart = async (
    order: PurchaseOrder,
    receivedItems: Array<{ item: PurchaseOrderItem; receivedQuantity: number }>
  ) => {
    if (!tenantId) return;
    const productsById = new Map(allProducts.map((p) => [p.id, p]));
    let addedCount = 0;
    for (const { item, receivedQuantity } of receivedItems) {
      const product = productsById.get(item.product_id);
      if (product) {
        addProductToCart(product, receivedQuantity, item.estimated_unit_cost);
        addedCount += 1;
      }
    }
    await purchaseOrdersService.update(tenantId, order.id, { status: "received" });
    setPendingOrders((prev) => prev.filter((o) => o.id !== order.id));
    setPreferredSupplierId(order.supplier_id);
    setViewMode("create");
    toast.success(
      `Pedido ${order.order_number} cargado al carrito (${addedCount} productos). Completá los datos de la factura para confirmar.`
    );
  };

  const handleCancelPendingOrder = async (order: PurchaseOrder) => {
    if (!tenantId) return;
    await purchaseOrdersService.update(tenantId, order.id, { status: "cancelled" });
    setPendingOrders((prev) => prev.filter((o) => o.id !== order.id));
    toast.success(`Pedido ${order.order_number} anulado.`);
  };

  const historyRows = purchases.map((purchase) => ({
    purchase,
    supplier: suppliersById.get(purchase.supplier_id) ?? null,
  }));

  const handleProceedToPayment = (headerValues: PurchaseHeaderValues) => {
    if (!canWritePurchases) return;
    if (!cart.length) {
      alert("Debés agregar al menos un producto al carrito de compras antes de continuar al pago.");
      return;
    }
    const supplier = suppliersById.get(headerValues.supplierId);
    if (!supplier) {
      alert("Debes seleccionar un proveedor válido de la lista o crearlo antes de continuar al pago.");
      return;
    }
    setPendingHeaderValues(headerValues);
    setIsPaymentModalOpen(true);
  };

  const handleFinalPaymentConfirm = async (paymentValues: PurchasePaymentValues): Promise<void> => {
    if (!canWritePurchases || !pendingHeaderValues) return;
    clearFeedback();
    const purchase = await confirmPurchase(pendingHeaderValues, paymentValues);
    if (purchase) {
      setIsPaymentModalOpen(false);
      setPendingHeaderValues(null);
      setCheckoutResetSignal((prev) => prev + 1);
      setViewMode("history");
      setPreferredSupplierId(undefined);
    }
  };

  const handleEditSupplier = (supplier: Supplier) => {
    setEditingSupplier(supplier);
    setIsSupplierModalOpen(true);
  };

  const handleSupplierFormSubmit = async (values: SupplierFormValues) => {
    if (!canWritePurchases) return;
    if (editingSupplier) {
      const updated = await updateSupplier(editingSupplier.id, values);
      if (updated) {
        setPreferredSupplierId(updated.id);
        setIsSupplierModalOpen(false);
        setEditingSupplier(null);
      }
    } else {
      const created = await createSupplier(values);
      if (created) {
        setPreferredSupplierId(created.id);
        setIsSupplierModalOpen(false);
        setNewSupplierInitialName("");
      }
    }
  };

  const handleOpenCreateProduct = (query?: string, returnToSelect: boolean = false) => {
    const trimmed = query?.trim() ?? "";
    const isBarcodeLike = /^\d+$/.test(trimmed) || (trimmed.length >= 3 && /^[A-Z0-9_-]+$/i.test(trimmed));
    setNewProductPrefill({
      initialBarcode: isBarcodeLike ? trimmed : null,
      initialName: !isBarcodeLike && trimmed ? trimmed : null,
      initialValues: null,
    });
    setReturnToProductSelectAfterCreate(returnToSelect);
    setIsSelectProductModalOpen(false);
    setIsProductModalOpen(true);
  };

  const handleNewProductSubmit = async (values: ProductFormModalValues): Promise<void> => {
    if (!canWritePurchases) return;

    const matches = findPotentialDuplicateProducts(values);
    if (matches.length) {
      setIsProductModalOpen(false);
      setDuplicateReview({ values, matches });
      return;
    }

    const productName = values.nombre?.trim() || "Producto";

    // 1. Desbloquear de inmediato la interfaz y volver a la búsqueda para seguir agregando productos
    setIsProductModalOpen(false);
    setNewProductPrefill({});
    if (returnToProductSelectAfterCreate) {
      setSearch("");
      setIsSelectProductModalOpen(true);
    }
    setBackgroundSavingProduct(`Guardando "${productName}" en el catálogo...`);

    // 2. Guardar en segundo plano de forma no bloqueante
    void createProductAndAddToCart(values)
      .then((created) => {
        setBackgroundSavingProduct(null);
        if (created) {
          toast.success(`Producto "${created.name}" guardado en el inventario`);
        }
      })
      .catch((err) => {
        setBackgroundSavingProduct(null);
        toast.error(err instanceof Error ? err.message : "Error al crear el producto");
      });
  };

  const handleCreateDuplicateAnyway = async (): Promise<void> => {
    if (!duplicateReview) return;
    const values = duplicateReview.values;
    const productName = values.nombre?.trim() || "Producto";

    // 1. Desbloquear de inmediato la interfaz y volver a la búsqueda
    setDuplicateReview(null);
    setNewProductPrefill({});
    if (returnToProductSelectAfterCreate) {
      setSearch("");
      setIsSelectProductModalOpen(true);
    }
    setBackgroundSavingProduct(`Guardando "${productName}" en el catálogo...`);

    // 2. Guardar en segundo plano de forma no bloqueante
    void createProductAndAddToCart(values)
      .then((created) => {
        setBackgroundSavingProduct(null);
        if (created) {
          toast.success(`Producto "${created.name}" guardado en el inventario`);
        }
      })
      .catch((err) => {
        setBackgroundSavingProduct(null);
        toast.error(err instanceof Error ? err.message : "Error al crear el producto");
      });
  };

  const handleEditDuplicateReview = () => {
    if (!duplicateReview) return;
    setNewProductPrefill({
      initialBarcode: duplicateReview.values.codigoBarras || null,
      initialName: duplicateReview.values.nombre || null,
      initialValues: duplicateReview.values,
    });
    setDuplicateReview(null);
    setIsProductModalOpen(true);
  };

  if (!tenantId) {
    return (
      <PagePlaceholder
        title="Compras a proveedores"
        description="No hay un comercio activo"
      />
    );
  }

  if (!canReadPurchases) {
    return (
      <PagePlaceholder
        title="Compras a proveedores"
        description="No tenés permisos de lectura para este módulo"
      />
    );
  }

  return (
    <PagePlaceholder
      title="Compras a proveedores"
      description="Registro de compras con impacto en stock y caja diaria"
    >
      <div className="purchases-operational-page space-y-4 w-full max-w-full overflow-x-hidden">
        {backgroundSavingProduct && !isSelectProductModalOpen ? (
          <div className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50/90 px-3.5 py-2.5 text-xs font-semibold text-blue-800 shadow-xs animate-pulse dark:border-blue-800/80 dark:bg-blue-950/60 dark:text-blue-300">
            <span className="h-2 w-2 rounded-full bg-blue-500 animate-ping shrink-0" />
            <span>{backgroundSavingProduct}</span>
          </div>
        ) : null}
        {feedback ? (
          <div className={feedback.type === "success" ? "ui-success-state" : "ui-error-state"}>
            {feedback.message}
          </div>
        ) : null}

        {viewMode === "review" && reviewPurchaseTarget ? (
          /* ========================================================================= */
          /* VISTA: REVISIÓN, 2DA CONFIRMACIÓN O VER FACTURA COMPLETA                  */
          /* ========================================================================= */
          (() => {
            const livePurchase =
              purchases.find((p) => p.id === reviewPurchaseTarget.purchase.id) ??
              reviewPurchaseTarget.purchase;
            const isReadOnlyView =
              livePurchase.status !== "pending_pricing" || !canApprovePricing;

            return (
              <PurchasePricingReviewPanel
                purchase={livePurchase}
                supplier={reviewPurchaseTarget.supplier}
                usersById={usersById}
                disabled={isSubmitting}
                readOnly={isReadOnlyView}
                canUploadPhotos={canWritePurchases}
                onBack={() => {
                  setViewMode("history");
                  setReviewPurchaseTarget(null);
                }}
                onConfirmReview={confirmPurchaseReview}
                onUpdatePhotos={updatePurchasePhotos}
              />
            );
          })()
        ) : viewMode === "history" ? (
          /* ========================================================================= */
          /* VISTA: HISTORIAL DE COMPRAS                                              */
          /* ========================================================================= */
          <div className="space-y-4 w-full max-w-full overflow-x-hidden">
            <section className="workspace-toolbar workspace-toolbar--inline">
              <div className="workspace-meta">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-800 dark:text-slate-200">{purchases.length} compras registradas</span>
                  {isBackgroundRefreshing ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50 px-2 py-0.5 rounded-full border border-blue-200 dark:border-blue-800">
                      <RefreshCw className="h-3 w-3 animate-spin" />
                      Sincronizando en segundo plano...
                    </span>
                  ) : null}
                </div>
                <span className="text-slate-500 dark:text-slate-400">El historial se ordena desde la compra más reciente</span>
              </div>
              <div className="workspace-toolbar__actions">
                <button
                  type="button"
                  onClick={() => setIsPendingOrdersModalOpen(true)}
                  className="inline-flex items-center gap-2 rounded-2xl border border-slate-200/90 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition cursor-pointer"
                  disabled={isSubmitting}
                >
                  <Clock aria-hidden="true" className="h-4 w-4 text-amber-500" />
                  <span>Pedidos pendientes</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      pendingOrders.length > 0
                        ? "bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200"
                        : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                    }`}
                  >
                    {pendingOrders.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setReorderModalState({ open: true })}
                  className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-200/90 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition cursor-pointer"
                  disabled={isSubmitting || !canWritePurchases}
                >
                  <ClipboardList aria-hidden="true" className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  Armar pedido
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearFeedback();
                    setViewMode("create");
                  }}
                  className="ui-btn-primary"
                  disabled={isSubmitting || !canWritePurchases}
                >
                  <Plus aria-hidden="true" className="h-4 w-4" />
                  Nueva compra
                </button>
                <IconButton
                  icon={RefreshCw}
                  label="Recargar compras"
                  onClick={() => {
                    clearFeedback();
                    void reload(true);
                    void loadPendingOrders();
                  }}
                  loading={isLoading || isBackgroundRefreshing}
                  disabled={isSubmitting}
                />
              </div>
            </section>

            <section className="workspace-history space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Historial de compras</h2>
                <span className="ui-badge ui-badge--info">{purchases.length}</span>
              </div>
              {isLoading && purchases.length === 0 ? (
                <LoadingState
                  message="Cargando historial de compras a proveedores..."
                  description="Sincronizando comprobantes registrados, proveedores y costos..."
                />
              ) : (
                <PurchasesHistoryTable
                  rows={historyRows}
                  products={allProducts}
                  canWrite={canWritePurchases}
                  canApprovePricing={canApprovePricing}
                  disabled={isSubmitting}
                  onOpenReturnModal={(purchase, supplier) =>
                    setReturnModalTarget({ purchase, supplier })
                  }
                  onOpenPricingModal={(purchase, supplier) =>
                    setPricingModalTarget({ purchase, supplier })
                  }
                  onEnterReviewPurchase={(purchase, supplier) => {
                    setReviewPurchaseTarget({ purchase, supplier });
                    setViewMode("review");
                  }}
                  onUpdatePhotos={updatePurchasePhotos}
                  usersById={usersById}
                />
              )}
            </section>
          </div>
        ) : (
          /* ========================================================================= */
          /* VISTA: REGISTRAR NUEVA COMPRA (PANEL COMPLETO EN PANTALLA)                */
          /* ========================================================================= */
          <div className="space-y-3 w-full max-w-full overflow-x-hidden">
            {/* 1. Barra superior: Nueva Compra (minimalista) */}
            <section className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setViewMode("history")}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  title="Volver al historial de compras"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Volver</span>
                </button>
                <div className="h-4 w-px bg-slate-200 dark:bg-slate-800 shrink-0" />
                <h1 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  Nueva compra
                </h1>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() =>
                    setReorderModalState({
                      open: true,
                      supplierId: preferredSupplierId || null,
                    })
                  }
                  disabled={isSubmitting || suppliers.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 transition active:scale-95 disabled:opacity-50 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60 cursor-pointer"
                  title="Ver productos que comprás a un proveedor priorizados por falta de stock"
                >
                  <span>Sugerir pedido</span>
                </button>
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={clearCart}
                    disabled={isSubmitting || !canWritePurchases}
                    className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-100 transition active:scale-95 disabled:opacity-50 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-900/60"
                    title="Vaciar lista de productos"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Vaciar lista</span>
                  </button>
                )}
              </div>
            </section>

            {/* 2. Panel de Datos de Compra y Factura */}
            <PurchaseCheckoutPanel
              suppliers={suppliers}
              canWrite={canWritePurchases}
              disabled={isSubmitting}
              preferredSupplierId={preferredSupplierId}
              formId="purchase-checkout-form"
              resetSignal={checkoutResetSignal}
              vatPercent={purchaseVatPercent}
              onVatPercentChange={setPurchaseVatPercent}
              iibbPercent={purchaseIibbPercent}
              iibbAmount={purchaseIibbAmount}
              extraTaxAmount={purchaseExtraTaxAmount}
              onCreateSupplier={(initialName) => {
                setEditingSupplier(null);
                setNewSupplierInitialName(initialName?.trim() || "");
                setIsSupplierModalOpen(true);
              }}
              onEditSupplier={handleEditSupplier}
              onOpenReorderModal={(supplier) =>
                setReorderModalState({ open: true, supplierId: supplier.id })
              }
              onSubmit={handleProceedToPayment}
            />

            {/* 3. Panel de Productos de Compra y Resumen / Confirmación (con impuestos al final) */}
            <PurchaseCart
              items={cart}
              summary={summary}
              disabled={isSubmitting || isProductModalOpen || isSupplierModalOpen || isPaymentModalOpen}
              canWrite={canWritePurchases}
              canAdjustProfitMargin={canAdjustProfitMargin}
              formId="purchase-checkout-form"
              vatPercent={purchaseVatPercent}
              onVatPercentChange={setPurchaseVatPercent}
              iibbPercent={purchaseIibbPercent}
              onIibbPercentChange={setPurchaseIibbPercent}
              iibbAmount={purchaseIibbAmount}
              onIibbAmountChange={setPurchaseIibbAmount}
              extraTaxAmount={purchaseExtraTaxAmount}
              onExtraTaxAmountChange={setPurchaseExtraTaxAmount}
              onSetQuantity={setItemQuantity}
              onSetUnitCost={setItemUnitCost}
              onSetDiscountPercent={setItemDiscountPercent}
              onSetProfitPercent={setItemProfitPercent}
              onSetSalePrice={setItemSalePrice}
              onSetVatPercent={setItemVatPercent}
              onSetBonifiedQuantity={setItemBonifiedQuantity}
              onSetUpdateSalePrice={setItemUpdateSalePrice}
              onRemove={removeItem}
              products={allProducts}
              barcodesByProductId={barcodesByProductId}
              onAddProduct={(product, quantity) => {
                if (!canWritePurchases) return;
                addProductToCart(product, quantity);
              }}
              onBarcodeScan={addProductByBarcode}
              onOpenCreateProductModal={(initialCode) => handleOpenCreateProduct(initialCode, false)}
            />
          </div>
        )}
      </div>

      {/* Modal 1: Buscar / Escanear y Agregar Producto del Catálogo */}
      <PurchaseProductSelectModal
        open={isSelectProductModalOpen}
        products={allProducts}
        barcodesByProductId={barcodesByProductId}
        cart={cart}
        search={search}
        onSearchChange={setSearch}
        disabled={isSubmitting}
        canWrite={canWritePurchases}
        onAddProduct={(product, quantity, unitCost, vatPercent, bonifiedQty, discountPercent) => {
          if (!canWritePurchases) return;
          addProductToCart(product, quantity, unitCost, vatPercent, bonifiedQty, discountPercent);
        }}
        onBarcodeScan={addProductByBarcode}
        onCreateNewProduct={handleOpenCreateProduct}
        backgroundSavingText={backgroundSavingProduct}
        onClose={() => {
          setSearch("");
          setIsSelectProductModalOpen(false);
        }}
      />

      {/* Modal 2: Crear Nuevo Producto desde Cero */}
      {isProductModalOpen && (
        <ProductFormModal
          key={`purchase-product-create-${newProductPrefill.initialBarcode ?? newProductPrefill.initialName ?? "manual"}-${Date.now()}`}
          open={isProductModalOpen}
          mode="create"
          disabled={isSubmitting}
          categoryOptions={categoryOptions}
          subcategoryOptions={subcategoryOptions}
          initialBarcode={newProductPrefill.initialBarcode}
          initialName={newProductPrefill.initialName}
          initialValues={newProductPrefill.initialValues}
          onClose={() => {
            setIsProductModalOpen(false)
            setNewProductPrefill({});
            if (returnToProductSelectAfterCreate) {
              setIsSelectProductModalOpen(true);
            }
          }}
          onSubmit={handleNewProductSubmit}
        />
      )}

      {/* Modal 3: Crear Nuevo Proveedor */}
      {isSupplierModalOpen ? (
        <section className="fixed inset-0 z-[70] flex items-center justify-center bg-[var(--ui-overlay)] p-4">
          <div className="max-h-[calc(100vh-2rem)] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-panel dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-start justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  {editingSupplier ? "Editar proveedor" : "Nuevo proveedor"}
                </h2>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  {editingSupplier
                    ? "Actualizá el CUIT u otros datos fiscales del proveedor para esta compra."
                    : "Se guardará en Proveedores y quedará seleccionado en esta compra."}
                </p>
              </div>
              <IconButton
                icon={X}
                label="Cerrar formulario de proveedor"
                onClick={() => {
                  setIsSupplierModalOpen(false);
                  setEditingSupplier(null);
                  setNewSupplierInitialName("");
                }}
                disabled={isSubmitting}
              />
            </div>
            <SupplierForm
              mode={editingSupplier ? "edit" : "create"}
              supplier={editingSupplier ?? undefined}
              initialName={newSupplierInitialName}
              disabled={isSubmitting}
              onCancel={() => {
                setIsSupplierModalOpen(false);
                setEditingSupplier(null);
                setNewSupplierInitialName("");
              }}
              onSubmit={handleSupplierFormSubmit}
            />
          </div>
        </section>
      ) : null}

      {/* Modal 4: Revisión de duplicados */}
      {duplicateReview ? (
        <DuplicateProductReviewModal
          review={duplicateReview}
          disabled={isSubmitting}
          onUseExisting={(product) => {
            addProductToCart(product);
            setDuplicateReview(null);
            if (returnToProductSelectAfterCreate) {
              setSearch("");
              setIsSelectProductModalOpen(true);
            }
          }}
          onCreateAnyway={handleCreateDuplicateAnyway}
          onEditProduct={handleEditDuplicateReview}
          onClose={() => {
            setDuplicateReview(null);
            if (returnToProductSelectAfterCreate) {
              setIsSelectProductModalOpen(true);
            }
          }}
        />
      ) : null}

      {/* Modal 5: Devolución / Nota de Crédito */}
      {returnModalTarget ? (
        <PurchaseReturnModal
          open={Boolean(returnModalTarget)}
          purchase={returnModalTarget.purchase}
          supplier={returnModalTarget.supplier}
          disabled={isSubmitting}
          onClose={() => setReturnModalTarget(null)}
          onConfirmReturn={createPurchaseReturn}
        />
      ) : null}



      {/* Modal: Fijación de Precios de Venta (Doble Confirmación) */}
      {pricingModalTarget ? (
        <PurchasePricingConfirmationModal
          open={Boolean(pricingModalTarget)}
          purchase={pricingModalTarget.purchase}
          supplier={pricingModalTarget.supplier}
          disabled={isSubmitting}
          onClose={() => setPricingModalTarget(null)}
          onConfirmPricing={confirmPurchasePricing}
        />
      ) : null}
      {/* Modal 6: Pago de la compra */}
      <PurchasePaymentModal
        open={isPaymentModalOpen && Boolean(pendingHeaderValues)}
        total={summary.total}
        supplier={
          pendingHeaderValues ? suppliersById.get(pendingHeaderValues.supplierId) ?? null : null
        }
        documentType={pendingHeaderValues?.documentType || "FACTURA_A"}
        documentNumber={pendingHeaderValues?.documentNumber || ""}
        bankAccounts={bankAccounts}
        openCashSession={openCashSession}
        isSubmitting={isSubmitting}
        errorMessage={feedback?.type === "error" ? feedback.message : null}
        onClose={() => setIsPaymentModalOpen(false)}
        onConfirm={handleFinalPaymentConfirm}
      />

      {/* Modal 7: Asistente minimalista de Pedido / Reposición por Proveedor */}
      <SupplierReorderModal
        open={reorderModalState.open}
        tenantId={tenantId}
        suppliers={suppliers}
        initialSupplierId={reorderModalState.supplierId}
        products={allProducts}
        pendingOrders={pendingOrders}
        canWrite={canWritePurchases}
        onClose={() => setReorderModalState({ open: false })}
        onSaveOrder={handleSavePurchaseOrder}
      />

      {/* Modal 8: Lista de pedidos pendientes */}
      <PendingPurchaseOrdersModal
        open={isPendingOrdersModalOpen}
        orders={pendingOrders}
        onClose={() => setIsPendingOrdersModalOpen(false)}
        onSelectOrder={(order) => setReceiveOrderTarget(order)}
      />

      {/* Modal 9: Controlar y recibir pedido guardado */}
      <PurchaseOrderReceiveModal
        open={Boolean(receiveOrderTarget)}
        order={receiveOrderTarget}
        canWrite={canWritePurchases}
        onClose={() => setReceiveOrderTarget(null)}
        onReceiveToCart={handleReceiveOrderToCart}
        onCancelOrder={handleCancelPendingOrder}
      />
    </PagePlaceholder>
  );
};



