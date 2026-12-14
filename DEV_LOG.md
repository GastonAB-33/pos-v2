# DEV_LOG - Bitácora de Desarrollo y Memoria de Contexto

Este documento es la **fuente única de verdad y memoria compartida** entre diferentes computadoras, ramas y sesiones de desarrollo asistido por IA (Antigravity / Cursor / Codex / desarrolladores humanos).

> [!IMPORTANT]
> **REGLA OBLIGATORIA (AGENTS.md):**
> Cada vez que se realice un cambio, fix, nueva funcionalidad, migración o ajuste en cualquier parte del sistema, **es obligatorio registrar la entrada correspondiente en este archivo** antes de finalizar la tarea o realizar el commit.

---

## 🏛️ Estructura del Proyecto (Monorepo)
* **`src/`**: Sistema POS V2 (Punto de Venta, Cajas, Cuentas Corrientes, Compras, Stock, Clientes, Proveedores, etc.). React 18 + Vite + Tailwind + Zustand.
* **`crm-admin/`**: Panel Administrativo y CRM SaaS (Gestión de comercios, suscripciones, trials, métricas globales).
* **`landing/`**: Landing page pública aislada (Captación de leads, calculadora de planes, checkout y prueba gratis).
* **`supabase/`**: Edge Functions (`onboard-trial`, `arca-billing`, `mercadopago-checkout`, admin user management).

---

## 📋 Registro Histórico de Cambios

### [2026-12-14] - Blindaje de Configuración, Caché IndexedDB de Catálogo y Resiliencia Offline
* **Zona:** `src/services/settings.service.ts`, `src/features/products/store/products.store.ts`, `src/modules/pos/hooks/usePosSale.ts`, `src/services/base/tenant-crud.service.ts`
* **Objetivo:** Evitar pérdida/reinicio de configuración y desincronización o pérdida de productos/precios ante cortes abruptos de internet o energía eléctrica.
* **Cambios:**
  * `settings.service.ts`: respaldo completo en `localStorage` (`pos-v2-settings-backup-${tenantId}`), lectura sin sobrescritura de fábrica ante errores de red y bloqueo de `updateByTenant` si falla la lectura desde el servidor.
  * `products.store.ts`: migración de la caché del catálogo de `localStorage` (límite 5 MB) a IndexedDB (`pos-v2-catalog-cache`) para soportar catálogos grandes sin `QuotaExceededError`.
  * `usePosSale.ts`: protección de `savePosSnapshot` para no sobrescribir el snapshot offline bueno con catálogo vacío o settings por defecto cuando falla la red, y lectura prioritaria de `settingsService.getCachedBackup(tenantId)` en `applyOfflineSnapshot` para conservar `allow_negative_stock` y la configuración online al operar offline.
  * `tenant-crud.service.ts`: `queryPaginated` ahora propaga el error de red tras agotar reintentos en lugar de caer silenciosamente a `mockDb`.

### [2026-12-08] - Edición Rápida de Productos y Responsive Móvil en Precios Actualizados
* **Zona:** `src/components/layout/PriceUpdateAlertsModal.tsx`, `src/components/layout/Topbar.tsx`
* **Objetivo:** Permitir editar datos o foto de un producto directamente desde el modal de **Precios Actualizados**, quitar el mensaje informativo del encabezado para ganar espacio y eliminar el scroll lateral en móviles.
* **Cambios:** Se quitó el subtítulo del header, se aplicó `overflow-x-hidden` + `min-w-0` + `truncate` en códigos largos, y se sumó el botón lápiz (`Pencil`) conectado a `ProductFormModal`.

### [2026-12-08] - Desglose de Billetes de Apertura y Cierre en Detalle de Caja
* **Zona:** `src/modules/caja/pages/CajaPage.tsx`
* **Objetivo:** Evitar que el desglose de billetes salga cortado en el modal de Detalle de Caja y mostrar tanto el monto de apertura como su conteo de billetes junto al cierre.
* **Cambios:** Se agregó el KPI **Apertura** en la franja superior del detalle y se reemplazó el popover flotante cortado por un modal centrado comparativo (**Apertura de Caja** vs **Cierre de Caja**) con ambos conteos por denominación, monedas y observaciones.

### [2026-12-06] - Optimización de Carga y Egress en Caja Diaria, Compras y Egreso POS
* **Zona:** `src/modules/caja/store/cash.store.ts`, `src/modules/caja/hooks/useCashModule.ts`, `src/modules/caja/components/ManualCashMovementModal.tsx`, `src/modules/compras/store/purchases.store.ts`
* **Objetivo:** Acelerar la apertura de Caja Diaria, Compras a Proveedores y el modal de Egreso en el POS para comercios con alto historial acumulado.
* **Cambios:**
  * `cash.store.ts` y `useCashModule.ts`: carga inicial reducida de 60 sesiones completas a 20 sesiones (movimientos de sesiones abiertas + últimas 6, y ventas/pagos/facturas de sesiones abiertas + últimas 2), con carga bajo demanda `ensureSessionDetails()` al abrir sesiones anteriores.
  * `ManualCashMovementModal.tsx`: desacoplado de `useCashModule` para abrir en ~100ms consultando únicamente sesión abierta, medios de pago, bancos y settings (o leyendo de memoria si `useCashStore` ya está cargado).
  * `purchases.store.ts`: carga inicial ajustada de 100 a 35 compras recientes (~65% menos `purchase_items`).

### [2026-12-05] - Buscador y Lista Completa de Proveedores en Armar Pedido
* **Zona:** `src/modules/compras/components/SupplierReorderModal.tsx`
* **Objetivo:** Reemplazar el `<select>` simple de proveedores en "Armar pedido" por un buscador interactivo que también permita desplegar y recorrer la lista completa de todos los proveedores.
* **Cambios:**
  * Se implementó un combobox buscable con filtro en vivo por nombre, CUIT o teléfono, ordenamiento alfabético, botón de despliegue para ver todos los proveedores (`ChevronDown`), botón para limpiar (`X`), navegación por teclado (`ArrowUp`/`ArrowDown`/`Enter`/`Escape`) y cierre al hacer clic fuera.

### [2026-12-05] - Corrección de Cálculo de Efectivo en Caja Diaria y Cobros de Cta. Cte.
* **Zona:** `src/modules/caja/hooks/useCashModule.ts`, `src/modules/clientes/hooks/useCurrentAccount.ts`
* **Objetivo:** Evitar desbalances en el arqueo de solo efectivo (`cash_only`) por egresos no-efectivo, devoluciones/ajustes de compras y cobros de cuenta corriente no-efectivo.
* **Cambios:**
  * En `useCashModule.ts`, se incorporaron `NON_CASH_REFERENCE_TYPES` (`transfer`, `card_debit`, `card_credit`, `mercado_pago`, `cheque`, `current_account`, `cash_general`) para no descontar de `cashExpenses`/`adjustments` egresos electrónicos o externos, y `CASH_INCOME_REFERENCE_TYPES` (sumando `purchase_refund` y `purchase_payment_adjustment`) para contabilizar ingresos reales al cajón físico.
  * En `useCurrentAccount.ts`, se reemplazó el fallback `affects_cash !== false || !values.bank_account_id` por `isCashMethod` explícito (`cash` / `efectivo` / `affects_cash === true`), evitando registrar en `cash_movements` cobros de cuenta corriente por medios electrónicos sin cuenta bancaria.
* **Próximos pasos:** Revisar en `la25` si los faltantes recurrentes en turnos puntuales provienen de pagos a proveedores cargados como **Efectivo Directo** en lugar de **Caja Diaria** o de múltiples cajas abiertas en simultáneo.

### [2026-12-05] - Registro de `invoicePhotoUrl` en Formulario de Compras
* **Zona:** `src/modules/compras/components/PurchaseCheckoutPanel.tsx`
* **Objetivo:** Evitar que la fotografía adjuntada en *Nueva compra* se pierda al enviar o revalidar el formulario.
* **Cambios:** Se agregó `<input type="hidden" {...register("invoicePhotoUrl")} />` y `shouldUnregister: false` en `useForm` de `PurchaseCheckoutPanel.tsx`.

### [2026-12-05] - Alertas de Etiquetas para Productos Nuevos Confirmados en Compras
* **Zona:** `src/services/price-update-alerts.service.ts`, `src/modules/compras/hooks/usePurchasesModule.ts`, `src/components/layout/PriceUpdateAlertsModal.tsx`
* **Objetivo:** Incluir en el listado de **Precios Actualizados (Etiquetas)** los productos nuevos confirmados en una compra (tanto en confirmación directa como en doble confirmación) cuando ya disponen de precio de venta.
* **Cambios:** Se agregó `isNewProduct` en `RecordPriceChangeItem`, detección en `confirmPurchase` / `confirmPurchaseReview` y badge **"Nuevo"** en el modal y PDF.

### [2026-12-05] - Regla Post-Push en Skill `monorepo-safe-git`
* **Zona:** `.agents/skills/monorepo-safe-git/SKILL.md`
* **Objetivo:** Garantizar que siempre que se ejecute `git push`, el agente entregue al usuario el enlace directo de aprobación / Pull Request en GitHub.
* **Cambios:** Se agregó la **Rule 6: Post-Push Approval Link (Mandatory)** y su ítem en el checklist de ejecución.

### [2026-12-04] - Pedidos Guardados a Proveedores y Control de Recepción (Compras)
* **Zona:** `docs/sql/042_purchase_orders_schema.sql`, `src/lib/database/tables.ts`, `src/types/entities/mvp.entities.ts`, `src/services/mock/mock-db.ts`, `src/services/purchases.service.ts`, `src/modules/compras/components/SupplierReorderModal.tsx`, `src/modules/compras/components/PurchaseOrderReceiveModal.tsx`, `src/modules/compras/pages/ComprasPage.tsx`
* **Objetivo:** Permitir consultar y guardar pedidos a proveedores directamente desde la vista principal de Compras (consultando todo el historial del proveedor en Supabase sin límite de las últimas 100 compras globales), y luego controlar lo pedido vs. lo recibido cuando llega la mercadería para cargarlo al carrito.
* **Cambios:**
  * Se agregó la tabla `purchase_orders` (`042_purchase_orders_schema.sql`), sus tipos (`PurchaseOrder`, `PurchaseOrderItem`), registro en `tables.ts`/`mock-db.ts` y `purchaseOrdersService` + `purchasesService.getBySupplierId` en `purchases.service.ts`.
  * Se actualizó `SupplierReorderModal.tsx` para consultar directamente las compras del proveedor en Supabase y guardar el pedido con **"Guardar pedido"** (además de Copiar pedido / WhatsApp).
  * Se creó `PurchaseOrderReceiveModal.tsx` para comparar cantidades pedidas vs. recibidas (`Pediste` vs `Llegó`) y cargarlas al carrito de compra.
  * Se agregó el botón **"Armar pedido"**, el botón con contador **"Pedidos pendientes (N)"** que abre `PendingPurchaseOrdersModal.tsx`, y en `SupplierReorderModal.tsx` se quitó la preselección automática de proveedor y se sumó aviso visual ("Ya pedido") cuando un producto ya figura en un pedido pendiente.
  * Se corrigió el texto literal `$` en el filtro **"Pendiente precios"** de `PurchasesHistoryTable.tsx` (`Pendiente precios (N)`).
  * Se optimizó la consulta histórica de productos por proveedor creando la RPC `get_supplier_reorder_products` (`docs/sql/044_supplier_reorder_products_rpc.sql`) que devuelve 1 fila por producto (`DISTINCT ON (product_id)`) con fallback liviano a 50 compras en `purchases.service.ts` para minimizar el egress de Supabase.
  * Se corrigió el diseño responsive móvil en `PurchaseOrderReceiveModal.tsx`, `SupplierReorderModal.tsx`, `PurchaseCheckoutPanel.tsx`, `PurchaseCart.tsx` y `ComprasPage.tsx` (apilado vertical en filas de ítems, tarjetas de proveedor, barra superior, impuestos y buscador).
* **Pendiente:** Ejecutar `docs/sql/042_purchase_orders_schema.sql` y `docs/sql/044_supplier_reorder_products_rpc.sql` en Supabase SQL Editor.

### [2026-12-04] - Alertas de Precios Actualizados para Etiquetado en Góndola (Compras + Catálogo/Consulta Rápida)
* **Zona:** `docs/sql/043_price_update_alerts.sql`, `src/services/price-update-alerts.service.ts`, `src/components/layout/Topbar.tsx`, `src/components/layout/PriceUpdateAlertsModal.tsx`, `src/modules/compras/hooks/usePurchasesModule.ts`, `src/modules/productos/hooks/useProductsCrud.ts`, `src/modules/configuracion/pages/ConfiguracionPage.tsx`, `src/types/entities/`, `src/lib/database/tables.ts`, `src/services/mock/mock-db.ts`, `src/services/settings.service.ts`
* **Objetivo:** Notificar en la barra superior (al lado de Alertas de Stock) cuando se modifican precios de venta tras confirmar una compra o editar precios manualmente, mostrando miniatura del producto y permitiendo al empleado confirmar cuando actualizó las etiquetas.
* **Cambios:**
  * Se creó la tabla multi-tenant `price_update_alerts` (`043_price_update_alerts.sql`) y el servicio `priceUpdateAlertsService` (desduplicación por `product_id` pendiente, confirmación individual o masiva con `acknowledged_by`/`acknowledged_at`).
  * Se integró el disparo automático al confirmar precios en Compras (`confirmPurchase` directa y `confirmPurchaseReview` en 2da confirmación) y en ediciones manuales desde Catálogo / Consulta Rápida (`useProductsCrud.ts`), configurable desde **Configuración → Stock** (`notify_price_changes_from_catalog`).
  * Se agregó en `Topbar.tsx` el botón con ícono de etiqueta (`Tag`) y contador de pendientes, que abre `PriceUpdateAlertsModal.tsx` con foto miniatura del producto, código de barras, precio anterior → nuevo, botón **Ya actualicé**, **Confirmar todos** e **Imprimir PDF**.
* **Próximos pasos:** Ejecutar `docs/sql/043_price_update_alerts.sql` en Supabase SQL Editor. Verificado con `npm run build`.

### [2026-12-04] - Compras: Vista Completa "Ver" (Sin Modal Detalle), Gestión de Fotos en Cualquier Momento, Zoom y Optimización R2 WebP
* **Zona:** `src/modules/compras/` (`PurchasesHistoryTable.tsx`, `PurchasePricingReviewPanel.tsx`, `PurchasePhotosModal.tsx`, `InvoicePhotoLightbox.tsx`, `PurchaseCheckoutPanel.tsx`, `usePurchasesModule.ts`, `ComprasPage.tsx`, `invoice-photos.ts`)
* **Objetivo:** Reemplazar el modal emergente de Detalle por una vista completa de factura (`Ver`, solo lectura si está confirmada), permitir subir/ver fotos de facturas en cualquier momento desde la lista o desde la vista interna, sumar visor con zoom/rotación y optimizar imágenes en Cloudflare R2.
* **Cambios:**
  * Se eliminó el modal emergente de Detalle en `PurchasesHistoryTable.tsx` y se reemplazó por el botón **Ver**, que abre `PurchasePricingReviewPanel.tsx` en modo `readOnly` cuando la compra está confirmada (sin permitir editar precios ni cantidades) o editable si está en `pending_pricing`.
  * Se agregó el botón **Fotos / Subir foto** al lado de **Ver** (desktop y móvil) y dentro de `PurchasePricingReviewPanel.tsx`, conectado a `PurchasePhotosModal.tsx` y `updatePurchasePhotos` en `usePurchasesModule.ts` para adjuntar/quitar fotos en cualquier momento.
  * Se creó `PurchasePhotosModal.tsx` (separando `Sacar foto` con `capture="environment"` para abrir la cámara trasera en móviles y `Galería` para subir desde archivos/Google Fotos) y `InvoicePhotoLightbox.tsx` con zoom, paneo y rotación.
  * Se creó `optimizeAndUploadInvoicePhoto` (`invoice-photos.ts`): comprime a **WebP** (máx. 1800px, calidad 0.78, ~90-180 KB) y sube a **Cloudflare R2** en la carpeta `comprobantes`, guardando solo la URL en base de datos.
