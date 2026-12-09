import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import {
  Calendar,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Maximize2,
  Pencil,
  Plus,
  Search,
  StickyNote,
  Trash2,
  Upload,
  User,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Supplier } from "@/types/entities";
import {
  purchaseHeaderSchema,
  type PurchaseHeaderValues,
} from "@/modules/compras/schemas/purchase-checkout.schema";
import {
  optimizeAndUploadInvoicePhoto,
  parseInvoicePhotos,
  serializeInvoicePhotos,
} from "@/modules/compras/utils/invoice-photos";
import { cn } from "@/utils/cn";

interface PurchaseCheckoutPanelProps {
  suppliers: Supplier[];
  canWrite: boolean;
  disabled?: boolean;
  preferredSupplierId?: string;
  formId?: string;
  resetSignal?: number;
  vatPercent: number;
  onVatPercentChange: (vat: number) => void;
  iibbPercent: number;
  iibbAmount: number;
  extraTaxAmount?: number;
  onCreateSupplier: (initialName?: string) => void;
  onEditSupplier?: (supplier: Supplier) => void;
  onOpenReorderModal?: (supplier: Supplier) => void;
  onSubmit: (values: PurchaseHeaderValues) => Promise<boolean | void> | boolean | void;
}

const getTodayDate = () => new Date().toISOString().split("T")[0];