* **Próximos pasos:** Verificado con `npm run build`.

### [2026-12-04] - Compras: Búsqueda Automática en Catálogo Global al No Encontrar Producto
* **Zona:** `src/modules/compras/components/PurchaseCart.tsx`
* **Objetivo:** Permitir que en Compras a Proveedores, cuando un código de barras no exista en el inventario local, se consulte automáticamente el **Catálogo Maestro Global** (`masterProductsService.getByBarcode`) igual que en el POS.
* **Cambios:**
  * Se integró consulta automática (con debounce) y por escaneo/Enter al Catálogo Global cuando `searchResults` está vacío y el código tiene ≥ 6 dígitos.
  * Si existe en el Catálogo Global, el dropdown y el feedback muestran la ficha encontrada (nombre, categoría, marca e imagen) con el botón **"Usar del Catálogo Global y agregar"**, que abre el alta de producto pre-completada con los datos globales.
* **Próximos pasos:** Verificado con `npm run build`.

### [2026-12-04] - POS & Buscador: Tolerancia de Códigos de Barras de 12 vs 13 Dígitos (Dígito Inicial / Verificador)
* **Zona:** `src/modules/pos/hooks/usePosSale.ts`, `src/utils/search.ts`
* **Objetivo:** Evitar que al escanear un EAN-13 completo (ej. `7798027481102`) el POS indique que el producto no existe en el sistema cuando está guardado con 12 dígitos sin el `7` inicial o sin el dígito verificador (ej. `798027481102`).
* **Cambios:**
  * En `findProductByUnitBarcode` (`usePosSale.ts`) se agregó un fallback para códigos numéricos de ≥ 8 dígitos que busca una coincidencia única por prefijo o sufijo (`startsWith` / `endsWith`) contra los códigos de barras y `code` del catálogo activo.
  * En `matchesProductSearch` (`search.ts`) se habilitó la coincidencia bidireccional por prefijo/sufijo para códigos numéricos largos (≥ 8 dígitos) tanto en `code` como en `barcodes`.
* **Próximos pasos:** Verificado con `npm run build`.

### [2026-12-04] - Compras: Fix Buscador y Escaneo de Códigos de Barras (Captura Duplicada y Códigos Parciales/Ceros)
* **Zona:** `src/modules/compras/components/PurchaseCart.tsx`, `src/modules/compras/hooks/usePurchasesModule.ts`, `src/utils/search.ts`
* **Objetivo:** Evitar que al buscar o escanear un producto en Compras el buscador lo muestre y luego salte a "Crear nuevo con este código", y unificar la tolerancia de códigos con el POS.
* **Cambios:**
  * Se quitó `data-scanner-capture="true"` del `<input>` de búsqueda en `PurchaseCart.tsx` para evitar que `useBarcodeScanner` intercepte en fase de captura el `Enter` del buscador e ignore los `searchResults` visibles.
  * En `addProductByBarcode` (`usePurchasesModule.ts`) se agregó coincidencia sin ceros a la izquierda sobre `productBarcodes` (antes solo aplicaba a `product.code`) y coincidencia única por prefijo/sufijo/inclusión para códigos numéricos largos (≥ 8 dígitos, ej. lecturas de 12 dígitos sin dígito inicial/verificador).
  * En `matchesProductSearch` (`search.ts`) se habilitó coincidencia por inclusión (`b.includes(compactQuery)`) para consultas numéricas de 6 o más dígitos.
* **Próximos pasos:** Verificado con `npm run build`.

### [2026-12-03] - Blindaje de Sesiones Cerradas en Caja, POS y Revisión de Compras
* **Zona:** `src/services/cash.service.ts`, `src/modules/compras/hooks/usePurchasesModule.ts`, `src/modules/pos/hooks/usePosSale.ts`
* **Objetivo:** Prevenir descuadres entre turnos (Turno Mañana / Turno Noche) causados por inyección de movimientos sobre sesiones ya cerradas y por diferencias al editar totales en la segunda confirmación de compras.
* **Cambios:**
  * **Guardia en `cashService.createMovement` y `resolveActiveOpenSessionId`:** Antes de registrar cualquier movimiento en `cash_movements`, verifica en vivo en Supabase que la `cash_session` siga en estado `open`. Si ya fue cerrada, limpia caché y redirige a la sesión abierta vigente (o lanza error claro si no hay caja abierta).
  * **Validación en vivo en POS (`usePosSale.ts`):** Verifica antes de cerrar la venta online que `openCashSessionId` siga abierta en la nube; si cerró, limpia la caché en `localStorage` para no inyectar ventas nuevas en turnos anteriores cerrados.
  * **Compras (`usePurchasesModule.ts`):**
    * `confirmPurchase` consulta siempre en vivo la caja abierta actual al pagar con `Caja Diaria` (sin confiar en `openCashSession` cacheado en `usePurchasesStore`).
    * `confirmPurchaseReview` sincroniza automáticamente `cash_movements` mediante `cashService.syncPurchaseCashMovement` cuando el administrador modifica cantidades/costos/IVA y cambia el `total` de la compra (actualizando el egreso si la caja sigue abierta o registrando el ajuste en la caja abierta actual si la original ya cerró).
* **Próximos pasos:** Verificado con `npm run build`.

### [2026-12-03] - Compras: Fix Escritura de Decimales con Punto/Coma en Impuesto Agregado
* **Zona:** `src/modules/compras/components/PurchaseCart.tsx`
* **Objetivo:** Permitir escribir libremente montos con punto o coma decimal (ej. `4536.26`) en el campo **Imp. Agregado** sin que se borre el separador decimal al tipear.
* **Cambios:**
  * Se cambió el input `purchase-extra-tax-input` de `type="number"` a `type="text"` con `inputMode="decimal"` y validación de hasta 2 decimales.
  * Se ajustó el `useEffect` de `extraTaxAmount` (y `vatPercent`) para conservar el borrador de texto mientras coincida numéricamente con el estado, evitando perder el `.` o `,` intermedio al escribir.
* **Próximos pasos:** Verificado con `npm run build`.

### [2026-12-03] - Cuentas Corrientes Clientes: Horario 24h Consistente y Ticket Universal con Usuario Registrador
* **Zona:** `src/modules/clientes/components/CurrentAccountMovementsTable.tsx`, `src/modules/clientes/components/CustomerCurrentAccountPanel.tsx`, `src/modules/clientes/hooks/useCurrentAccount.ts`
* **Objetivo:** Unificar el formato horario a 24hs con normalización UTC/local, y garantizar que todo movimiento (venta, pago, deuda manual o ajuste) tenga botón **Ver ticket** mostrando quién registró el movimiento.
* **Cambios:**
  * Se agregó `formatMovementDateTime` (`hour12: false` y normalización de timestamps ISO sin zona horaria explícita) en `CurrentAccountMovementsTable.tsx` para la tabla desktop, tarjetas móviles y modales de ticket.
  * `useCurrentAccount.ts` ahora carga el diccionario `usersById` del comercio y lo pasa a `CurrentAccountMovementsTable.tsx`.
  * El botón **Ver ticket** se muestra para todos los movimientos (ventas, pagos, deudas manuales y ajustes); los comprobantes de venta muestran `Registrado por: <usuario>`, y los movimientos sin venta abren un modal de comprobante propio con fecha, usuario registrador, importe, saldo resultante y observaciones.
* **Próximos pasos:** Verificado con `npm run build`.

### [2026-12-02] - Carga Rápida de Gramos en 2 Pasos para Pesables desde Buscador POS
* **Zona:** `src/modules/pos/components/PosSmartView.tsx`
* **Objetivo:** Permitir cargar el peso exacto en gramos con el teclado antes de agregar un producto pesable al carrito del POS (1er `Enter` habilita y enfoca el campo de gramos; 2do `Enter` agrega al carrito con el peso ingresado).
* **Cambios:**
  * Se agregó estado `pendingWeightProductId` y `pendingGramsInput` con `pendingGramsInputRef`.
  * Al presionar `Enter` (o hacer clic) sobre un resultado `sale_mode === "weight"`, se abre un input inline de gramos resaltado en ámbar con vista previa del importe calculado (`g * precio/kg`).
  * Al presionar el segundo `Enter` (o `OK ↵`), convierte a kg (`gramsToKg`), agrega el producto al carrito y devuelve el foco al buscador para continuar cargando ítems. Con `Esc` cancela el ingreso de gramos sin perder la búsqueda.
* **Próximos pasos:** Verificado con `npm run build`.

### [2026-12-02] - Imprimir Lista Personalizada (PDF) en Módulo de Productos
* **Zona:** `src/modules/productos/components/CustomProductPrintModal.tsx`, `src/modules/productos/components/ProductFilters.tsx`, `src/modules/productos/pages/ProductsPage.tsx`
* **Objetivo:** Agregar la opción **"Imprimir lista personalizada"** en el menú de 3 puntitos del catálogo de Productos para generar listados A4/PDF a medida.
* **Cambios:**
  * Filtrado por búsqueda, autocompletado bajo demanda de **Categoría** y **Subcategoría** (solo muestra coincidencias al escribir), modalidad (`Todos`, `Unidad`, `Pesable`) y filtro **Con código de producto**, con selección individual o masiva (`Agregar filtrados`).
  * Selección libre de columnas (`Nombre`, `Código de barra`, `Código de producto`, `Precio costo`, `Precio venta`, `Categoría`, `Subcategoría`, `Stock actual`).
  * Ordenamiento configurable (alfabético A-Z / Z-A, por código de producto numérico, código de barras, categoría o precio) e impresión limpia A4 vía iframe oculto.
* **Próximos pasos:** Verificado con `npm run build`.

### [2026-12-02] - Stock: Exportación PDF y Modal "Ver Faltantes" con Edición Rápida y Desactivación de Seguimiento
* **Zona:** `src/modules/stock/` (`StockPage.tsx`, `StockTrackingTable.tsx`, `MissingStockModal.tsx`, `useStockModule.ts`, `stock-pdf.ts`)
* **Objetivo:** Agregar exportación en PDF en el módulo de Stock / Seguimiento de Stock y un botón superior "Ver faltantes" con modal emergente para gestionar faltantes de forma práctica.
* **Cambios:**
  * Se creó `stock-pdf.ts` (`exportStockReportPdf`) para generar reportes A4 limpios listos para imprimir o guardar como PDF.
  * Se agregaron las opciones `Exportar listado completo (PDF)` y `Solo: Stock bajo (PDF)` en el menú desplegable **Exportar** de `StockTrackingTable.tsx`.
  * Se agregó el botón píldora **Ver faltantes** (con contador de alertas) en la cabecera de `StockPage.tsx` y se creó `MissingStockModal.tsx`.
  * Dentro del modal de faltantes se listan los productos en `Stock bajo / Críticos` y `Stock ≤ 0 sin mínimo`, con exportación PDF directa, sub-modal emergente **Editar stock** (fijar stock exacto o sumar ingreso registrando movimiento) y botón **Quitar seguimiento** (`disableStockTracking` en `useStockModule.ts`).
* **Próximos pasos:** Verificado con `npm run build`.

### [2026-12-02] - Compras: Costo Anterior Real, Impuestos en 2da Confirmación y Confirmación Directa con Permiso de Márgenes
* **Zona:** `src/modules/compras/hooks/usePurchasesModule.ts`, `src/modules/compras/components/PurchasePricingReviewPanel.tsx`
* **Objetivo:** Garantizar que el aprobador vea la variación real de costo e impuestos completos de la factura, y evitar la doble confirmación cuando quien carga la factura ya tiene permiso total sobre márgenes y precios de venta (`compras_margen`).
* **Cambios:**
  * En `usePurchasesModule.ts`, si el usuario posee `compras_margen` (`write`), sus propias facturas se confirman directamente (`status: "confirmed"`), reservando `pending_pricing` para facturas cargadas por terceros sin permiso de márgenes.
  * Al crear o guardar progreso en una compra `pending_pricing`, ya no se sobrescribe `product.cost_price` antes de la aprobación final, permitiendo que `PurchaseCostDiffBadge` muestre al aprobador si el costo subió o bajó respecto al catálogo anterior.
  * En `PurchasePricingReviewPanel.tsx` se parsean y muestran `IVA`, `Percepción IIBB` e `Impuesto agregado` tanto en la tarjeta superior de auditoría como en el footer, incluyéndolos correctamente en `calculatedTotal` al guardar o confirmar.
* **Próximos pasos:** Verificado con `npm run build`.

### [2026-12-02] - Optimización Multi-Producto, Sincronización Optimista en Segundo Plano y Alineación de Tabs en Producción
* **Zona:** `src/modules/produccion/components/TransferProductionStockModal.tsx`, `src/modules/produccion/hooks/useProductionModule.ts`, `src/modules/produccion/pages/ProduccionPage.tsx`, `src/services/production.service.ts`
* **Objetivo:**
  1. Permitir seleccionar múltiples insumos a la vez en el modal de **Apartar / Mover Stock de Producción** con cantidades individuales y navegación por teclado (`↑`/`↓` + `Enter`).
  2. Optimizar el guardado con actualización optimista instantánea (`0ms`) + batch inserts (`createMany`) en segundo plano para que el usuario pueda seguir operando sin bloqueos.
  3. Fijar la posición derecha de las pestañas (`Recetas`, `Stock Prod.`, `Historial`, `Estadísticas`) al entrar en **Estadísticas**.
* **Próximos pasos:** Verificado con `npm run build`.

### [2026-12-02] - Reorganización de Acciones por Sección en Ficha de Empleados
* **Zona:** `src/modules/empleados/components/EmployeeDetailView.tsx`
* **Objetivo:** Eliminar la barra superior de "Operaciones Rápidas del Empleado" para reducir la sobrecarga visual y ubicar cada botón de acción dentro de su sección correspondiente.
* **Cambios:**
  * Se eliminó el panel superior de 6 botones rápidos en `EmployeeDetailView.tsx`, dejando una cabecera limpia con los datos del empleado, *Ver Legajo* y los 4 KPIs.
  * **Horarios & Asistencia:** Se incorporó el botón *Fichar Ingreso / Egreso* junto a *Cargar Horario Manual*.
  * **Cuenta Corriente:** Se habilitaron las acciones internas propias de `EmployeeCurrentAccountPanel` (`hideActions={false}`): *Registrar deuda*, *Retirar Mercadería*, *Registrar pago* y *Ajuste*.
  * **Sueldos & Adelantos:** Se integraron los botones *Adelanto* y *Pagar Sueldo* en el encabezado de la sección.
  * Se limpió el estado y modales duplicados en `EmployeeDetailView.tsx` que ahora gestiona directamente `EmployeeCurrentAccountPanel`.
* **Próximos pasos:** Verificado con `npm run build`.

### [2026-12-02] - Seguimiento de Consumo Propio en el Local por Empleado (Separado de Cuenta Corriente)
* **Zona:** `src/modules/empleados/`, `src/services/employee-internal-consumptions.service.ts`, `src/types/entities/`, `src/lib/database/tables.ts`, `src/services/mock/mock-db.ts`, `docs/sql/042_employee_internal_consumptions.sql`
* **Objetivo:** Permitir diferenciar y hacer seguimiento por cada empleado entre lo que retira para llevar a su casa (**Cuenta Corriente**, que genera deuda descontable de sueldo) y lo que consume internamente dentro del comercio (**Consumo Propio**, que descuenta stock pero no genera deuda).
* **Cambios:**
  * Se creó la entidad `EmployeeInternalConsumption` y el servicio `employeeInternalConsumptionsService` (descuenta stock y registra `stock_movements` sin tocar `employee.current_balance`, con soporte de eliminación y reintegro de stock).
  * Se adaptó `EmployeeProductConsumptionModal` con `mode="internal_consumption"` para registrar consumos en el local sin aplicar descuento comercial ni sumar deuda.
  * Se creó `EmployeeInternalConsumptionPanel` con KPIs (consumos/unidades, valorizado a venta, costo real comercio), filtros por período (`Hoy`, `Este mes`, `Últimos 30 días`, `Todo`), ranking rápido de productos más consumidos, tabla desktop y tarjetas móviles (`mobile-data-cards`).
  * Se integró la pestaña **Consumo Propio** dentro de la ficha de cada empleado en `EmployeeDetailView.tsx`.
  * Se generó la migración SQL `docs/sql/042_employee_internal_consumptions.sql` con políticas RLS multi-tenant.
* **Próximos pasos:** Ejecutar `docs/sql/042_employee_internal_consumptions.sql` en el SQL Editor de Supabase.

### [2026-12-02] - Módulo Producción: Stock Interno de Producción, Fallback a Stock General, Unidades Líquidas (ml/L) y Estadísticas
* **Zona:** `src/modules/produccion/`, `src/services/production.service.ts`, `docs/sql/042_production_inventory_and_ml.sql`, `src/lib/database/tables.ts`, `src/services/mock/mock-db.ts`, `src/types/`, `src/components/layout/Sidebar.tsx`, `src/modules/usuarios/constants/module-groups.ts`
* **Objetivo:**
  1. Renombrar el módulo **"Producción y Recetas"** a **"Producción"**.
  2. Incorporar **Stock Interno de Producción** (`production_stock` y `production_stock_movements`) para apartar mercadería desde el Stock General de Ventas hacia Producción (o devolver excedentes) sin modificar módulos externos.
  3. Al producir, descontar primero del Stock de Producción y, en caso de faltante, consultar explícitamente al operador si desea tomar la diferencia del Stock General de Ventas.
  4. Agregar soporte de unidades líquidas (`ml`, `L`) y campo `unit_content` (contenido por envase, ej. botella de 900 ml) en `recipe_items` para cálculo exacto de costos y descuentos de stock.
  5. Sumar pestaña **Estadísticas** dentro de Producción con gasto en insumos, ganancia estimada por período, ranking por receta y consumo por materia prima.
* **Próximos pasos:** Ejecutar `docs/sql/042_production_inventory_and_ml.sql` en Supabase antes de usar en producción remota. Verificado con `npm run build`.

### [2026-11-27] - Atajos de Teclado F2 y Esc en Buscador de Productos (Inventario)
* **Zona:** `src/modules/productos/components/ProductFilters.tsx`
* **Objetivo:** Agilizar la búsqueda en el catálogo de Productos permitiendo enfocar el buscador desde cualquier punto de la pantalla con `F2` y limpiar el texto escrito con `Esc`.
* **Cambios:**
  * Se agregó `searchInputRef` y un listener global para `F2` (cuando no hay modales abiertos) que enfoca y selecciona el campo de búsqueda.
  * Se agregó `onKeyDown` en el input de búsqueda para que al presionar `Esc` limpie `filters.search` (o quite el foco si ya estaba vacío).
  * Se añadió un indicador visual `F2` en escritorio cuando el buscador está vacío.
* **Próximos pasos:** Verificado con `npm run build`.

### [2026-11-27] - Resiliencia y Recuperación de Medios de Pago en Cobro de Venta (POS)
* **Zona:** `src/modules/pos/hooks/usePosSale.ts`, `src/modules/pos/components/PosCheckoutPanel.tsx`, `src/modules/pos/pages/PosPage.tsx`
* **Objetivo:** Evitar que ante una falla transitoria o cuelgue al recargar datos del POS se borren los medios de pago en memoria/snapshot y quede vacío el modal de cobro.
* **Cambios:**
  * En `usePosSale.ts` (`loadPosData`), si la consulta de `paymentMethods`, `bankAccounts`, `originBanks`, `installmentPlans`, `customers` o `promotions` falla o devuelve vacío por error de red, se conservan los datos previos en memoria y del snapshot offline (`existingSnapshot`) en lugar de sobrescribirlos con `[]`.
  * En `PosCheckoutPanel.tsx` y `PosPage.tsx`, cuando `paymentOptions.length === 0`, ahora se muestra un aviso claro con botón **"Recargar medios de pago"** para recuperar los medios sin perder el carrito actual.
* **Próximos pasos:** Verificado con `npm run build`.

### [2026-11-27] - Ranking Inteligente de Productos en Compras y Navegación Ágil por Teclado en Productos y Proveedores
* **Zona:** `src/utils/search.ts`, `src/modules/compras/components/PurchaseCart.tsx`, `src/modules/compras/components/PurchaseCheckoutPanel.tsx`, `src/modules/compras/components/PurchaseProductSelectModal.tsx`
* **Objetivo:**
  1. Solucionar el problema de búsqueda donde términos cortos y genéricos (ej: *"PAPA"*) quedaban sepultados bajo decenas de productos derivados (snacks, papas fritas, panes) y eran cortados por el límite rígido de 8 resultados sin mostrar el artículo principal de verdulería.
  2. Implementar navegación ultra-ágil por teclado con flechas (`ArrowDown` / `ArrowUp`) y selección directa con `Enter` tanto al buscar productos en el carrito como al seleccionar proveedores en el panel de facturación.
* **Cambios:**
  * **Motor de Relevancia y Ranking (`searchAndRankProducts` en `search.ts`):**
    * Puntuación ponderada que prioriza: 1º Coincidencia exacta de nombre (`"PAPA"` = score 1000), 2º Inicio de frase (`"PAPA NEGRA"`, `"PAPA BLANCA"` = score 850), 3º Palabra aislada (`"BOLSA DE PAPA"` = score 700), 4º Bonus pesable/fresco (+150 para `weight`/verduras), y 5º Penalización a títulos innecesariamente extensos.
    * Ampliación de límite de resultados de 8 a 30 con scroll fluido.
  * **Navegación por Teclado en Carrito de Compras (`PurchaseCart.tsx` y `PurchaseProductSelectModal.tsx`):**
    * Soporte para `ArrowDown` / `ArrowUp` con desplazamiento automático (`scrollIntoView`) del elemento enfocado y confirmación instantánea con `Enter` sin tocar el mouse.
  * **Navegación por Teclado en Selector de Proveedor (`PurchaseCheckoutPanel.tsx`):**
    * Se dotó al buscador de proveedores de navegación por flechas (`↑` / `↓`), auto-scroll al índice activo, selección con `Enter` y fallback para crear nuevo proveedor.
* **Próximos pasos:** Verificado con `npm run build`.

### [2026-11-27] - Denominaciones de Billetes $50/$20/$10, Modal Explícito de Cierre (Rojo Faltante / Verde Sobrante) y Selector Cash Only / Full
* **Zona:** `src/modules/caja/` (`CashOpenForm.tsx`, `CashCloseForm.tsx`, `CashSessionCloseDetailModal.tsx`, `CajaPage.tsx`), `src/modules/configuracion/pages/ConfiguracionPage.tsx`
* **Objetivo:**
  1. Incorporar denominaciones de billetes de menor valor ($50, $20 y $10) en la herramienta de arqueo y conteo físico tanto de apertura como de cierre de caja.
  2. Mejorar el modal post-cierre de caja haciéndolo mucho más explícito y de alto contraste: Faltantes destacados en ROJO (`rose`), Sobrantes destacados en VERDE (`emerald`) y Cierres exactos en VERDE, con detalles comparativos del saldo esperado vs contado.
  3. Exponer en **Configuración › Caja y Tesorería** la selección visual de la modalidad de conciliación de arqueo (`cash_reconciliation_mode`: Solo Efectivo vs Conciliación Total).
* **Cambios:**
  * **Denominaciones de Billetes:** Se actualizó `BILL_DENOMINATIONS` agregando `50`, `20` y `10` en `CashOpenForm.tsx`, `CashCloseForm.tsx`, `CashSessionCloseDetailModal.tsx` y `CajaPage.tsx`. Los atajos por teclado, índices y resúmenes se adaptan automáticamente.
  * **Modal Post-Cierre de Caja:** En `CashCloseForm.tsx` y `CashSessionCloseDetailModal.tsx`, se cambió el color de sobrante de azul a verde esmeralda vibrante (`emerald`), faltantes en rojo (`rose`), y se añadieron textos explicativos detallando el desfase exacto entre efectivo físico recontado y saldo teórico de sistema.
  * **Selector en Configuración:** En `ConfiguracionPage.tsx` (Sección Caja y Tesorería), se implementó un selector con radio cards para alternar entre *"Solo Efectivo (Cash Only)"* (Recomendado) y *"Conciliación Total (Full)"*, explicando claramente cómo impacta cada modo en los arqueos.
* **Próximos pasos:** Compilación y verificación con `npm run build`.

### [2026-11-27] - Corrección de Caracteres en Apertura de Caja Diferida y Auditoría de Arqueos (la25)
* **Zona:** `src/modules/caja/pages/CajaPage.tsx`, `src/modules/caja/components/CashOpenForm.tsx`, `src/modules/caja/hooks/useCashModule.ts`
* **Objetivo:** 
  1. Corregir errores tipográficos y caracteres corruptos (`?`) en el banner amarillo de apertura diferida pendiente y en el modal emergente de apertura rápida de caja diaria.
  2. Diagnosticar las causas operativas de sobrantes y faltantes recurrentes en las cajas diarias del tenant `la25` sin alterar lógica contable ni datos.
* **Cambios:**
  * **Corrección de Textos y Tildes:** Se restauraron los textos en español (`inició`, `rápido`, `físico`, `cajón`, `acá`, `automáticamente`, `Tenés`, `Sesión`) en `CajaPage.tsx`, `CashOpenForm.tsx` y `useCashModule.ts`.
  * **Auditoría Tenant la25:** Se identificó que la combinación de aperturas diferidas ($0) con conteos parciales posteriores genera sobrantes al restar ventas que no estaban contenidas en el conteo, o faltantes si el arqueo se realiza en modalidad `full` sin conciliar comprobantes electrónicos.
* **Próximos pasos:** Verificado con build y sincronización de rama con origin/main.

### [2026-11-27] - Opción de Autoconfirmar Compras sin Variación de Precio (Doble Confirmación)
* **Zona:** `src/types/entities/mvp.entities.ts`, `src/services/settings.service.ts`, `src/modules/configuracion/pages/ConfiguracionPage.tsx`, `src/modules/compras/hooks/usePurchasesModule.ts`
* **Objetivo:** Permitir configurar en **Configuración > Stock e Inventario** la autoconfirmación de compras a proveedores cuando no haya variación en el precio de costo, habilitada únicamente si la doble confirmación está activa (mostrándose borrosa/deshabilitada en caso contrario) y con su tooltip explicativo.
* **Cambios:**
  * Se agregó `purchase_auto_confirm_no_price_change?: boolean` en `StockSettings` (`mvp.entities.ts`) con valor por defecto `false` en `settings.service.ts`.
  * En `ConfiguracionPage.tsx`, debajo de *Carga de compras con doble confirmación*, se incorporó la sub-opción *"Autoconfirmar compras si no hay variación de precio"* con `<InfoTooltip>` explicativo y estilo visual borroso/bloqueado (`blur-[1.2px] opacity-50 pointer-events-none`) cuando la doble confirmación está desactivada.
  * En `usePurchasesModule.ts`, al registrar una compra con doble confirmación activa y esta opción habilitada, si todos los productos mantienen su costo previo (`Math.abs(unit_cost - previous_cost) < 0.005` y `previous_cost > 0`), la compra se confirma directamente (`status: "confirmed"`) omitiendo la revisión pendiente.
* **Próximos pasos:** Verificado con `npm run build`.

### [2026-11-27] - Botón de Escáner con Cámara Solo Móvil en Compras a Proveedores
* **Zona:** `src/modules/compras/components/PurchaseCart.tsx`
* **Objetivo:** Permitir escanear códigos de barras con la cámara del celular directamente desde el carrito de carga de compras a proveedores, manteniendo el botón oculto en pantallas de escritorio (`md:hidden`).
* **Cambios:**
  * Se agregó el botón de cámara escáner (`md:hidden`) junto al buscador superior de `PurchaseCart.tsx` y en el estado vacío del carrito de compras (*"Escanear con cámara"*).
  * Se integró `BarcodeScannerModal` conectado directamente a `handleDirectBarcodeScan` para agregar el producto a la compra automáticamente o sugerir su alta rápida si no existe.
* **Próximos pasos:** Verificado con `npm run build`.
### [2026-11-26] - Refinamiento de Precios Claros en Compras, Descarte de Duplicación y Corrección de Modal/Tabla de Compras
* **Zona:** `src/modules/compras/components/` (`PurchaseCostDiffBadge.tsx`, `PurchasePricingReviewPanel.tsx`, `PurchasesHistoryTable.tsx`)
* **Objetivo:** 
  1. Corregir el desborde y renderizado en la tabla y modal de detalle de compras del historial.
  2. Eliminar el tachado (`line-through`) en el precio anterior dentro del badge y del tooltip flotante para que los números se lean con absoluta nitidez.
  3. Eliminar el badge duplicado innecesario debajo del campo de entrada `PRECIO COSTO` en el panel de revisión de compra, manteniéndolo destacado únicamente en la cabecera del artículo.
* **Cambios:**
  * **Badge de Variación de Costo (`PurchaseCostDiffBadge.tsx`):**
    * Se eliminó el estilo `line-through` y `opacity-75` tanto en el texto inline del badge como en el desglose del tooltip flotante (`strong`), manteniendo colores contrastados y legibles (`text-slate-600 dark:text-slate-300`).
  * **Panel de Revisión de Precios de Compra (`PurchasePricingReviewPanel.tsx`):**
    * Se removió la instancia repetida de `<PurchaseCostDiffBadge>` que colgaba apretada en 3 líneas directamente debajo del `<input>` de `PRECIO COSTO`, despejando el bloque de datos del empleado y conservando el indicador destacado en la cabecera superior del producto.
  * **Tabla y Modal de Detalle de Compras (`PurchasesHistoryTable.tsx`):**
    * Se eliminó la columna **Ítems** de la tabla principal para evitar sobrecarga de información y asegurar que el resto de las columnas (Fecha/Comprobante, Proveedor, Pago, Estado, Total, Acciones) respiren con amplio espacio horizontal sin generar cortes.
    * Se condensó el botón de acción a `[ Entrar ]` con protección de ancho mínimo (`whitespace-nowrap min-w-[170px]`) evitando que se corte el extremo derecho de la tabla.
    * En el modal de detalle de compra (`selectedPurchase`), se amplió el contenedor a `max-w-3xl`, se aplicó `min-w-0 flex-1` y `break-words` a los nombres de los productos para prevenir cualquier desborde o corte lateral en la lista.