export const PurchaseCheckoutPanel = ({
  suppliers,
  canWrite,
  disabled,
  preferredSupplierId,
  formId = "purchase-checkout-form",
  resetSignal,
  vatPercent,
  onVatPercentChange,
  iibbPercent,
  iibbAmount,
  extraTaxAmount = 0,
  onCreateSupplier,
  onEditSupplier,
  onOpenReorderModal,
  onSubmit,
}: PurchaseCheckoutPanelProps) => {
  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<PurchaseHeaderValues>({
    resolver: zodResolver(purchaseHeaderSchema),
    shouldUnregister: false,
    defaultValues: {
      supplierId: "",
      documentType: "FACTURA_A",
      documentNumber: "",
      issueDate: getTodayDate(),
      vatPercent: vatPercent ?? 0,
      iibbPercent: iibbPercent ?? 0,
      iibbAmount: iibbAmount ?? 0,
      extraTaxAmount: extraTaxAmount ?? 0,
      notes: "",
      invoicePhotoUrl: "",
    },
  });

  const selectedSupplierId = watch("supplierId");
  const selectedDocumentType = watch("documentType");
  const invoicePhotoUrl = watch("invoicePhotoUrl");
  const [supplierSearchText, setSupplierSearchText] = useState("");
  const [isSupplierDropdownOpen, setIsSupplierDropdownOpen] = useState(false);
  const [selectedSupplierIndex, setSelectedSupplierIndex] = useState(0);
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const currentPhotos = useMemo(
    () => parseInvoicePhotos(invoicePhotoUrl),
    [invoicePhotoUrl]
  );
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const supplierBoxRef = useRef<HTMLDivElement>(null);
  const supplierInputRef = useRef<HTMLInputElement>(null);
  const supplierItemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Auto-scroll del proveedor seleccionado con flechitas
  useEffect(() => {
    if (isSupplierDropdownOpen && supplierItemRefs.current[selectedSupplierIndex]) {
      supplierItemRefs.current[selectedSupplierIndex]?.scrollIntoView({
        block: "nearest",
        behavior: "smooth",
      });
    }
  }, [isSupplierDropdownOpen, selectedSupplierIndex]);

  useEffect(() => {
    setSelectedSupplierIndex(0);
  }, [supplierSearchText]);

  // Encontrar el proveedor actualmente seleccionado en la lista real
  const currentSelectedSupplier = useMemo(
    () => suppliers.find((s) => s.id === selectedSupplierId) ?? null,
    [suppliers, selectedSupplierId]
  );

  // Sincronizar texto de búsqueda cuando cambia el proveedor
  useEffect(() => {
    if (currentSelectedSupplier) {
      setSupplierSearchText(currentSelectedSupplier.name);
    } else if (!selectedSupplierId) {
      setSupplierSearchText("");
    }
  }, [currentSelectedSupplier, selectedSupplierId]);

  useEffect(() => {
    if (preferredSupplierId) {
      setValue("supplierId", preferredSupplierId, { shouldValidate: true });
      const supplier = suppliers.find((s) => s.id === preferredSupplierId);
      if (supplier) {
        setSupplierSearchText(supplier.name);
      }
      setIsSupplierDropdownOpen(false);
    }
  }, [preferredSupplierId, setValue, suppliers]);

  // Click outside para cerrar dropdown de proveedores
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (supplierBoxRef.current && !supplierBoxRef.current.contains(event.target as Node)) {
        setIsSupplierDropdownOpen(false);
        if (currentSelectedSupplier) {
          setSupplierSearchText(currentSelectedSupplier.name);
        } else {
          setSupplierSearchText("");
        }
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [currentSelectedSupplier]);

  // Filtrado reactivo de proveedores
  const filteredSuppliers = useMemo(() => {
    const q = supplierSearchText.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.code && s.code.toLowerCase().includes(q)) ||
        (s.tax_id && s.tax_id.includes(q))
    );
  }, [suppliers, supplierSearchText]);

  // Sugerencia automática de IVA al cambiar tipo de comprobante (sólo reacciona a cambio de tipo, no a edición de porcentaje)
  const prevDocTypeRef = useRef<string>(selectedDocumentType);

  useEffect(() => {
    if (prevDocTypeRef.current !== selectedDocumentType) {
      prevDocTypeRef.current = selectedDocumentType;
      if (
        selectedDocumentType === "FACTURA_C" ||
        selectedDocumentType === "REMITO" ||
        selectedDocumentType === "PRESUPUESTO" ||
        selectedDocumentType === "NOTA_CREDITO_C"
      ) {
        setValue("vatPercent", 0);
        onVatPercentChange(0);
      }
    }
  }, [selectedDocumentType, setValue, onVatPercentChange]);

  const handleSelectSupplier = (supplier: Supplier) => {
    setValue("supplierId", supplier.id, { shouldValidate: true });
    setSupplierSearchText(supplier.name);
    setIsSupplierDropdownOpen(false);
  };

  const handleClearSupplier = () => {
    setValue("supplierId", "", { shouldValidate: true });
    setSupplierSearchText("");
    setIsSupplierDropdownOpen(true);
    setSelectedSupplierIndex(0);
    window.setTimeout(() => {
      supplierInputRef.current?.focus();
    }, 50);
  };

  const handleSupplierInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!isSupplierDropdownOpen && filteredSuppliers.length > 0) {
        setIsSupplierDropdownOpen(true);
      }
      setSelectedSupplierIndex((prev) =>
        prev < filteredSuppliers.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedSupplierIndex((prev) =>
        prev > 0 ? prev - 1 : Math.max(0, filteredSuppliers.length - 1)
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filteredSuppliers.length > 0) {
        const target = filteredSuppliers[selectedSupplierIndex] ?? filteredSuppliers[0];
        handleSelectSupplier(target);
      } else if (supplierSearchText.trim()) {
        setIsSupplierDropdownOpen(false);
        onCreateSupplier(supplierSearchText.trim());
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setIsSupplierDropdownOpen(false);
    }
  };

  // Auto-link si el usuario tipea el nombre exacto de un proveedor existente
  const handleSearchChange = (text: string) => {
    setSupplierSearchText(text);
    setIsSupplierDropdownOpen(true);

    if (!text.trim()) {
      setValue("supplierId", "", { shouldValidate: true });
      return;
    }

    const exactMatch = suppliers.find(
      (s) => s.name.trim().toLowerCase() === text.trim().toLowerCase()
    );
    if (exactMatch) {
      setValue("supplierId", exactMatch.id, { shouldValidate: true });
    } else if (selectedSupplierId && text.trim() !== currentSelectedSupplier?.name.trim()) {
      // Si el texto ya no coincide con el seleccionado, desvincular el ID anterior para evitar enviar datos incorrectos
      setValue("supplierId", "", { shouldValidate: true });
    }
  };

  const handlePhotoCapture = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    try {
      setIsProcessingPhoto(true);
      const newCompressedUrls: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const uploadedUrl = await optimizeAndUploadInvoicePhoto(file);
        newCompressedUrls.push(uploadedUrl);
      }
      const existing = parseInvoicePhotos(invoicePhotoUrl);
      const combined = [...existing, ...newCompressedUrls];
      setValue("invoicePhotoUrl", serializeInvoicePhotos(combined) || "", {
        shouldDirty: true,
        shouldTouch: true,
      });
    } catch (err) {
      console.error("Error al procesar foto de la factura:", err);
      alert("No se pudo procesar la fotografía. Por favor intenta de nuevo.");
    } finally {
      setIsProcessingPhoto(false);
      event.target.value = "";
    }
  };

  const handleRemovePhoto = (indexToRemove: number) => {
    const existing = parseInvoicePhotos(invoicePhotoUrl);
    const updated = existing.filter((_, idx) => idx !== indexToRemove);
    setValue("invoicePhotoUrl", serializeInvoicePhotos(updated) || "", { shouldDirty: true });
    if (lightboxIndex !== null) {
      if (updated.length === 0) {
        setLightboxIndex(null);
      } else if (lightboxIndex >= updated.length) {
        setLightboxIndex(updated.length - 1);
      }
    }
  };

  useEffect(() => {
    if (resetSignal) {
      reset({
        supplierId: "",
        documentType: "FACTURA_A",
        documentNumber: "",
        issueDate: getTodayDate(),
        vatPercent: 0,
        iibbPercent: 0,
        iibbAmount: 0,
        extraTaxAmount: 0,
        notes: "",
        invoicePhotoUrl: "",
      });
      setSupplierSearchText("");
      onVatPercentChange(0);
    }
  }, [resetSignal, reset, onVatPercentChange]);

  const submit = async (values: PurchaseHeaderValues) => {
    // Validación estricta final de proveedor
    if (!values.supplierId || !suppliers.some((s) => s.id === values.supplierId)) {
      alert("Debes seleccionar un proveedor válido de la lista o crearlo antes de continuar.");
      return;
    }
    await onSubmit({
      ...values,
      vatPercent,
      iibbPercent,
      iibbAmount,
      extraTaxAmount,
    });
  };

  return (
    <section className="rounded-2xl sm:rounded-3xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-800 dark:text-slate-100">
          <FileText className="h-4 w-4 text-brand-600 dark:text-brand-400" />
          Datos de la compra y factura
        </h2>
        <span className="text-[11px] text-slate-400 dark:text-slate-500">
          Proveedor, comprobante y fecha de emisión
        </span>
      </div>

      <form id={formId} autoComplete="off" onSubmit={handleSubmit(submit)} className="space-y-3.5">
        {/* Input oculto para que react-hook-form valide supplierId */}
        <input type="hidden" {...register("supplierId")} />
        <input type="hidden" {...register("vatPercent", { valueAsNumber: true })} />
        <input type="hidden" {...register("iibbPercent", { valueAsNumber: true })} />
        <input type="hidden" {...register("iibbAmount", { valueAsNumber: true })} />
        <input type="hidden" {...register("extraTaxAmount", { valueAsNumber: true })} />
        <input type="hidden" {...register("invoicePhotoUrl")} />

        {/* Grid principal de datos */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {/* Proveedor con Selector Inteligente y Touch-friendly */}
          <div className="relative sm:col-span-2 lg:col-span-2" ref={supplierBoxRef}>
            <div className="mb-1 flex items-center justify-between">
              <label className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                <User className="h-3 w-3 text-slate-400" />
                Proveedor *
              </label>
              <button
                type="button"
                className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-brand-600 hover:text-brand-700 hover:underline dark:text-brand-400 dark:hover:text-brand-300"
                onClick={() => onCreateSupplier(supplierSearchText.trim())}
                disabled={disabled || !canWrite}
              >
                <Plus className="h-3 w-3" />
                Nuevo
              </button>
            </div>

            {/* Si ya hay un proveedor seleccionado, mostrar tarjeta de confirmación visual */}
            {currentSelectedSupplier ? (
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-xl border border-emerald-300 bg-emerald-50/90 p-3 dark:border-emerald-800 dark:bg-emerald-950/40">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                    <Check className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-emerald-950 dark:text-emerald-200 truncate">
                      {currentSelectedSupplier.name}
                    </p>
                    {currentSelectedSupplier.tax_id ? (
                      <p className="text-[10px] text-emerald-700 dark:text-emerald-400">
                        CUIT: {currentSelectedSupplier.tax_id}
                      </p>
                    ) : (
                      <p className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                        ⚠️ Sin CUIT cargado
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 flex-wrap pl-8 sm:pl-0">
                  {onOpenReorderModal ? (
                    <button
                      type="button"
                      onClick={() => onOpenReorderModal(currentSelectedSupplier)}
                      disabled={disabled || !canWrite}
                      className="inline-flex items-center gap-1 rounded-xl border border-blue-300 bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-blue-700 hover:bg-blue-100 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60 shadow-2xs transition cursor-pointer"
                      title="Ver productos habituales de este proveedor priorizados por falta de stock"
                    >
                      <span>Sugerir pedido</span>
                    </button>
                  ) : null}
                  {onEditSupplier ? (
                    <button
                      type="button"
                      onClick={() => onEditSupplier(currentSelectedSupplier)}
                      disabled={disabled || !canWrite}
                      className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-slate-800 shadow-2xs transition"
                      title="Editar proveedor para asignarle CUIT u otros datos fiscales"
                    >
                      <Pencil className="h-3 w-3" />
                      <span>Editar</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={handleClearSupplier}
                    disabled={disabled || !canWrite}
                    className="shrink-0 rounded-xl px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/60 transition"
                  >
                    Cambiar
                  </button>
                </div>
              </div>
            ) : (
              <div className="relative">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-2.5 text-slate-400">
                  <Search className="h-3.5 w-3.5" />
                </div>
                <input
                  ref={supplierInputRef}
                  type="text"
                  autoComplete="off"
                  placeholder="Toca para buscar o elegir proveedor (↑↓ y Enter)..."
                  value={supplierSearchText}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  onFocus={() => setIsSupplierDropdownOpen(true)}
                  onKeyDown={handleSupplierInputKeyDown}
                  disabled={disabled || !canWrite}
                  className={`w-full rounded-xl border py-2.5 pl-8 pr-10 text-xs font-medium transition focus:outline-none focus:ring-1 ${
                    errors.supplierId
                      ? "border-red-400 bg-red-50/30 text-slate-800 dark:border-red-500 dark:bg-red-950/20 dark:text-slate-100"
                      : "border-slate-300 bg-white text-slate-800 focus:border-brand-500 focus:ring-brand-500 dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-100 dark:placeholder-slate-500 dark:focus:border-brand-400"
                  }`}
                />

                <div className="absolute inset-y-0 right-0 flex items-center pr-1.5">
                  <button
                    type="button"
                    onClick={() => setIsSupplierDropdownOpen((prev) => !prev)}
                    disabled={disabled || !canWrite}
                    className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <ChevronDown className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Menú desplegable con coincidencias en tiempo real optimizado para móvil */}
            {isSupplierDropdownOpen && !currentSelectedSupplier && (
              <div className="absolute z-50 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                {filteredSuppliers.length === 0 ? (
                  <div className="p-3 text-center">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      No se encontró ningún proveedor con "{supplierSearchText}"
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setIsSupplierDropdownOpen(false);
                        onCreateSupplier(supplierSearchText.trim());
                      }}
                      className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-brand-600 px-3 py-2 text-xs font-bold text-white shadow-sm hover:bg-brand-700 dark:bg-brand-500"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Crear y asociar este proveedor
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                      <span>Proveedores ({filteredSuppliers.length})</span>
                      <span className="font-normal text-slate-500">Usa ↑↓ y Enter para elegir</span>
                    </div>
                    {filteredSuppliers.map((supplier, index) => {
                      const isHighlighted = index === selectedSupplierIndex;
                      return (
                        <button
                          key={supplier.id}
                          ref={(el) => {
                            supplierItemRefs.current[index] = el;
                          }}
                          type="button"
                          onClick={() => handleSelectSupplier(supplier)}
                          onMouseEnter={() => setSelectedSupplierIndex(index)}
                          className={cn(
                            "flex min-h-[44px] w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition cursor-pointer border-l-4",
                            isHighlighted
                              ? "bg-blue-100/90 dark:bg-slate-800 text-slate-900 dark:text-white border-blue-600 dark:border-blue-400 ring-2 ring-blue-500/25"
                              : "border-transparent text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                          )}
                        >
                          <div className="min-w-0 flex-1 truncate">
                            <p className={cn("font-semibold", isHighlighted ? "text-blue-950 dark:text-white font-bold" : "text-slate-900 dark:text-slate-100")}>
                              {supplier.name}
                            </p>
                            <p className="text-[10px] text-slate-400 dark:text-slate-400">
                              {supplier.tax_id ? `CUIT: ${supplier.tax_id}` : "Sin CUIT"}
                              {supplier.code ? ` • Cód: ${supplier.code}` : ""}
                            </p>
                          </div>
                          <span className={cn(
                            "shrink-0 rounded px-2 py-1 text-[10px] font-bold",
                            isHighlighted ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                          )}>
                            Elegir
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {errors.supplierId && !currentSelectedSupplier ? (
              <p className="mt-1 text-[11px] font-medium text-red-600 dark:text-red-400">
                ⚠️ {errors.supplierId.message}
              </p>
            ) : null}
          </div>

          {/* Tipo de Comprobante */}
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Comprobante
            </label>
            <select
              {...register("documentType")}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2.5 text-xs font-medium text-slate-800 transition focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-100 dark:focus:border-brand-400"
              disabled={disabled || !canWrite}
            >
              <option value="FACTURA_A">Factura A</option>
              <option value="FACTURA_B">Factura B</option>
              <option value="FACTURA_C">Factura C (Monotributo)</option>
              <option value="NOTA_CREDITO_A">Nota de Crédito A</option>
              <option value="NOTA_CREDITO_B">Nota de Crédito B</option>
              <option value="NOTA_CREDITO_C">Nota de Crédito C</option>
              <option value="REMITO">Remito</option>
              <option value="TICKET">Ticket</option>
              <option value="PRESUPUESTO">Presupuesto</option>
              <option value="OTRO">Otro</option>
            </select>
          </div>

          {/* Nº Comprobante */}
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Nº Comprobante
            </label>
            <input
              type="text"
              placeholder="0001-00012345"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              data-lpignore="true"
              {...register("documentNumber")}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 transition focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-100 dark:placeholder-slate-500 dark:focus:border-brand-400"
              disabled={disabled || !canWrite}
            />
          </div>

          {/* Fecha Emisión */}
          <div>
            <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              <Calendar className="h-3 w-3 text-slate-400" />
              Fecha
            </label>
            <input
              type="date"
              {...register("issueDate")}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-slate-800 transition focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-100 dark:focus:border-brand-400"
              disabled={disabled || !canWrite}
            />
          </div>
        </div>



        {/* Fila: Observaciones */}
        <div>
          <label className="mb-1 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            <StickyNote className="h-3 w-3 text-slate-400" />
            Observaciones / Notas de la factura (Opcional)
          </label>
          <input
            type="text"
            placeholder="Notas sobre remito, vencimiento o entrega..."
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            data-lpignore="true"
            {...register("notes")}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800 transition focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500 dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-100 dark:placeholder-slate-500 dark:focus:border-brand-400"
            disabled={disabled || !canWrite}
          />
          {errors.notes ? (
            <p className="mt-0.5 text-[11px] text-red-600 dark:text-red-400">{errors.notes.message}</p>
          ) : null}
        </div>

        {/* Fila: Fotografía(s) de la factura física */}
        <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <Camera className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
              <span>Fotos de la factura física</span>
              <span className="text-[10px] font-normal text-slate-400 dark:text-slate-500">
                (Opcional - admite varias páginas)
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                disabled={disabled || !canWrite || isProcessingPhoto}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 transition active:scale-95 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                title="Sacar foto con la cámara (agrega página)"
              >
                <Camera className="h-3.5 w-3.5 text-brand-600 dark:text-brand-400" />
                <span>{isProcessingPhoto ? "Cargando..." : currentPhotos.length > 0 ? "+ Cámara" : "Cámara"}</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={disabled || !canWrite || isProcessingPhoto}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50 transition active:scale-95 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                title="Adjuntar una o varias imágenes de la factura"
              >
                <Upload className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                <span>{currentPhotos.length > 0 ? "+ Subir más" : "Subir"}</span>
              </button>
            </div>
          </div>

          {/* Inputs de archivo ocultos */}
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={handlePhotoCapture}
            disabled={disabled || !canWrite || isProcessingPhoto}
          />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={handlePhotoCapture}
            disabled={disabled || !canWrite || isProcessingPhoto}
          />

          {currentPhotos.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-800">
              {currentPhotos.map((photoUrl, idx) => (
                <div
                  key={idx}
                  className="group relative flex items-center gap-1 rounded-lg border border-slate-300 bg-white p-1 shadow-xs dark:border-slate-700 dark:bg-slate-800"
                >
                  <button
                    type="button"
                    onClick={() => setLightboxIndex(idx)}
                    className="relative h-10 w-10 overflow-hidden rounded border border-slate-200 bg-slate-100 hover:ring-2 hover:ring-brand-500 transition dark:border-slate-600 dark:bg-slate-900"
                    title={`Página ${idx + 1} - Toca para ampliar`}
                  >
                    <img
                      src={photoUrl}
                      alt={`Factura página ${idx + 1}`}
                      className="h-full w-full object-cover transition-transform group-hover:scale-105"
                    />
                    <span className="absolute bottom-0 left-0 right-0 bg-black/60 text-center text-[9px] font-bold text-white leading-tight">
                      #{idx + 1}
                    </span>
                  </button>
                  <div className="flex flex-col gap-0.5">
                    <button
                      type="button"
                      onClick={() => setLightboxIndex(idx)}
                      className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-700"
                      title="Ver ampliada"
                    >
                      <Maximize2 className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemovePhoto(idx)}
                      disabled={disabled || !canWrite || isProcessingPhoto}
                      className="rounded p-0.5 text-red-500 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/60"
                      title={`Quitar página #${idx + 1}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
              <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 ml-1">
                <Check className="inline h-3.5 w-3.5" /> {currentPhotos.length} {currentPhotos.length === 1 ? "foto cargada" : "fotos/páginas cargadas"}
              </span>
            </div>
          )}
        </div>
      </form>

      {/* Lightbox / Visor de foto ampliada con soporte multipágina */}
      {lightboxIndex !== null && currentPhotos[lightboxIndex] && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 sm:p-6 animate-fadeIn"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="relative flex max-h-[92vh] max-w-4xl flex-col items-center justify-center overflow-hidden rounded-2xl bg-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex w-full items-center justify-between border-b border-slate-800 px-4 py-2 text-white">
              <div className="flex items-center gap-2">
                <Camera className="h-4 w-4 text-brand-400" />
                <span className="text-xs font-bold">
                  Fotografía de factura {currentPhotos.length > 1 ? `(Página ${lightboxIndex + 1} de ${currentPhotos.length})` : ""}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLightboxIndex(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
                title="Cerrar visor"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="relative flex max-h-[calc(92vh-7rem)] w-full items-center justify-center overflow-auto p-2">
              <img
                src={currentPhotos[lightboxIndex]}
                alt={`Factura página ${lightboxIndex + 1}`}
                className="max-h-[75vh] w-auto max-w-full rounded-lg object-contain shadow-md"
              />

              {currentPhotos.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLightboxIndex((prev) => (prev! > 0 ? prev! - 1 : currentPhotos.length - 1));
                    }}
                    className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-black/60 p-2 text-white hover:bg-black/90 shadow-lg"
                    title="Página anterior"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLightboxIndex((prev) => (prev! < currentPhotos.length - 1 ? prev! + 1 : 0));
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-black/60 p-2 text-white hover:bg-black/90 shadow-lg"
                    title="Página siguiente"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </>
              )}
            </div>

            {currentPhotos.length > 1 && (
              <div className="flex items-center justify-center gap-2 border-t border-slate-800 p-2 w-full bg-slate-950/70 overflow-x-auto">
                {currentPhotos.map((photo, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setLightboxIndex(idx)}
                    className={`relative h-11 w-11 shrink-0 overflow-hidden rounded border transition ${
                      lightboxIndex === idx
                        ? "border-brand-500 ring-2 ring-brand-500 scale-105"
                        : "border-slate-700 opacity-60 hover:opacity-100"
                    }`}
                  >
                    <img src={photo} alt="" className="h-full w-full object-cover" />
                    <span className="absolute bottom-0 inset-x-0 bg-black/70 text-[9px] font-bold text-white text-center">
                      #{idx + 1}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