* **Próximos pasos:** Compilación validada con código 0 (`tsc -b && vite build`).

### [2026-11-26] - Indicador Visual de Variación de Precio Costo en Confirmación de Compras (Verde / Rojo / Neutro)
* **Zona:** `src/modules/compras/components/` (`PurchaseCostDiffBadge.tsx`, `PurchasePricingReviewPanel.tsx`, `PurchasePricingConfirmationModal.tsx`, `PurchasesHistoryTable.tsx`, `PurchaseCart.tsx`)
* **Objetivo:** Permitir que los usuarios con permisos de confirmación de compra (`compras_doble_confirmacion` / fijación de precios), al entrar a revisar una compra de proveedor, identifiquen al instante y sin sobrecargar la pantalla el comportamiento del precio de costo de cada producto frente a su costo anterior registrado en el catálogo.
* **Cambios:**
  * **Nuevo Componente Reutilizable (`PurchaseCostDiffBadge.tsx`):**
    * **Caso 1 (Precio igual o sin historial previo):** Si el precio de costo se mantuvo idéntico (`Math.abs(diff) < 0.005`) o el producto es nuevo sin costo previo, el badge devuelve `null` de forma limpia (no aparece nada extra, solo se ve el precio normal).
    * **Caso 2 (Precio bajó):** Muestra un badge con fondo y borde verde (`bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800`) con icono `TrendingDown`, indicando el costo anterior tachado, el nuevo y el porcentaje de baja (`Antes: $X → Nuevo: $Y (-Z%)`).
    * **Caso 3 (Precio subió):** Muestra un badge con fondo y borde rojo (`bg-red-50 text-red-700 border-red-300 dark:bg-red-950/70 dark:text-red-300 dark:border-red-800`) con icono `TrendingUp`, indicando el costo anterior tachado, el nuevo y el porcentaje de alza (`Antes: $X → Nuevo: $Y (+Z%)`).
    * **Tooltip Informativo en Hover:** Cada badge cuenta con un tooltip flotante no intrusivo (`group-hover:flex`) que detalla: tipo de variación (subió/bajó), costo anterior en catálogo, costo nuevo del remito y diferencia neta monetaria por unidad (`+$X / -$X`).
  * **Integración en Pantalla Completa de 2da Confirmación (`PurchasePricingReviewPanel.tsx`):**
    * Se incorporó el badge en la cabecera de cada artículo junto a su nombre.
    * En el bloque de datos del empleado, el input de `PRECIO COSTO` ahora reacciona visualmente con borde y fondo suave verde si bajó o rojo si subió, con un microindicador textual inferior (`↑ Subió / ↓ Bajó - Antes: $X`).
  * **Integración en Modal de Fijación de Precios (`PurchasePricingConfirmationModal.tsx`):**
    * Se asoció `previousCost` en el estado y se colocó `PurchaseCostDiffBadge` junto a cada producto del listado.
  * **Integración en Detalle de Compra y Carrito (`PurchasesHistoryTable.tsx`, `PurchaseCart.tsx`):**
    * En el modal de detalle de compras del historial y en el carrito de compras, los productos exhiben el indicador visual si difiere de su costo de catálogo.
* **Próximos pasos:** Compilación y empaquetado verificados con éxito (`tsc -b && vite build` -> code 0).

### [2026-11-26] - Alta Inmediata Optimista en Compras y Limpieza Total del Formulario de Productos
* **Zona:** `src/modules/compras/`, `src/modules/productos/`
* **Objetivo:** 
  1. Permitir que al crear un producto nuevo inexistente durante la carga de una compra de proveedor, el producto aparezca de forma **inmediata en el carrito de compras** (optimistic UI) con latencia cero, mientras su guardado y asignación de código se confirman en segundo plano en Supabase.
  2. Solucionar el problema donde al escanear consecutivamente productos inexistentes para darlos de alta, la ficha del formulario (`ProductFormModal`) retenía los datos del producto anterior en lugar de abrirse completamente limpia con solo el nuevo código escaneado.
* **Cambios:**
  * **Optimistic UI en Compras (`usePurchasesModule.ts`):**
    * En `createProductAndAddToCart`, se genera un producto optimista con ID temporal (`temp-...`) y se inserta instantáneamente en el carrito (`cart`) y en la lista de productos antes de esperar a la red.
    * En segundo plano, se ejecuta la creación en Supabase (`productsService.create`), la subida de imagen, la asignación de código de barras y la auditoría.
    * Al retornar el producto persistido, se actualiza el carrito mapeando el `tempId` al UUID real de Supabase manteniendo intactas las cantidades, bonificaciones o costos que el usuario haya editado en la tabla mientras se guardaba.
    * En `confirmPurchase`, se asegura que si el usuario registra la compra rápidamente mientras aún hay productos optimistas en curso, se espere a la resolución de sus promesas antes de generar los ítems de compra para garantizar la integridad referencial de clave foránea.
    * Si la creación falla, se remueve el ítem optimista y se notifica con toast de error.
  * **Indicador Visual en Carrito (`PurchaseCart.tsx`):**
    * Se incorporó un badge sutil pulsante `[ ◌ Guardando en catálogo... ]` junto al nombre del producto mientras tiene ID temporal, desapareciendo suavemente una vez que Supabase confirma el guardado.
  * **Limpieza y Reinicio de Ficha de Producto (`ProductFormModal.tsx`, `ComprasPage.tsx`):**
    * En `ProductFormModal.tsx`, se agregaron `initialBarcode, initialName, initialValues` al array de dependencias del efecto de inicialización y se garantizó la ejecución de `reset(createDefaults())` al cerrarse (`!open`).
    * En `ComprasPage.tsx`, se envolvió el modal en renderizado condicional (`{isProductModalOpen && <ProductFormModal ... />}`) con una `key` dinámica única por apertura/código, forzando un ciclo de vida limpio y evitando la persistencia de datos previos entre aperturas.
    * Se forzó `initialValues: null` al abrir el modal desde escaneo o búsqueda para descartar cualquier borrador anterior.
* **Próximos pasos:** Compilación y typechecking verificados con éxito (`tsc -b && vite build` -> code 0).

### [2026-11-26] - Eliminación de Columna Detalle/Concepto y Scroll Lateral en Cuenta Corriente Empleados
* **Zona:** `src/modules/empleados/components/EmployeeCurrentAccountPanel.tsx`
* **Objetivo:** Eliminar la columna "Detalle / Concepto" en la tabla de cuenta corriente de empleados y suprimir el contenedor de scroll horizontal para que la tabla se ajuste al 100% de la pantalla sin desbordes.
* **Cambios:**
  * Se removió la columna `Detalle / Concepto` tanto del encabezado como de las filas de la tabla de movimientos.
  * Se eliminó el contenedor `overflow-x-auto`, dejando la tabla directamente contenida dentro del panel redondeado `ui-table-wrap`.
  * La columna **`Ticket`** centraliza el acceso al comprobante mediante el botón interactivo **`[ 📄 Ver ticket ]`**, y en movimientos manuales sin ticket (pagos o ajustes) muestra la observación compacta.
  * Se compactó el padding de filas a `py-2.5 px-3` para un ajuste óptimo en cualquier resolución.
* **Próximos pasos:** Validado con `npm run build` sin errores.

### [2026-11-26] - Eliminación Total de Scroll Lateral en Tabla de Empleados
* **Zona:** `src/modules/empleados/components/EmployeesTable.tsx`
* **Objetivo:** Eliminar el scroll horizontal en la tabla de empleados en resoluciones de escritorio y laptops, logrando que todas las columnas (incluyendo Estado y Acciones) entren de forma visible y fluida al 100% del ancho disponible.
* **Cambios:**
  * Se removió el contenedor envolvente `overflow-x-auto`, alineándolo con la arquitectura de `CustomersTable` y `SuppliersTable`.
  * Se compactó el padding horizontal de columnas a `py-2.5 px-2.5 xl:px-3.5` reduciendo más de 80px de ancho innecesario.
  * En la columna `Código / Nombre`, se agregó `min-w-0 flex-1 truncate` al nombre y subtexto (código, puesto), evitando que puestos largos estiren la celda desmedidamente.
  * En `Saldo Total`, se acortó el título de columna a `"Saldo Total"` y se reordenó el límite de crédito pactado (`Lím: $X`) debajo del badge de saldo para evitar que empuje horizontalmente.
  * En `Acciones`, se mantuvieron los botones pill y circular optimizados para encajar perfectamente sin desborde.
* **Próximos pasos:** Validado con compilación Vite/TypeScript exitosa (`code 0`).

### [2026-11-26] - Ocultar Listado de Clientes en Cobro de Cta. Cte. hasta Escribir Búsqueda
* **Zona:** `src/modules/pos/components/PosDebtPaymentModal.tsx`
* **Objetivo:** Evitar mostrar la lista completa de clientes al abrir el modal de **Cobro de Cuenta Corriente** (y **Devolución de Envases**), mostrando coincidencias únicamente cuando el usuario comienza a escribir.
* **Cambios:**
  * En `filteredCustomers` (`PosDebtPaymentModal.tsx`), si `customerSearch` está vacío ahora devuelve `[]`.
  * El contenedor de resultados solo se renderiza cuando `customerSearch.trim().length > 0` (en ambas pestañas del modal).
* **Próximos pasos:** Verificado con `npx tsc --noEmit` sin errores.


### [2026-11-26] - Modal Emergente de Ticket en Cuenta Corriente Empleados
* **Zona:** `src/modules/empleados/components/EmployeeCurrentAccountPanel.tsx`, `src/modules/empleados/components/EmployeeProductConsumptionModal.tsx`
* **Objetivo:** Reemplazar el volcado de texto crudo con el detalle de productos en la columna "Detalle / Concepto" de cuenta corriente por una visualización limpia y un botón "Ver ticket" que abre un modal emergente con el comprobante completo, idéntico al funcionamiento de Cuenta Corriente Clientes.
* **Cambios:**
  * **Parser Inteligente y Retrocompatible (`EmployeeCurrentAccountPanel.tsx`):**
    * Se implementó `parseEmployeeTicket` para extraer los ítems, cantidades, precios unitarios, subtotales, descuentos y totales de retiros de mercadería tanto desde el formato de texto histórico (`Retiro de mercadería: Xkg PRODUCTO ($ Y)...`) como desde el nuevo bloque estructurado `TICKET_JSON`.
    * Soporta también movimientos vinculados a ventas (`sale_id`) cargando la venta con `salesService.getByIds`.
  * **Tabla de Cuenta Corriente (`EmployeeCurrentAccountPanel.tsx`):**
    * En `Detalle / Concepto`, ahora se muestra únicamente un concepto limpio: `"Retiro de mercadería (X productos)"` y la nota aclaratoria si existiese, evitando el desborde horizontal de texto.
    * Se añadió la columna **`Ticket`** con el botón interactivo **`[ 📄 Ver ticket ]`** (idéntico a Clientes).
  * **Modal Emergente de Ticket (`EmployeeCurrentAccountPanel.tsx`):**
    * Al hacer clic en "Ver ticket", se despliega un modal emergente centrado con backdrop blur con el detalle completo del comprobante: fecha/hora, empleado, operación en cuenta corriente, tabla desglosada de productos (nombre, cantidad, precio unitario, subtotal de línea, bonificaciones/sin descuento), subtotal bruto, descuentos aplicados y total adeudado.
  * **Modal de Retiro de Mercadería (`EmployeeProductConsumptionModal.tsx`):**
    * Al registrar consumos, se almacena un concepto limpio junto a la metadata estructurada `TICKET_JSON` en `notes` para garantizar precisión total a futuro.
* **Próximos pasos:** Validado con `npm run build` sin errores.

### [2026-11-26] - Refactor UI Módulo de Empleados: Menú Desplegable de Acciones, Wrap de Turno y Pago de Sueldo Simplificado
* **Zona:** `src/modules/empleados/components/EmployeesTable.tsx`, `src/modules/empleados/components/EmployeeDetailView.tsx`, `src/modules/empleados/components/SalaryPaymentModal.tsx`
* **Objetivo:** Optimizar el espacio visual en la tabla de empleados agrupando acciones secundarias en un menú desplegable de 3 puntos, solucionar el corte de texto en "Fuera de turno", renombrar "Liquidar Sueldo" a "Pagar Sueldo" y simplificar el modal de pago de haberes eliminando el campo manual de período.
* **Cambios:**
  * **Tabla de Empleados (`EmployeesTable.tsx`):**
    * Se integraron los 3 botones de acción (Editar legajo, Activar/Desactivar empleado, Eliminar empleado) dentro de un menú desplegable moderno de 3 puntos (`MoreVertical`) tanto en la vista escritorio como en las tarjetas móviles.
    * Se mantiene visible el botón principal `[ 👤 Ver Ficha ]` directamente en la columna de acciones.
    * Se solucionó el corte vertical del texto "Fuera de turno" aplicando `whitespace-nowrap` a las cabeceras de columna y a la celda del turno hoy, añadiendo además el icono de reloj para mayor claridad visual.
    * Menú con posicionamiento inteligente que se despliega hacia arriba en las últimas filas para evitar solapamientos o desbordes de tabla.
  * **Ficha de Empleado (`EmployeeDetailView.tsx`):**
    * Se renombró el botón de acción principal de `Liquidar Sueldo` a `Pagar Sueldo`.
  * **Modal de Pago de Sueldo (`SalaryPaymentModal.tsx`):**
    * Se eliminó el campo de entrada manual `Período Liquidado *` de la interfaz para mayor agilidad y simplicidad, manteniendo la generación automática del período en el payload (`getCurrentMonthPeriod()`) para total compatibilidad con el backend.
    * Se actualizó el botón de confirmación a `Confirmar Pago de Sueldo`.
* **Próximos pasos:** Validado con compilación de Vite y TypeScript.

### [2026-11-26] - UI Minimalista y Variación de Costo en Aprobación de Compras
* **Zona:** `src/modules/compras/components/PurchasePricingReviewPanel.tsx`
* **Objetivo:** Simplificar la pantalla de aprobación de precios de compras eliminando el cartel informativo amarillo y el panel de ajustes en bloque, e incorporar el indicador de variación de costo (rojo/verde) en cada producto igual que en la carga de compra.
* **Cambios:**
  * Se eliminó el mensaje informativo amarillo y el panel de *Ajustes en bloque* (`Margen global` / `IVA global`).
  * Se agregó `previousCatalogCost` (`item.product?.cost`) por producto y el badge compacto inferior **`Costo antes: $X (+Y.Y% ▲ / -Y.Y% ▼)`** en rojo si subió o verde si bajó.
  * Se alineó el footer de resumen y botones (`Volver sin guardar`, `Guardar progreso y volver`, `Confirmar Precios y Finalizar Compra`) en una sola fila uniforme sin saltos desordenados.
  * Se cambió `step="0.5"` / `step="0.01"` a `step="any"` en los inputs numéricos de `PurchasePricingReviewPanel.tsx` y `PurchasePricingConfirmationModal.tsx` para permitir porcentajes de ganancia, descuentos, costos y precios con cualquier decimal (ej. `36.4%`).
* **Próximos pasos:** Verificado con `npx tsc --noEmit` sin errores.


### [2026-11-26] - Fix Cierre Prematuro del Modal de Resumen Post-Cierre en Caja Diaria
* **Zona:** `src/modules/caja/pages/CajaPage.tsx`
* **Objetivo:** Evitar que el modal de cierre de caja se cierre automáticamente al completarse el cierre, permitiendo ver el detalle (Exacto/Faltante/Sobrante) y escribir la aclaración post-cierre.
* **Cambios:**
  * En `CajaPage.tsx`, el `useEffect` que vigilaba `isCloseCashModalOpen && !currentSession` cerraba el modal apenas `closeCash` dejaba `currentSession = null`. Ahora también verifica `!closingSessionSnapshot && !isCashClosed`, manteniendo el modal abierto hasta que el usuario finalice desde la pantalla de resumen.
* **Próximos pasos:** Verificado con `npx tsc --noEmit` sin errores.


### [2026-11-26] - Apertura Diferida de Caja ("Posponer Conteo de Apertura") con Permiso por Usuario
* **Zona:** `src/types/modules.ts`, `src/modules/usuarios/constants/module-groups.ts`, `src/modules/caja/schemas/cash.schemas.ts`, `src/modules/caja/hooks/useCashModule.ts`, `src/modules/caja/components/CashOpenForm.tsx`, `src/modules/caja/pages/CajaPage.tsx`, `src/modules/pos/pages/PosPage.tsx`
* **Objetivo:** Permitir a usuarios autorizados abrir la caja diaria en `$0` cuando hay demanda en mostrador y cargar el conteo físico inicial más tarde, descontando automáticamente el efectivo neto ingresado en el turno para que el arqueo cuadre exactamente.
* **Cambios:**
  * **Permiso granular (`caja_apertura_diferida`):** Agregado a `appModules`, `appModuleLabels` y `module-groups.ts` (*Punto de Venta y Mostrador*). Los perfiles sin este permiso no ven ni pueden usar la función.
  * **Formulario de apertura (`CashOpenForm.tsx`):** Se agregó el botón **"Posponer conteo ($0)"** (solo visible con permiso) y el modo `complete_deferred` para contar el efectivo físico posterior.
  * **Lógica contable (`useCashModule.ts` & `PosPage.tsx`):** Al posponer, se crea la sesión con `opening_amount = 0` y `deferredOpeningPending: true` en el snapshot. Al completar el conteo (`completeDeferredOpening`), calcula `opening_amount = contado - (cashIncomes - cashExpenses)`, actualiza billetes/monedas, registra auditoría (`complete_deferred_opening`) y asienta el fondo inicial en Caja General si corresponde.
  * **Caja Diaria (`CajaPage.tsx`):** Muestra un banner destacado con acceso directo a **"Completar conteo inicial"** mientras esté pendiente, y avisa dentro del modal de cierre si se intenta cerrar sin haber cargado el conteo inicial.
* **Próximos pasos:** Verificado con `npx tsc --noEmit` sin errores.


### [2026-11-26] - Fix Deadlock Infinito ("Ingresando...") en Login Supabase Auth
* **Zona:** `src/lib/supabase/client.ts`, `src/features/auth/hooks/useAuthSessionSync.ts`, `src/modules/caja/pages/CajaPage.tsx`
* **Objetivo:** Resolver el cuelgue infinito en `"Ingresando..."` al iniciar sesión desde `/login`.
* **Cambios:**
  * **Causa raíz:** `safeInMemoryAuthLock` serializaba operaciones de auth por clave de token, pero `supabase.auth.signInWithPassword` dispara `onAuthStateChange("SIGNED_IN")` **antes** de liberar el lock, y `useAuthSessionSync` llamaba a `getStoredPosSession()` → `supabase.auth.getSession()` dentro de ese callback, generando un deadlock reentrante.
  * **`src/lib/supabase/client.ts`:** Se reemplazó `safeInMemoryAuthLock` por `noOpAuthLock` (evita tanto el error de `navigator.locks` como cualquier deadlock reentrante).
  * **`src/features/auth/hooks/useAuthSessionSync.ts`:** Se volvió síncrono el callback de `onAuthStateChange` difiriendo la rehidratación con `window.setTimeout(..., 150)` fuera del ciclo de notificación de Supabase Auth.
* **Próximos pasos:** Verificado con `npx tsc --noEmit` sin errores.


### [2026-11-25] - Optimización de Velocidad al Confirmar Venta POS (Inserción en Lote)
* **Zona:** `src/services/base/tenant-crud.service.ts`, `src/services/sales.service.ts`, `src/services/stock.service.ts`, `src/modules/pos/hooks/usePosSale.ts`
* **Objetivo:** Reducir la demora al confirmar una venta en el POS eliminando las múltiples peticiones HTTP individuales por cada producto del carrito.
* **Cambios:**
  * Se agregó `createMany` en `TenantCrudService` (`src/services/base/tenant-crud.service.ts`) para insertar lotes en una sola petición a Supabase (con fallback automático para columnas faltantes o tablas en modo mock).
  * Se agregaron `salesService.createItems` (`src/services/sales.service.ts`) y `stockService.createMany` (`src/services/stock.service.ts`) con deduplicación de productos especiales y fallback automático.
  * En `confirmSale` (`src/modules/pos/hooks/usePosSale.ts`), los ítems de venta (`sale_items`) y los movimientos de stock (`stock_movements`, incluyendo sub-artículos de promos) ahora se insertan en 2 únicas peticiones por lote en paralelo, y las actualizaciones de `stock_current` se deduplican por `product_id`.
* **Próximos pasos:** Verificado con `npx tsc --noEmit` sin errores.


### [2026-11-25] - Confirmación de Gramos/Cantidad con Enter en Carrito del POS sin Abrir Cobro
* **Zona:** `src/modules/pos/components/PosSmartView.tsx`, `src/modules/pos/components/PosCart.tsx`
* **Objetivo:** Evitar que al presionar `Enter` dentro del campo numérico de gramos o cantidad en un ítem del carrito se dispare el atajo global de apertura del modal de cobro (`handleCheckoutEnter`).
* **Causa Identificada:** Al presionar `Enter`, el `onKeyDown` del input ejecutaba `event.currentTarget.blur()` sin llamar a `event.preventDefault()` ni `event.stopPropagation()`, por lo que al perder el foco antes del burbujeo hacia `window`, `handleCheckoutEnter` en `PosPage.tsx` veía `document.activeElement` fuera de un input y abría el modal de pago.
* **Cambios:**
  * Se agregaron `event.preventDefault()` y `event.stopPropagation()` antes de `event.currentTarget.blur()` en los inputs de cantidad/gramos de `PosSmartView.tsx` y `PosCart.tsx`.
* **Próximos pasos:** Verificado con `npm run build`.

### [2026-11-25] - Búsqueda Obligatoria en Selector de Cliente de Cuenta Corriente (POS)
* **Zona:** `src/modules/pos/components/PosCustomerSelectModal.tsx`
* **Objetivo:** Evitar errores al asignar una venta o cuenta corriente en el POS impidiendo que aparezca precargada la lista completa de clientes al abrir el selector.
* **Cambios:**
  * `filteredCustomers` ahora retorna un arreglo vacío `[]` cuando el campo de búsqueda está vacío, mostrando coincidencias únicamente cuando el cajero comienza a escribir (nombre, DNI, teléfono o razón social).
  * Se agregó una vista guía amigable cuando aún no se ingresó texto (*"Escribí el nombre, DNI o teléfono del cliente"*), previniendo también selecciones accidentales al presionar `Enter` sin buscar.
* **Próximos pasos:** Verificar en `npm run build`.

### [2026-11-25] - Ocultar Botón "Revelar" en Cierre de Caja a Ciegas
* **Zona:** `src/modules/caja/pages/CajaPage.tsx`
* **Objetivo:** Impedir que los usuarios con el permiso de `caja_cierre_ciego` vean o puedan usar el botón **Revelar** en Caja Diaria, y verificar el flujo de resumen post-cierre.
* **Cambios:**
  * Se actualizó `CajaPage.tsx` para que, cuando `hasBlindClosePermission` es verdadero, `isBlindModeActive` permanezca siempre activo y el botón **Revelar** no se renderice.
  * Se verificó en `CashCloseForm.tsx` y `CajaPage.tsx` que al confirmar el cierre se mantiene abierto el modal con el resumen post-cierre (Esperado, Contado, Diferencia) en modo solo lectura sobre los montos y habilitando únicamente el campo de **Observaciones / Justificación de cierre** (`onUpdateNotes`).
* **Próximos pasos:** Verificado con `npx tsc --noEmit` sin errores.


### [2026-11-25] - Permitir Cerrar Venta con Enter Aunque Quede Texto en Buscador POS
* **Zona:** `src/modules/pos/pages/PosPage.tsx`
* **Objetivo:** Desbloquear el atajo `Enter` para abrir el cobro en el POS cuando el usuario ya salió del buscador (foco y desplegable cerrados), aunque haya quedado texto residual escrito en `#pos-search-input`.
* **Cambios:**
  * En `handleCheckoutEnter` (`src/modules/pos/pages/PosPage.tsx`), se eliminó la condición `searchInput.value.trim() !== ""` de `isSearchActive`, manteniendo únicamente la verificación de foco activo (`document.activeElement === searchInput`) o panel abierto (`[data-search-open="true"]`).
* **Próximos pasos:** Verificado con `npx tsc --noEmit` sin errores.


### [2026-11-25] - Fix Badge "Pendiente precios" en Historial de Compras
* **Zona:** `src/modules/compras/components/PurchasesHistoryTable.tsx`
* **Objetivo:** Evitar que el badge de estado `Pendiente precios` (y los demás badges de estado de compra) se parta en dos líneas superpuestas dentro de la tabla.
* **Cambios:**
  * Se agregó `inline-flex items-center whitespace-nowrap` a los badges de `renderStatusBadge` (`Pendiente precios`, `Confirmada`, `Devolución parcial`, `Devuelta total`).
* **Próximos pasos:** Verificado con `npx tsc --noEmit` sin errores.


### [2026-11-25] - Fix RLS de Lectura del Propio Perfil en `permission_profiles`
* **Zona:** `docs/sql/042_allow_own_permission_profile_select.sql`
* **Objetivo:** Permitir que cualquier usuario autenticado (como `Cajera` u otros perfiles sin acceso al módulo `usuarios`) pueda leer su propio `permission_profiles` asignado al iniciar sesión.
* **Cambios:**
  * Se actualizó la política `permission_profiles_select_own_tenant` para permitir `SELECT` cuando `public.can_read_module('usuarios')` sea verdadero **o** cuando el perfil coincida con `u.permission_profile_id` del usuario autenticado (`auth.uid()`).
* **Próximos pasos:** Ejecutar el SQL en Supabase SQL Editor.


### [2026-11-25] - Respeto Estricto de Perfil de Permisos y Badge de Perfil en Topbar
* **Zona:** `src/features/auth/store/auth.store.ts`, `src/components/layout/Topbar.tsx`
* **Objetivo:** Corregir el bypass en el frontend donde usuarios con `role_code = 'owner' | 'admin'` veían módulos no autorizados (`Usuarios`, `Estadísticas`, `% Ganancia` en Compras) al cambiarse a un perfil restringido (ej. `Cajera`), y mostrar visiblemente el perfil activo en el menú de usuario.
* **Cambios:**
  * **Store de Auth (`src/features/auth/store/auth.store.ts`):**
    * Se actualizó `hasPermission`: el bypass por rol `admin`/`owner` ahora solo aplica cuando el usuario no tiene `permissionProfileId` asignado. Si tiene un perfil asignado, se evalúan estrictamente los permisos reales de ese perfil en todos los módulos (alineado con RLS de Supabase).
  * **Menú de Usuario (`src/components/layout/Topbar.tsx`):**
    * Se agregó un badge pill (`Perfil: <nombre del perfil>`) en la parte superior derecha del popover de usuario para visualizar rápidamente qué perfil de permisos está activo.
* **Próximos pasos:** Verificado con `npx tsc --noEmit` sin errores.


### [2026-11-25] - Auto-recuperación de Perfil de Permisos en Login y Script SQL La25
* **Zona:** `src/services/auth.service.ts`, `src/lib/supabase/client.ts`, `docs/sql/041_fix_la25_user_and_permissions.sql`
* **Objetivo:** Resolver el error bloqueante *"No se encontro el perfil de permisos asignado"* al iniciar sesión (particularmente con `ale.97.28+la25@gmail.com` en tenant `La25`), implementando auto-sanación en el frontend y un script SQL de reparación en Supabase.
* **Cambios:**
  * **Servicio de Autenticación (`src/services/auth.service.ts`):**
    * Se actualizó la resolución de `toAppUser`: si `user.permission_profile_id` es nulo o apunta a un perfil inexistente/inactivo, ahora busca automáticamente los perfiles activos del tenant (`Administrador` o primer perfil disponible).
    * Auto-asigna el perfil y repara la columna `permission_profile_id` en `public.users` en Supabase de forma asíncrona.
    * Si el comercio no tuviera ningún perfil creado, crea automáticamente el perfil `Administrador` con permisos completos (`createFullPermissionProfile()`).
    * Respaldo en memoria: para usuarios con rol `owner` o `admin`, si la persistencia en DB fallase temporalmente, se les otorga acceso en memoria con permisos totales para evitar que queden bloqueados.
  * **Script de Reparación SQL (`docs/sql/041_fix_la25_user_and_permissions.sql`):**
    * Vincula inequívocamente al usuario de Auth `ale.97.28+la25@gmail.com` con el tenant `La25`.
    * Garantiza la existencia del perfil `Administrador` activo con todos los módulos habilitados.
    * Actualiza `public.users` asignando `role_code = 'owner'`, `permission_profile_id` y `is_active = true`.
* **Próximos pasos:** El usuario puede ejecutar el script SQL en Supabase para sincronizar la base de datos de inmediato. Build verificado con éxito.


### [2026-11-25] - Filtro de Solo Pesables en Módulo de Productos (Fiambrería y Balanza)
* **Zona:** `src/modules/productos/`
* **Objetivo:** Permitir filtrar el catálogo de productos para mostrar exclusivamente productos pesables (fraccionables por balanza / kg / gramos) o unitarios, facilitando la búsqueda y operación rápida en secciones como fiambrería, carnicería y verdulería.
* **Cambios:**
  * **Tipos (`src/modules/productos/types/product.types.ts`):**
    * Se extendió `ProductFiltersState` con el campo `saleMode?: "all" | "weight" | "unit"`.
  * **Hook de Filtrado (`src/modules/productos/hooks/useProducts.ts`):**
    * En `defaultFilters` se inicializó `saleMode: "all"`.
    * En `filteredProducts` se agregó la regla estricta: si `filters.saleMode === "weight"`, se muestran exclusivamente productos con `saleMode === "weight"`; si `filters.saleMode === "unit"`, solo unitarios.
  * **Componente de Filtros (`src/modules/productos/components/ProductFilters.tsx`):**
    * **Modal de Filtros Avanzados:** Se incorporó el campo *"Modalidad de venta"* con opciones: *"Todas las modalidades"*, *"⚖️ Solo pesables (fiambrería / balanza / kg)"* y *"📦 Solo por unidad"*.
    * **Acceso Rápido en Toolbar:** Se agregó un botón interactivo *"Solo pesables"* con ícono de balanza (`Scale`) junto al botón de filtros avanzados, permitiendo activar y desactivar este filtro con un solo clic.
    * **Chip de Filtro Activo:** Cuando el filtro está activo, se muestra el chip correspondiente con botón de remoción rápida.
    * **Contador de Filtros:** Se actualizó `activeAdvancedFiltersCount` para contabilizar la modalidad seleccionada.
* **Próximos pasos:** Ninguno pendiente; verificado con `npm run build` sin errores de compilación ni tipos.

### [2026-12-04] - Asistente Minimalista de Pedido / Reposición por Proveedor (`SupplierReorderModal`)
* **Zona:** `src/modules/compras/components/SupplierReorderModal.tsx`, `src/modules/compras/components/PurchaseCheckoutPanel.tsx`, `src/modules/compras/pages/ComprasPage.tsx`
* **Objetivo:** Facilitar a los empleados el armado de pedidos por proveedor listando los productos comprados habitualmente a ese proveedor priorizados por `Sin stock` y `Stock bajo` según su stock mínimo/máximo.
* **Cambios:**
  * **`SupplierReorderModal.tsx`:** Modal minimalista bajo demanda que consulta ítems de compras previas del proveedor, calcula estado (`Sin stock` / `Stock bajo` / `OK`) y cantidad sugerida, filtra por `Solo faltantes` / `Todos`, y permite copiar/enviar por WhatsApp el pedido o cargar los seleccionados al carrito de Compras.
  * **`PurchaseCheckoutPanel.tsx` & `ComprasPage.tsx`:** Botón `Sugerir pedido` tanto al seleccionar un proveedor como en la barra de Nueva Compra.
* **Próximos pasos:** Verificado con `npm run build`; listo para commit/push.

### [2026-12-03] - Columna Proveedor y Detalle Completo de Compra en Movimientos de Caja Diaria
* **Zona:** `src/modules/caja/store/cash.store.ts`, `src/modules/caja/hooks/useCashModule.ts`, `src/modules/caja/components/CashMovementsTable.tsx`, `src/modules/caja/pages/CajaPage.tsx`, `src/modules/compras/components/PurchaseDetailModal.tsx`
* **Objetivo:** Permitir identificar al proveedor directamente en la tabla de movimientos de Caja Diaria y abrir el comprobante completo de la compra (productos, impuestos y medios de pago) sin salir de Caja.
* **Cambios:**
  * **`cash.store.ts` & `useCashModule.ts`:** Se cargan `purchasesById` y `suppliersById` para las compras referenciadas en movimientos de caja, bancos y tesorería.
  * **`CashMovementsTable.tsx`:** Se agregó la columna `Proveedor` (y búsqueda por nombre de proveedor + visualización en tarjetas móviles) y el botón `Ver compra` en la columna `Comprobante`.
  * **`PurchaseDetailModal.tsx` & `CajaPage.tsx`:** Nuevo modal reutilizable que muestra cabecera del comprobante, proveedor, medio de pago, desglose de impuestos (`Subtotal`, `IVA`, `Percep. / Otros imp.`, `Total`), productos comprados con variación de costos y adjuntos de factura física.
* **Próximos pasos:** Verificado con `npm run build`; listo para commit/push.

### [2026-12-02] - Modal Completo y Exclusión en Top Productos Vendidos + Fix Barras en Estadísticas
* **Zona:** `src/modules/dashboard/pages/DashboardPage.tsx`, `src/modules/dashboard/hooks/useDashboardAnalytics.ts`, `src/modules/dashboard/components/TopProductsModal.tsx`
* **Objetivo:**
  1. Corregir las barras invisibles (0px) en `Ventas últimos 7 días` y `Compras por período (últimos 6 meses)` provocadas por falta de `h-full` en las columnas flex.
  2. Permitir ver la lista completa de productos más vendidos en un modal emergente (`TopProductsModal`), ordenar por unidades o por `$` facturado, y quitar/restaurar productos excluidos por comercio (`localStorage`).
* **Cambios:**
  * **`useDashboardAnalytics.ts`:** Ampliado el rango de `targetSaleIds` de 200 a 1000 ventas del mes y eliminada la truncación `.slice(0, 8)` para entregar el ranking completo.
  * **`TopProductsModal.tsx`:** Modal con buscador, ordenamiento `Por Unidades` / `Por Total ($)`, botón de exclusión (`EyeOff`), vista de ocultos y restauración.
  * **`DashboardPage.tsx`:** Reparadas las alturas de las barras en ambos gráficos e integrado el botón `Ver lista` y exclusión rápida en la tarjeta `Top productos vendidos (mes)`.
* **Próximos pasos:** Verificado con `npm run build`; listo para commit/push.

### [2026-12-02] - Corrección de Etiqueta Mercado Pago en Pagos a Proveedores y Corte de 1.000 Filas en Caja
* **Zona:** `src/modules/caja/components/CashMovementsTable.tsx`, `src/services/base/tenant-crud.service.ts`
* **Objetivo:**
  1. Evitar que los pagos a proveedores de Caja Diaria aparezcan erróneamente etiquetados como `Mercado Pago`.
  2. Evitar el truncamiento de movimientos de caja en comercios de alto volumen (ej. `la25`) causado por el límite de 1.000 filas de Supabase/PostgREST.
* **Cambios:**
  * **`CashMovementsTable.tsx`:** Se reemplazó `notes.includes("mp")` por coincidencia de palabra completa (`/\bmp\b/i.test(notes)`) para que `"compra"` o `"comprobante"` no disparen Mercado Pago, se mapeó `purchase_payment` / `purchase` / `supplier_payment` a `Efectivo` cuando proviene de Caja Diaria sin otro medio explícito, y se soportó la visualización de pagos externos (`[EXTERNO_BANCO:<id>]` y `[EXTERNO_TESORERIA]`) con indicación de que no afectan el arqueo de efectivo.
  * **`cash.store.ts`, `useCashModule.ts`, `CajaPage.tsx`:** Se integraron los pagos a proveedores realizados desde **Bancos (Transferencia)** y **Caja General** dentro de la vista **Detalle de Caja** (`detailMovements`), permitiendo auditar todas las operaciones del día y filtrarlas por medio/banco sin alterar el cálculo del efectivo esperado del turno.
  * **`tenant-crud.service.ts`:** En `query(...)`, cuando no se pasa `limit` (o `limit > 1000`), se implementó paginación automática con `.range(from, to)` en bloques de 1.000 filas para garantizar la carga completa de movimientos de turnos activos y recientes.
* **Próximos pasos:** Verificado con `npm run build`; listo para commit/push.

### [2026-11-27] - Módulo de Producción y Recetas (Elaboración de Alimentos / Insumos)
* **Zona:** `src/modules/produccion/`, `src/services/production.service.ts`, `docs/sql/041_production_recipes_schema.sql`, `src/lib/database/tables.ts`, `src/types/`, `src/config/routes.ts`, `src/app/router/module-routes.ts`, `src/components/layout/Sidebar.tsx`, `src/modules/usuarios/constants/module-groups.ts`
* **Objetivo:** Permitir elaborar alimentos o insumos propios (pizzas, empanadas, viandas, etc.) descontando materia prima del inventario del comercio y sumando el producto terminado al stock, con cálculo automático de costos, márgenes y ganancia por unidad y por tanda.
* **Cambios:**
  * **Base de Datos y RLS (`docs/sql/041_production_recipes_schema.sql`):**
    * Nuevas tablas multi-tenant con RLS: `recipes`, `recipe_items`, `production_orders`.
  * **Servicio (`src/services/production.service.ts`):**
    * Conversión automática de unidades (`g` ↔ `kg`, `unit`), cálculo de costo por tanda/unidad, ganancia neta, margen `%` y máximo producible según stock actual de insumos.
    * Ejecución de lotes híbrida (**Por Unidades** o **Por Tandas**) con descuento de insumos y alta de producto terminado vía `stock_movements`, además de soporte para merma y anulación con reversión completa de stock.
  * **Interfaz (`src/modules/produccion/`):**
    * `useProductionModule.ts` optimizado con caché instantáneo de `useProductsStore` (cero re-descarga de catálogo al abrir) y consulta liviana de `sale_items` por `product_id` para calcular unidades vendidas y ganancia real por unidad vendida.
    * `ProduccionPage.tsx` (KPIs con ventas reales, tabla desktop + tarjetas móviles, sub-recetas, pestañas Recetas e Historial), `RecipeFormModal.tsx` (selector/creación libre de categorías, accesos rápidos por docena, badge `Sub-receta`, desglose de costo base/unitario y simulador de precio/margen) y `ProduceOrderModal.tsx` (selector rápido Por Unidades / Por Tandas, botones rápidos de ½ docena / 1 docena / 2 docenas / +6 / +12 y ganancia por unidad).
* **Próximos pasos:** Ejecutar el script `docs/sql/041_production_recipes_schema.sql` en Supabase antes de usar en producción remota.

### [2026-11-25] - Migración de Cierre de Caja a Ciegas a Permiso Individual de Usuarios
* **Zona:** `src/types/modules.ts`, `src/types/permissions.ts`, `src/features/auth/store/auth.store.ts`, `src/modules/usuarios/constants/module-groups.ts`, `src/modules/usuarios/components/PermissionMatrix.tsx`, `src/modules/caja/pages/CajaPage.tsx`, `src/modules/configuracion/pages/ConfiguracionPage.tsx`, `src/modules/usuarios/hooks/useUsersModule.ts`
* **Objetivo:** Desvincular el cierre de caja a ciegas de la configuración global de sucursal/sistema y convertirlo en un permiso granular asignable por rol/perfil de usuario (para obligar a arqueo ciego únicamente a cajeros u operadores designados).
* **Cambios:**
  * **Módulo de Permisos (`src/types/modules.ts` y `src/types/permissions.ts`):**
    * Se añadió el submódulo `"caja_cierre_ciego"` (`"Cierre de Caja a Ciegas"`) a `appModules` y `appModuleLabels`.
    * En `createFullPermissionProfile`, se estableció por defecto `{ read: false, write: false }` para `caja_cierre_ciego`, garantizando que administradores y dueños no queden forzados a cierre ciego al tener permisos totales.
    * En `auth.store.ts`, se ajustó `hasPermission` para que `caja_cierre_ciego` siempre evalúe el perfil específico del usuario en lugar de otorgar `true` automáticamente a roles `admin`/`owner`.
  * **Matriz de Permisos (`PermissionMatrix.tsx` y `module-groups.ts`):**
    * Se integró `caja_cierre_ciego` en el grupo de módulos *Punto de Venta y Mostrador* con selector intuitivo de dos estados: `[ Arqueo visible ]` vs `[ A ciegas (Obligatorio) ]`.
    * Se excluyó de la asignación masiva de grupo para evitar que el botón "Acceso Total" fuerce el cierre ciego a usuarios privilegiados.
  * **Caja Diaria (`src/modules/caja/pages/CajaPage.tsx`):**
    * Se calcula reactivamente `hasBlindClosePermission = Boolean(canRead("caja_cierre_ciego") || canWrite("caja_cierre_ciego"))`.
    * `isBlindModeActive` y el prop `blindMode` del modal `CashCloseForm` ahora se rigen por los permisos del usuario activo, permitiendo que usuarios con permisos privilegiados (o sin la restricción asignada) vean los saldos esperados y el desglose de ingresos.
  * **Configuración del Sistema (`ConfiguracionPage.tsx`):**
    * Se retiró el checkbox global de sucursal en la pestaña *Caja y Tesorería* y se reemplazó por una tarjeta informativa que redirige la administración del arqueo ciego al módulo de *Usuarios y Permisos*.
* **Próximos pasos:** Ninguno; verificado mediante `npm run build` sin errores.


* **Zona:** `vercel.json`
* **Objetivo:** Permitir la carga de fotografías de productos, logos y banners alojados en Cloudflare R2 (`https://cdn.jireh.cloud` y `https://*.r2.dev`) dentro de producción (`https://app.jireh.cloud`), tanto en el sistema (POS / Productos) como en **Mi Tienda**.
* **Causa Identificada:** La cabecera `Content-Security-Policy` (`img-src`) en `vercel.json` no incluía `https://cdn.jireh.cloud` ni `https://*.r2.dev`, provocando que Chrome bloqueara todas las imágenes del catálogo maestro en producción mientras en `localhost` funcionaban con normalidad.
* **Cambios:**
  * Se agregaron `https://cdn.jireh.cloud` y `https://*.r2.dev` a la directiva `img-src` en `vercel.json`.
* **Próximos pasos:** Hacer commit y push a `main` para disparar el redespliegue en Vercel.

### [2026-11-25] - Simplificación del Detalle de Movimientos en Resumen WhatsApp de Cuenta Corriente
* **Zona:** `src/utils/whatsapp-voucher.utils.ts`, `src/modules/cuentas-corrientes/pages/CuentasCorrientesPage.tsx`
* **Objetivo:** Eliminar los números internos de venta (ej: `VTA-1794669984018-8669`) y textos automáticos de split (`(Parcial cta. cte.)`) del mensaje de WhatsApp enviado a clientes, dejando las líneas limpias con fecha y monto (o descripción manual útil si la hubiera).
* **Cambios:**
  * **Helper `cleanMovementDescriptionForWhatsApp` (`src/utils/whatsapp-voucher.utils.ts`):**
    * Remueve mediante expresiones regulares prefijos y números internos de ventas (`VTA-...`, `#\d+`, `(Parcial cta. cte.)`, etc.).
    * Conserva notas manuales informativas escritas por el cajero (ej: `"alfajores galletas"`) y conceptos de pago (`"Pago recibido"` / `"Pago"`).
  * **Formateo de Líneas en `formatWhatsAppDebtStatement`:**
    * Si la venta no tiene nota manual adicional, formatea directo como `🛒 DD/MM/AAAA -> (+) $ monto`, sin números de comprobante largos ni redundancias.
    * Si tiene concepto manual, lo incluye como `🛒 DD/MM/AAAA: concepto -> (+) $ monto`.
    * Los pagos se formatean limpiamente con `🟢 DD/MM/AAAA: Pago -> (-) $ monto`.
* **Próximos pasos:** Ninguno; verificado con `tsc` y `npm run build` sin errores.

### [2026-11-25] - Ordenamiento Dinámico por Columnas en Cuentas Corrientes Clientes
* **Zona:** `src/modules/cuentas-corrientes/hooks/useCurrentAccountsPage.ts`, `src/modules/cuentas-corrientes/pages/CuentasCorrientesPage.tsx`
* **Objetivo:** Permitir ordenar de mayor a menor y viceversa la lista de cuentas corrientes de clientes haciendo clic en las cabeceras de columnas (`Cliente`, `Contacto`, `Estado y Envases`, `Saldo Actual`) o mediante el selector de orden en escritorio y vista móvil.
* **Cambios:**
  * **Hook `useCurrentAccountsPage`:**
    * Se incorporaron tipos exportados `CustomerSortColumn = "name" | "contact" | "status" | "balance"` y `CustomerSortDirection = "asc" | "desc"`.
    * Estados `sortColumn` y `sortDirection` con función `handleSort(column)` para alternar dirección o cambiar columna con valores por defecto intuitivos (`balance` y `status` arrancan en `desc` para ver mayores deudas/envases primero, `name` y `contact` en `asc`).
    * Comparadores reactivos en `filteredCustomers`: orden alfabético estricto en español para Cliente y Contacto, balance numérico para Saldo Actual, y envases retenidos + balance para Estado y Envases.
  * **Página `CuentasCorrientesPage`:**
    * **Cabeceras Interactivas (`<th>`):** Ahora son clicables con feedback visual en hover (`hover:bg-slate-100/60`), fondo activo destacado (`bg-blue-50/60 dark:bg-blue-950/30`), e iconos contextuales de ordenamiento (`ArrowUp`, `ArrowDown`, `ArrowUpDown` de `lucide-react`) con tooltips explicativos.
    * **Selector Rápido en Header:** Dropdown complementario integrado en la barra de título de la tabla (`Ordenar: Cliente A-Z, Saldo Mayor a menor, etc.`).
    * **Integración en Modal de Filtros Móviles:** Sección *"Criterio de ordenamiento"* con botones táctiles para que usuarios en celulares puedan ordenar la lista de tarjetas fácilmente.
* **Próximos pasos:** Ninguno pendiente para este módulo; funcional y probado con 0 errores TypeScript y bundle de producción validado.

### [2026-11-24] - Subida Segura de Fotos Personalizadas, Logos y Banners a Cloudflare R2 (Zero Egress)
* **Zona:** `supabase/functions/r2-upload/index.ts`, `src/services/r2-storage.service.ts`, `src/services/products.service.ts`, `src/modules/tienda/pages/MiTiendaAdminPage.tsx`, `src/modules/tienda/pages/StorefrontPage.tsx`
* **Objetivo:** Aprovechar el ancho de banda gratuito ilimitado (*Zero Egress*) de Cloudflare R2 no solo para el Catálogo Global, sino también para las fotos personalizadas de productos de cada comercio y los logos/banners de **Mi Tienda**, sin exponer credenciales S3 en el frontend.
* **Cambios:**
  * **Edge Function `r2-upload` (`supabase/functions/r2-upload/index.ts`):**
    * Autentica la sesión vía `requireAuthenticatedTenantUser` (aislamiento estricto anti-BOLA/IDOR por `tenant_id`).
    * Firma peticiones S3 `PUT`/`DELETE` contra Cloudflare R2 con AWS Signature V4 usando Web Crypto nativo de Deno y `Cache-Control: public, max-age=31536000, immutable`.
    * Aísla los archivos por comercio bajo `comercios/{tenantId}/{folder}/...` (`productos`, `tienda`, `comprobantes`), validando tipo MIME y tamaño máximo (5 MB).
  * **Servicio Frontend (`src/services/r2-storage.service.ts`) y `products.service.ts`:**
    * `uploadProductImage` intenta subir primero a Cloudflare R2 (`r2-upload`); si la Edge Function aún no está desplegada en la nube, hace fallback automático y transparente a Supabase Storage.
    * `deleteProductImageByUrl` elimina limpiamente recursos propios del comercio en R2 sin tocar nunca las imágenes compartidas del Catálogo Global.
  * **Logos y Banners en Mi Tienda (`MiTiendaAdminPage.tsx` & `StorefrontPage.tsx`):**
    * Se agregaron selectores de **Logo de tienda** y **Banner de portada** en la pestaña *1. Marca y Contacto*, subiéndolos a R2 (con fallback a Storage) y mostrándolos en la portada pública de la tienda.
* **Próximos pasos:** Desplegar la Edge Function `r2-upload` en Supabase (`npx supabase functions deploy r2-upload`) y cargar los secretos `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` y `R2_PUBLIC_URL`.

---

### [2026-11-24] - Modo Listas Personalizadas de Productos en "Mi Tienda"
* **Zona:** `src/types/entities/mvp.entities.ts`, `src/types/entities/index.ts`, `src/services/settings.service.ts`, `src/modules/tienda/pages/MiTiendaAdminPage.tsx`, `src/modules/tienda/pages/StorefrontPage.tsx`, `src/modules/productos/components/ProductFormModal.tsx`
* **Objetivo:** Permitir al comerciante elegir desde la configuración de Mi Tienda si desea mostrar arriba las categorías automáticas del POS o crear **Listas Personalizadas de Productos** (ej: *Mercadería*, *Ferretería*, *Fiambres*, *Corralón*, *Comidas*) con asignación individual o masiva.
* **Cambios:**
  * **Modelo de Datos (`StoreCatalogList`, `StoreSettings`):**
    * Nuevos campos en `StoreSettings`: `navigation_mode: "categories" | "lists"`, `custom_lists: StoreCatalogList[]`, y `only_show_listed_products: boolean`.
  * **Gestor de Listas en `/mi-tienda` (`MiTiendaAdminPage.tsx`):**
    * Selector entre **Usar Categorías del Inventario** vs **Usar Listas Personalizadas**.
    * Creación de listas con sugerencias rápidas 1-clic (*Mercadería*, *Bebidas*, *Fiambres*, *Ferretería*, *Corralón*, *Comidas*, *Bazar*, *Regalería*), reordenamiento ↑/↓ y eliminación.
    * Switch *"En la pestaña 'Todos', mostrar solo productos incluidos en alguna lista"*.
    * **Modal de Selección Ágil de Productos:**
      * Abre por defecto en **Por Categorías del POS (Rápido)** como primera pestaña, agrupando las categorías internas del inventario para sumar o quitar todos sus productos en 1 clic.
      * Como segunda pestaña, **Por Producto en Particular**, con buscador instantáneo (nombre, código, categoría), filtros (*Todos / En esta lista / Sin asignar*) y botones masivos *Sumar/Quitar filtrados*.
  * **Tienda Pública (`StorefrontPage.tsx`):**
    * Lee `navigation_mode` y muestra las listas personalizadas ordenadas o las categorías configuradas, aplicando `only_show_listed_products` si está activo.
  * **Ficha del Producto (`ProductFormModal.tsx`):**
    * Al editar un producto existente, muestra chips clickeables para asignarlo o quitarlo directamente de las listas personalizadas de Mi Tienda.

---

### [2026-11-24] - Corrección Responsive Mobile y Footer Fijo de Totales en Modal de Carrito ("Mi Tienda")
* **Zona:** `src/modules/tienda/pages/StorefrontPage.tsx`
* **Objetivo:** Corregir dos defectos visuales detectados en la tienda pública:
  1. En vista móvil (`grid-cols-2`), el botón `+ Agregar` al lado del precio desbordaba hacia la derecha de la tarjeta, generando desplazamiento horizontal de todo el catálogo hacia la izquierda.
  2. En el modal/drawer del carrito ("Mi Pedido"), el desglose de totales y el botón de WhatsApp quedaban dentro del área scrolleable y se cortaban en pantallas pequeñas.
* **Cambios:**
  * **Tarjetas de Producto Mobile (`StorefrontPage.tsx`):**
    * Se aplicó `overflow-x-hidden w-full` al contenedor raíz de la tienda y `min-w-0 overflow-hidden` a cada tarjeta `<article>`.
    * Se cambió la fila de precio y botón a disposición vertical en móvil (`flex-col gap-2 sm:flex-row sm:items-center sm:justify-between`) con botón `+ Agregar` y selector de cantidad `- 1 +` a ancho completo (`w-full sm:w-auto`).
  * **Modal del Carrito con Footer Fijo:**
    * Se separó el cuerpo scrolleable (`flex-1 overflow-y-auto min-h-0`) del pie fijo (`shrink-0`) usando `max-h-[92dvh]`.
    * Los totales (`Subtotal`, `Costo de envío`, `Total del Pedido`, `Seña para iniciar preparación`) y el botón `Confirmar y Enviar por WhatsApp` ahora quedan fijos y siempre visibles sin cortes.

---

### [2026-11-24] - Resiliencia de Guardado de Configuración de Mi Tienda (Fallback a sistema.tienda y localStorage)
* **Zona:** `src/services/settings.service.ts`
* **Objetivo:** Resolver el error *"No se pudo guardar la configuración. Intentá nuevamente"* al presionar "Guardar configuración" en el panel de `/mi-tienda`.
* **Causa Identificada:** En Supabase la tabla `public.tenant_settings` aún no tenía agregada la columna `tienda` de primer nivel (error PostgreSQL `42703: column tenant_settings.tienda does not exist`), lo que provocaba que la llamada a `upsertTenantSettings` fallara al enviar dicho campo.
* **Solución Implementada:**
  1. **Aislamiento y Contingencia en `settingsService.upsertTenantSettings`:**
     - Guarda automáticamente una copia local inmediata en `localStorage` bajo la clave `pos-v2-tienda-{tenantId}`.
     - Guarda los datos de `tienda` anidados dentro de `sistema.tienda` (columna JSONB preexistente y válida en Supabase).
     - Si Supabase responde con el error `42703` (columna no encontrada), elimina automáticamente el campo de primer nivel `tienda` del payload de la petición y reintenta el guardado con éxito transparente.
  2. **Lectura Inteligente y Normalización:** `settingsService.normalizeTenantSettings` ahora lee y fusiona `input.tienda`, `input.sistema.tienda` y el respaldo de `localStorage`, asegurando que el comerciante siempre mantenga intactos sus datos (Alias bancario, CBU, políticas de seña, costos de envío, etc.) aun antes de correr migraciones SQL en producción.

---

### [2026-11-23] - Soporte Local / Dev Preview para Mi Tienda y Normalización Permisiva de Slugs (con y sin guión)
* **Zona:** `src/services/storefront.service.ts`, `docs/sql/041_mi_tienda_ecommerce_schema_and_rpc.sql`
* **Objetivo:** Resolver el error *"Tienda no disponible - Comercio no encontrado o inactivo"* al abrir la tienda en entorno local (`localhost:5177/tienda/la25`).
* **Causa Identificada:**
  1. En Supabase aún no se había ejecutado el script SQL `041_mi_tienda_ecommerce_schema_and_rpc.sql`, por lo que el RPC `get_storefront_data` arrojaba `PGRST202 (not found)`.
  2. El fallback directo a Supabase fallaba porque la tabla `public.tenants` tiene Row Level Security (RLS) activo y no permite consultas anónimas sin una función `SECURITY DEFINER`.
  3. El slug registrado en base de datos para "La 25" es `"la-25"` (con guión), mientras que la URL testeada por el usuario era `/tienda/la25` (sin guión).
* **Solución Implementada:**
  1. **Fallback de Sesión Local (`localhost` / Preview):** `storefrontService.getStorefrontData` ahora detecta si se está ejecutando en el navegador con sesión activa o en `localhost`. Carga instantáneamente los datos del comercio activo desde `useAuthStore`, sus configuraciones de tienda desde `settingsService` y sus productos desde `useProductsStore`. Permite probar la tienda al 100% en modo local de forma inmediata.
  2. **Normalización Inteligente de Slugs:** Soporta automáticamente slugs con y sin guión (ej: `la25` y `la-25`). En caso de no hallar coincidencia sin guión, prueba automáticamente la versión guionada (`la-25`).
  3. **SQL RPC Mejorado:** Se actualizó `docs/sql/041_mi_tienda_ecommerce_schema_and_rpc.sql` en las funciones `get_storefront_data` y `submit_store_order` para que la búsqueda SQL admita tanto `t.slug = slug` como `replace(t.slug, '-', '') = replace(slug, '-', '')`, haciendo que el enlace público funcione para cualquier cliente tanto con `/tienda/la-25` como con `/tienda/la25`.

---

### [2026-11-23] - Desarrollo de "Mi Tienda": Catálogo Online Público y Panel de Administración de E-Commerce para Comercios
* **Zona:** `src/` (Mi Tienda, Productos, Configuración, Menú Principal, Layout, Store, Routing), `docs/sql/`
* **Objetivo:** Implementar la plataforma integral de e-commerce y catálogo online **"Mi Tienda"** (`/tienda/:tenantSlug`) para que cada comerciante pueda compartir su catálogo de productos y recibir pedidos estructurados por WhatsApp de manera ordenada, simple y profesional.
* **Funcionalidades Clave Implementadas:**
  1. **Navegación Dinámica por Pestañas de Rubros / Listas:**
     - Barra deslizante superior de categorías y rubros configurados (Mercadería, Bazar, Regalería, Ferretería, Corralón, etc.).
     - Filtro reactivo en memoria con buscador en tiempo real y chips de categorías.
  2. **Control de Publicación y Destacados Web en Productos:**
     - En la ficha de producto (`ProductFormModal` y `ProductForm`), switches *"Publicar en Mi Tienda"* (`is_published_web`, activo por defecto) y *"Destacado en portada"* (`is_featured_web`).
     - Badges visuales identificatorios `Web` y `★` en la tabla desktop y tarjetas móviles de productos.
  3. **Políticas de Entrega y Envíos Personalizables:**
     - Modalidades: *Solo retiro en local*, *Solo envíos a domicilio* o *Ambas modalidades*.
     - Configuración de costo de envío, umbral para envío gratis, dirección del local para retiros y zonas de cobertura.
  4. **Política de Señas y Pagos Previos:**
     - Opciones: *Sin adelanto previo*, *Seña obligatoria* (% a elección del comerciante, ej: 50%) o *Pago total obligatorio (100%)* antes de iniciar la preparación del pedido.
     - Visualización clara de datos de transferencia bancaria (Alias, Banco, CBU, Titular) con botón de copiado en 1 clic.
  5. **Checkout Rápido Express por WhatsApp:**
     - Carrito flotante inferior con contador de ítems y subtotal.
     - Drawer de checkout con selección de entrega (retiro o delivery), datos del cliente y cálculo dinámico de seña requerida.
     - Al confirmar, registra el pedido en `store_orders` y abre directamente WhatsApp Web / App con el mensaje estructurado con desglose de productos, modalidad de entrega, seña calculada y solicitud del comprobante de transferencia.
  6. **Panel de Control del Comerciante (`/mi-tienda`):**
     - Switch de encendido/apagado público de la tienda.
     - Enlace público personalizado (`/tienda/{slug}`) con botón de copia y acceso directo.
     - Modal de Código QR oficial descargable e imprimible listo para colocar en el mostrador del local.
     - Pestañas de configuración: Información y WhatsApp, Pestañas y Rubros del catálogo, Modos de entrega y costo de envío, Política de señas y datos bancarios.
     - Bandeja de pedidos web entrantes con filtros por estado (*Pendiente*, *Confirmado*, *En preparación*, *Enviado*, *Entregado*, *Cancelado*).
  7. **Arquitectura Multi-Tenant Segura y Acceso Público:**
     - Migración SQL `041_mi_tienda_ecommerce_schema_and_rpc.sql`: tabla `public.store_orders`, columnas `is_published_web` y `is_featured_web` en `products`, y campo JSONB `tienda` en `tenant_settings`.
     - Funciones RPC con `SECURITY DEFINER`: `public.get_storefront_data` (aislamiento por slug sin exponer precios de costo ni márgenes) y `public.submit_store_order`.
  8. **Acceso Rápido y Navegación:**
     - Enlace en el Sidebar lateral en la sección de *Inventario*.
     - Tarjeta de acceso directo en el Menú Principal con badge `E-COMMERCE` e icono `Store`.
  9. **Tratamiento Visual de Envases (`object-contain`):**
     - Renderizado con `object-contain` y fondos neutros acolchados para que ningún paquete o envase sufra recortes.

---

### [2026-11-23] - Herencia Inteligente de Imágenes del Catálogo Maestro (Opción B) y Ajuste de Aspect Ratio (object-contain)
* **Zona:** `src/` (Productos, POS, Store, Utilidades), `docs/sql/`
* **Objetivo:** 
  1. Corregir el recorte visual en los empaques de productos (packshots) en modales y tarjetas debido a `object-cover`.
  2. Implementar la **Opción B de Herencia Inteligente**: permitir que los comercios que ya tienen productos cargados sin fotografía (como el tenant *La 25*) hereden y muestren automáticamente las imágenes oficiales del Catálogo Maestro Global (`https://cdn.jireh.cloud/productos/{barcode}.webp`), preservando al 100% sus nombres, precios, costos, categorías y stocks particulares.
  3. Prevenir links rotos o peticiones 404 para el ~19% de productos sin fotografía mediante un Set $O(1)$ en memoria y degradación elegante a placeholders.
* **Cambios:**
  * **Corrección de Aspect Ratio (`object-contain`):**
    * `ProductFormModal.tsx`: Se cambió el contenedor de fotografía a `object-contain` con fondo `bg-white p-2.5 dark:bg-slate-950` y borde redondeado (`rounded-2xl`). El empaque del producto (paquete de snacks, botella, lata) ahora se visualiza completo, centrado y sin recortes en los bordes.
    * `PosProductList.tsx`: En las tarjetas de favoritos del POS se configuró `object-contain` con fondo blanco y padding suave `p-1.5`.
    * `PosQuickProductModal.tsx`: Se integró una miniatura previa con `object-contain` en el banner azul de precarga de Catálogo Global.
  * **Capa de Resolución y Herencia (`src/utils/product-image.utils.ts` & `src/utils/master-catalog-images.generated.ts`):**
    * `MASTER_CATALOG_IMAGE_BARCODES`: `ReadonlySet<string>` generado automáticamente con los 3.755 códigos de barra con fotografía WebP subida a Cloudflare R2 (~12 KB gzipped).
    * `resolveProductImageUrl(customImageUrl, barcode)`:
      1. Si el comercio cargó una foto personalizada (`customImageUrl`), se respeta con máxima prioridad.
      2. Si no tiene foto propia, consulta el Set del Catálogo Maestro y genera la URL oficial de Cloudflare R2 (`https://cdn.jireh.cloud/productos/{barcode}.webp`).
      3. Si el código no tiene foto (~19% restante), retorna `null` para evitar errores 404 y mostrar el badge habitual.
  * **Integración en Store y Servicios:**
    * `products.store.ts`: En `loadCatalog` y `upsertProduct`, enriquece los productos sin foto asociando la URL heredada en memoria. Cero recargas de base de datos ni latencia adicional.
    * `products.service.ts`: En `mapEntityToProductViewModel` y `mapEntityToProduct`, resuelve la imagen con `resolveProductImageUrl(product.image_url, barcode || product.code)`.
  * **Miniaturas Visuales en Módulo de Productos y POS:**
    * `ProductTable.tsx`: Miniatura con `object-contain` en la tabla desktop junto al nombre del producto, y en las tarjetas táctiles móviles (`mobile-data-cards`).
    * `PosSmartView.tsx`: Miniatura en el menú flotante de resultados del buscador rápido de caja.
  * **Script SQL Opcional para Base de Datos (`docs/sql/040_sync_tenant_inherited_images.sql`):**
    * Script para sincronizar masivamente `image_url` en `public.products` por `product_barcodes` y `code` solo en registros donde `image_url IS NULL OR trim(image_url) = ''`.
* **Próximos pasos:** Verificar visualmente en entorno local o producción.

---

### [2026-11-23] - Integración Oficial y Gratuita de WhatsApp Click-to-Chat (Tickets, Facturas, Cobranzas y Cajas)
* **Zona:** `src/` (POS, Comprobantes, Cuentas Corrientes, Cajas, UI)
* **Objetivo:** Permitir el envío ágil e instantáneo de tickets digitales de venta, facturas ARCA, resúmenes de deuda con alias bancario y reportes diarios de cierre de caja mediante el protocolo oficial y gratuito de WhatsApp Web / App (`api.whatsapp.com/send`), con costo $0 para el comercio y cero riesgo de baneo de número.
* **Cambios:**
  * **Capa de Utilidades y Formateo (`src/utils/whatsapp-voucher.utils.ts`):**
    * `cleanPhoneForWhatsApp`: Sanitizador y normalizador automático para celulares de Argentina (`+54 9`) y números internacionales (remueve ceros iniciales, remueve el "15" local, añade prefijo internacional estándar E.164).
    * `formatWhatsAppTicket`: Generador de texto en markdown de WhatsApp con emojis (`🧾`, `🏢`, `🛒`, `💰`), detalle de ítems con cantidades y subtotales, totales de venta y datos fiscales ARCA (CAE, vencimiento y enlace a QR oficial).
    * `formatWhatsAppInvoice`: Generador de texto para Facturas Electrónicas Oficiales ARCA (A, B, C) con desglose de CUIT, IVA e identificación fiscal del cliente.
    * `formatWhatsAppDebtStatement`: Resumen para cobranzas de cuentas corrientes con saldo deudor o a favor, límite de crédito, últimos 5 movimientos y datos bancarios (Alias, CBU, Banco) para agilizar transferencias.
    * `formatWhatsAppCashClose`: Reporte de arqueo de caja formal al celular del dueño con fondo inicial, total facturado, ventas por medio de pago, arqueo de efectivo y sobrante/faltante.
  * **Componentes Visuales:**
    * `src/components/brand/WhatsAppIcon.tsx`: Icono SVG oficial de WhatsApp estilizado y reutilizable en toda la aplicación.
    * `src/components/ui/WhatsAppPhonePromptModal.tsx`: Mini-modal con autofoco instantáneo (`agile-keyboard-flow`), confirmación con tecla `Enter` y diseño redondeado (`modern-rounded-design` y `dark-mode-contrast`) cuando el cliente es Consumidor Final o no tiene celular grabado.
  * **Integración en Comprobantes y Punto de Venta:**
    * `ReceiptTicketPanel.tsx`: Botón destacado verde "Enviar por WhatsApp" en la barra de herramientas del Ticket de Venta y de la Factura Electrónica ARCA.
    * `PosPage.tsx`: Botón de WhatsApp integrado en el listado lateral de comprobantes recientes del turno para reenvíos directos desde la caja.
    * `ReceiptsTable.tsx` & `ComprobantesView.tsx`: Botón de acción rápida en la tabla desktop y en las tarjetas móviles touch-friendly (`mobile-data-cards`).
  * **Integración en Cuentas Corrientes (Cobranzas):**
    * `CuentasCorrientesPage.tsx`: Botón "Enviar por WhatsApp" en la barra superior de acciones del cliente, botón directo "Cobrar" en la tabla de deudores y botón circular de WhatsApp en las tarjetas móviles.
  * **Integración en Cajas (Control del Dueño):**
    * `CashSessionCloseDetailModal.tsx` & `CashCloseForm.tsx`: Botón "Enviar Cierre al Dueño por WhatsApp" tanto en la pantalla de confirmación post-arqueo como en el modal de detalle formal de turnos anteriores.
* **Próximos pasos:** Validar operativamente en entorno de prueba o producción con clientes beta.

---

### [2026-11-23] - Pipeline de Imágenes Cloudflare R2 y Desbloqueo de Cámara Móvil
* **Zona:** `src/`, `tools/catalog-images/`, `vercel.json`, `docs/`
* **Cambios:**
  * **Corrección de Cámara Móvil (`vercel.json`):**
    * Se corrigió la cabecera `Permissions-Policy` de `camera=(), microphone=()` a `camera=(self), microphone=(self), geolocation=(), payment=*` en [vercel.json](file:///c:/IMPORTANTE-NO-ELIMINAR/POS/vercel.json#L20).
    * Esto resuelve el problema por el cual Chrome en celulares bloqueaba de raíz el escáner de códigos de barra sin pedir permisos y omitía "Cámara" en la configuración del sitio.
    * Se refinó el manejo de errores en `BarcodeScannerModal.tsx` y `PosContinuousScannerModal.tsx` para mostrar mensajes instructivos en caso de permiso denegado, adaptando además `BarcodeScannerModal` a los estándares de `dark-mode-contrast` y `modern-rounded-design`.
  * **Pipeline de Imágenes para Catálogo Global con Cloudflare R2 (`tools/catalog-images/`):**
    * `fetch-images.mjs`: Extractor multicanal en cascada (Supermercados DIA, Carrefour, Jumbo/Disco, Open Food Facts) por código de barras EAN-13 / EAN-8 con control de checksum, reintentos y caché local.
    * `optimize-images.mjs`: Optimizador de alta calidad con `sharp` que redimensiona y centra cada producto en un lienzo cuadrado de 800x800 px con fondo blanco puro (`#FFFFFF`) y comprime a WebP (~40-60 KB, logrando más del 60-80% de ahorro de ancho de banda).
    * `sync-r2.mjs`: Sincronizador S3 con Cloudflare R2 (`@aws-sdk/client-s3`) con cabeceras de caché inmutable (`Cache-Control: public, max-age=31536000, immutable`), soporte de modo simulación (`--dry-run`) y generación de script SQL para Supabase (`UPDATE master_products SET image_url = ...`).
    * `pipeline.mjs`: Script orquestador integral todo en uno.
    * **Prueba de Producción Exitosa:** Se ejecutó el pipeline y se sincronizaron las primeras 20 imágenes reales a Cloudflare R2, verificando entrega perimetral en vivo desde `https://cdn.jireh.cloud/productos/{barcode}.webp` con código HTTP 200 y certificados SSL activos.
    * **Procesamiento Masivo del Catálogo Completo:** Se ejecutó el pipeline sobre los 4.614 productos del catálogo maestro con 5 hilos de concurrencia:
      * **3.755 fotos oficiales** extraídas de cadenas de retail y Open Food Facts (81,4% de cobertura global).
      * **100% optimizadas** a 800x800 px con lienzo blanco puro `#FFFFFF` y compresión WebP (~40 KB promedio).
      * **100% subidas a Cloudflare R2** en `jireh-pos-products/productos/{barcode}.webp` con cabeceras de caché inmutable por 1 año.
      * Se generó la migración SQL con los 3.755 comandos `UPDATE` en [docs/sql/039_sync_master_products_cloudflare_images.sql](file:///c:/IMPORTANTE-NO-ELIMINAR/POS/docs/sql/039_sync_master_products_cloudflare_images.sql).
    * `remove-background.py`: Script de IA con `rembg` (BiRefNet) para remoción automática de fondo de fotos tomadas con celular en mostradores de comercios.
    * `cloudflare-worker-bg-removal.js`: Plantilla de Cloudflare Worker perimetral para subida directa de fotos desde celulares.
  * **Integración Visual en Modales:**
    * `PosQuickProductModal.tsx`: Visualización de miniatura nítida con fondo blanco del producto maestro cuando se escanea un código del catálogo global.
    * `ProductFormModal.tsx`: Vinculación automática del campo `imagenUrl` cuando un producto se precarga desde el catálogo maestro.
  * **Documentación & Guía Paso a Paso:**
    * Se creó [docs/CLOUDFLARE_R2_GUIA_PASO_A_PASO.md](file:///c:/IMPORTANTE-NO-ELIMINAR/POS/docs/CLOUDFLARE_R2_GUIA_PASO_A_PASO.md) con el instructivo detallado para crear el bucket en Cloudflare, habilitar el subdominio `cdn.jireh.cloud` con SSL gratis, generar credenciales de API y ejecutar los comandos.
    * Se agregaron scripts en `package.json` (`catalog:fetch`, `catalog:optimize`, `catalog:sync`, `catalog:pipeline`) y variables en `.env.example`.
* **Próximos pasos:** Cargar credenciales de Cloudflare R2 en `.env` y ejecutar la extracción masiva para poblar las fotos de los 4.600 productos del catálogo global.

---

### [2026-11-23] - Creación de Bitácora y Sincronización Multi-PC
* **Zona:** Repositorio General / Protocolo
* **Cambios:**
  * Se creó `DEV_LOG.md` como estándar de persistencia de contexto entre múltiples equipos.
  * Se agregó la regla obligatoria en `AGENTS.md` para garantizar que toda modificación quede documentada.
  * Sincronización limpia de la rama `main` tras `git pull origin main` incorporando PR #57 y PR #58.
* **Próximos pasos:** Continuar desarrollo de nuevos módulos o pruebas operativas de red.

---

### [2026-11-22] - PR #58: Carteles de Estado Offline y Comprobantes
* **Zona:** `src/` (POS y Comprobantes)
* **Commit:** `2c65128`
* **Cambios:**
  * Incorporación de badges visuales de sincronización offline en tickets y comprobantes del POS.
  * Optimización de consumo de egress en la consulta de comprobantes recientes.
  * Mejoras en el escáner continuo de código de barras (`PosContinuousScannerModal.tsx`).
  * Mejoras en modal de producto rápido (`PosQuickProductModal.tsx`) y consumo de empleados (`EmployeeProductConsumptionModal.tsx`).
  * Utilidad de formateo de comprobantes (`src/utils/voucher-format.utils.ts`) y manejo de errores tipados (`src/utils/errors.ts`).

---

### [2026-11-12] - Sistema Unificado de Animaciones de Carga
* **Zona:** `src/` (General, Cajas, Cta. Cte., Compras, POS)
* **Cambios:**
  * **Componente `LoadingState` (`UiStates.tsx`):** Rediseñado con diseño redondeado (`rounded-2xl sm:rounded-3xl`), fondo con alto contraste para modo oscuro (`dark:bg-slate-900`), spinner animado (`Loader2` con `animate-spin`), anillo pulsante de fondo, título y subtítulo explicativo.
  * **Barra de navegación de ruta (`AppLayout.tsx`):** Micro-barra de progreso animada en el borde superior que se activa al navegar entre secciones (`animate-route-progress`).
  * **Cuentas Corrientes (Clientes y Proveedores):** Inicialización de carga inmediata (`isLoading: true`) para erradicar el parpadeo de "Sin clientes / proveedores" al montar la vista. Animación en el panel de detalle de movimientos.
  * **Cajas (Diaria y General):**
    * Corregido bug donde Caja Diaria mostraba falsamente "Sin caja abierta en este turno" mientras consultaba la base de datos; ahora muestra la cinta animada "Verificando estado de turno..." y el card de carga.
    * Indicadores animados en el historial de jornadas, modales de tickets y movimientos de Caja General.
  * **Compras y Proveedores:** Reemplazo de textos planos estáticos por animaciones con spinner en historial de compras y directorio de proveedores.
  * **Punto de Venta (POS):** Pantalla de bienvenida y carga animada al ingresar a `/pos` mientras se sincroniza el catálogo, listas de precios y métodos de pago.
  * **General:** Unificación de estados de carga en Productos, Clientes, Stock, Facturación, Listas de Precios, Promociones, Medios de Pago, Bancos, Usuarios y Empleados.

---

### [2026-11-10] - PR #56 & #57: SaaS CRM, Trials y Ajustes de Cuenta Corriente
* **Zona:** `crm-admin/`, `landing/`, `src/`
* **Commits:** `99e4f04`, `7b5eb9d`
* **Cambios:**
  * Refactorización y aislamiento de la landing page pública en su propio paquete `landing/`.
  * Integración del panel administrativo SaaS en `crm-admin/` con gestión de estados de prueba (`trial`), extensión de días y activación de tenants.
  * Mejoras en cobranza parcial de cuentas corrientes, modal de adeudar manual y confirmación de seguridad en ajustes contables.
  * Protocolo `monorepo-safe-git` implementado para prevenir mezclas de commits entre zonas.

---

## 📌 Plantilla para Nuevas Entradas

Copiar y pegar este bloque al inicio de la sección de cambios:

```markdown
### [AAAA-MM-DD] - [Título descriptivo del cambio]
* **Zona:** `src/` | `crm-admin/` | `landing/` | `supabase/` | `docs/`
* **Objetivo:** [Breve explicación de la necesidad o bug resuelto]
* **Cambios Realizados:**
  * [Detalle 1]
  * [Detalle 2]
* **Decisiones Técnicas / Reglas:** [Si aplica, ej: lógica de redondeo, permisos requeridos]
* **Próximos Pasos / Pendientes:** [Qué falta hacer o verificar]
```
