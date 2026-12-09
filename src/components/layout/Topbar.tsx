import { useCallback, useEffect, useMemo, useState } from "react";
import { Bell, BookOpen, ChevronDown, Headset, Menu, Moon, MoonStar, MoreHorizontal, Newspaper, RefreshCw, Search, Sun, Tag } from "lucide-react";
import { useDeviceProfile } from "@/hooks/useDeviceProfile";
import { useLocation, useNavigate } from "react-router-dom";
import { useToast } from "@/components/ui/useToast";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { env } from "@/config/env";
import { routePaths } from "@/config/routes";
import { useAuthStore } from "@/features/auth/store/auth.store";
import { usePermissions } from "@/features/auth/hooks/usePermissions";
import { publicChangelogEntries } from "@/features/changelog/public-changelog";
import { useOffline } from "@/features/offline/hooks/useOffline";
import { usePwa } from "@/features/pwa/hooks/usePwa";
import { SupportReportModal } from "@/features/support/components/SupportReportModal";
import { QuickStartGuideModal } from "@/components/layout/QuickStartGuideModal";
import { PriceUpdateAlertsModal } from "@/components/layout/PriceUpdateAlertsModal";
import { useTenant } from "@/features/tenant/hooks/useTenant";
import { ProductFormModal } from "@/modules/productos/components/ProductFormModal";
import { QuickPriceGlobalModal } from "@/modules/productos/components/QuickPriceGlobalModal";
import type { ProductFormModalValues, ProductViewModel } from "@/modules/productos/types/product.types";
import { authService } from "@/services/auth.service";
import { useProductsStore } from "@/features/products/store/products.store";
import { productsService } from "@/services/products.service";
import {
  PRICE_ALERTS_UPDATED_EVENT,
  priceUpdateAlertsService,
} from "@/services/price-update-alerts.service";
import { usersService } from "@/services/users.service";
import { useUiStore } from "@/store/ui.store";
import type { PriceUpdateAlert, Product, UserRecord } from "@/types/entities";
import { storageKeys } from "@/utils/local-storage";
import { cn } from "@/utils/cn";
import { isStockTrackingEnabled } from "@/utils/stock-tracking";
import { generateUuid } from "@/utils/uuid";

type TopbarPanel = "support" | "tasks" | "chat" | "notifications" | "user" | "more" | "changelog" | null;
type TaskStatus = "pendiente" | "completada";

interface TaskItem {
  id: string;
  tenantId: string;
  title: string;
  description: string;
  assignedToUserId: string;
  assignedToLabel: string;
  assignedByUserId: string;
  assignedByLabel: string;
  createdAt: string;
  status: TaskStatus;
  completedAt: string | null;
}

interface ChatMessage {
  id: string;
  tenantId: string;
  senderId: string;
  senderLabel: string;
  recipientId: string;
  recipientLabel: string;
  body: string;
  createdAt: string;
  readByUserIds: string[];
}

type PresenceMap = Record<string, string>;

const routeLabels: Array<{ path: string; label: string }> = [
  { path: routePaths.menuPrincipal, label: "Menu principal" },
  { path: routePaths.dashboard, label: "Estadisticas" },
  { path: routePaths.clientes, label: "Clientes" },
  { path: routePaths.proveedores, label: "Proveedores" },
  { path: routePaths.productos, label: "Productos" },
  { path: routePaths.stock, label: "Stock" },
  { path: routePaths.listasPrecios, label: "Listas de precios" },
  { path: routePaths.promociones, label: "Promociones" },
  { path: routePaths.compras, label: "Compras a proveedores" },
  { path: routePaths.caja, label: "Caja" },
  { path: routePaths.cuentasCorrientes, label: "Cta. cte. clientes" },
  { path: routePaths.cuentasCorrientesProveedores, label: "Cta. cte. proveedores" },
  { path: routePaths.comprobantes, label: "Comprobantes" },
  { path: routePaths.mediosPago, label: "Medios de pago" },
  { path: routePaths.facturacion, label: "Facturacion" },
  { path: routePaths.reportes, label: "Reportes" },
  { path: routePaths.auditoria, label: "Auditoria" },
  { path: routePaths.usuarios, label: "Usuarios" },
  { path: routePaths.configuracion, label: "Configuracion" },
  { path: routePaths.configuracionAgenda, label: "Config. Agenda" },
  { path: routePaths.configuracionCatalogo, label: "Config. Inventario" },
  { path: routePaths.configuracionAnalisis, label: "Config. Analisis" },
  { path: routePaths.configuracionSistema, label: "Config. Sistema" },
  { path: routePaths.altaComercio, label: "Alta de comercio" },
  { path: routePaths.centroSoporte, label: "Centro soporte" },
  { path: routePaths.misConsultas, label: "Mis consultas" },
  { path: routePaths.configuracionContable, label: "Config. Contable" },
];

const readStorageArray = <T,>(key: string): T[] => {
  if (typeof window === "undefined") return [];

  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
};

const writeStorageArray = <T,>(key: string, rows: T[]) => {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.setItem(key, JSON.stringify(rows));
  } catch {
    // Ignorar errores de storage para no romper UX.
  }
};

const readPresenceMap = (): PresenceMap => {
  if (typeof window === "undefined") return {};

  try {
    const raw = window.localStorage.getItem(storageKeys.topbarPresence);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as PresenceMap) : {};
  } catch {
    return {};
  }
};

const writePresenceMap = (map: PresenceMap) => {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.setItem(storageKeys.topbarPresence, JSON.stringify(map));
  } catch {
    // Ignorar errores de storage para no romper UX.
  }
};

const getDisplayName = (candidate: {
  fullName?: string | null;
  username?: string | null;
  email?: string | null;
  fallback?: string;
}) => {
  return (
    candidate.fullName?.trim() ||
    candidate.username?.trim() ||
    candidate.email?.trim() ||
    candidate.fallback ||
    "Usuario"
  );
};

export const Topbar = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const user = useAuthStore((state) => state.user);
  const permissionProfileName = useAuthStore((state) => state.permissionProfileName);
  const clearSession = useAuthStore((state) => state.clearSession);
  const { tenant, tenantId } = useTenant();
  const {
    connectionState,
    isOnline,
    isSyncing,
    totalPendingCount,
    lastSyncMessage,
    lastSyncError,
    syncNow,
    clearSyncError,
  } = useOffline();
  const { canInstall, isInstalling, isInstalled, installApp, isInstallSupported } = usePwa();
  const theme = useUiStore((state) => state.theme);
  const setTheme = useUiStore((state) => state.setTheme);
  const cycleTheme = useUiStore((state) => state.cycleTheme);
  const sidebarTheme = useUiStore((state) => state.sidebarTheme);
  const setSidebarTheme = useUiStore((state) => state.setSidebarTheme);
  const toggleSidebar = useUiStore((state) => state.toggleSidebar);
  const { isDesktop } = useDeviceProfile();
  const sidebarPinned = useUiStore((state) => state.sidebarPinned);
  const toggleSidebarPinned = useUiStore((state) => state.toggleSidebarPinned);
  const setSidebarHovered = useUiStore((state) => state.setSidebarHovered);

  const handleToggleMenu = () => {
    if (isDesktop) {
      setSidebarHovered(false);
      toggleSidebarPinned();
    } else {
      toggleSidebar();
    }
  };

  const [now, setNow] = useState(() => new Date());
  const [activePanel, setActivePanel] = useState<TopbarPanel>(null);
  const [isSupportReportModalOpen, setIsSupportReportModalOpen] = useState(false);
  const [isQuickStartModalOpen, setIsQuickStartModalOpen] = useState(false);
  useBodyScrollLock(Boolean(activePanel));
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [presenceMap, setPresenceMap] = useState<PresenceMap>({});
  const catalogProducts = useProductsStore((state) => state.products);
  const lowStockProducts = useMemo(() => {
    return catalogProducts
      .filter((product) => product.is_active !== false && isStockTrackingEnabled(product.description))
      .filter((product) => {
        if (typeof product.stock_min === "number") {
          return product.stock_current <= product.stock_min;
        }
        return product.stock_current <= 0;
      })
      .sort((a, b) => a.stock_current - b.stock_current)
      .slice(0, 8);
  }, [catalogProducts]);
  const [isQuickPriceModalOpen, setIsQuickPriceModalOpen] = useState(false);
  const [isPriceAlertsModalOpen, setIsPriceAlertsModalOpen] = useState(false);
  const [pendingPriceAlerts, setPendingPriceAlerts] = useState<PriceUpdateAlert[]>([]);
  const [isUpdatingPriceAlerts, setIsUpdatingPriceAlerts] = useState(false);
  const { canWrite } = usePermissions();
  const canEditProducts = canWrite("productos");
  const allBarcodes = useProductsStore((state) => state.allBarcodes);
  const [editingAlertProduct, setEditingAlertProduct] = useState<{
    alertId: string;
    entity: Product;
    productVm: ProductViewModel;
  } | null>(null);
  const [isSavingAlertProduct, setIsSavingAlertProduct] = useState(false);

  const categoryOptions = useMemo(
    () =>
      Array.from(
        new Set(
          catalogProducts
            .map((p) => p.category?.trim())
            .filter((c): c is string => Boolean(c))
        )
      ).sort((a, b) => a.localeCompare(b, "es-AR")),
    [catalogProducts]
  );

  const subcategoryOptions = useMemo(
    () =>
      Array.from(
        new Set(
          catalogProducts
            .map((p) => p.subcategory?.trim())
            .filter((c): c is string => Boolean(c))
        )
      ).sort((a, b) => a.localeCompare(b, "es-AR")),
    [catalogProducts]
  );

  const handleOpenEditProductFromAlert = async (alert: PriceUpdateAlert) => {
    if (!tenantId || !canEditProducts) return;
    let entity = catalogProducts.find((p) => p.id === alert.product_id) ?? null;
    if (!entity) {
      entity = await productsService.getById(tenantId, alert.product_id).catch(() => null);
    }
    if (!entity) {
      toast.error("No se encontró el producto en el catálogo.");
      return;
    }
    const productBarcodes = allBarcodes.filter((b) => b.product_id === entity.id);
    const primaryBarcode =
      productBarcodes.find((b) => b.is_primary)?.barcode ??
      productBarcodes[0]?.barcode ??
      alert.barcode ??
      "";
    const productVm: ProductViewModel = {
      entity,
      barcode: primaryBarcode,
      imagenUrl: entity.image_url ?? "",
      nombre: entity.name,
      codigoProducto: entity.code ?? "",
      codigoBarras: primaryBarcode,
      saleMode: entity.sale_mode === "weight" ? "weight" : "unit",
      categoria: entity.category ?? "",
      subcategoria: entity.subcategory ?? "",
      proveedor: entity.supplier ?? "",
      precioCosto: Number(entity.cost_price ?? 0),
      porcentajeGanancia: Number(entity.profit_percent ?? 0),
      precioSinIva: Number(entity.price_without_vat ?? 0),
      porcentajeIva: Number(entity.vat_percent ?? 0),
      precioFinal: Number(entity.price ?? 0),
      stock: Number(entity.stock_current ?? 0),
      favorito: Boolean(entity.is_favorite),
      activo: entity.is_active !== false,
      trackStock: isStockTrackingEnabled(entity.description),
      publicadoWeb: entity.is_published_web !== false,
      destacadoWeb: Boolean(entity.is_featured_web),
    };
    setEditingAlertProduct({ alertId: alert.id, entity, productVm });
  };

  const handleSaveEditedProductFromAlert = async (values: ProductFormModalValues) => {
    if (!tenantId || !editingAlertProduct) return;
    const { entity, alertId } = editingAlertProduct;
    setIsSavingAlertProduct(true);
    try {
      let nextImageUrl = entity.image_url ?? null;
      if (values.imagenFile) {
        nextImageUrl = await productsService.uploadProductImage(tenantId, entity.id, values.imagenFile);
      } else if (values.imagenEliminada) {
        nextImageUrl = null;
      }

      const updated = await productsService.update(tenantId, entity.id, {
        name: values.nombre.trim(),
        code: values.codigoProducto?.trim() || entity.code,
        category: values.categoria?.trim() || null,
        subcategory: values.subcategoria?.trim() || null,
        image_url: nextImageUrl,
        sale_mode: values.saleMode,
        cost_price: values.precioCosto,
        cost: values.precioCosto,
        profit_percent: values.porcentajeGanancia,
        price_without_vat: values.precioSinIva,
        vat_percent: values.porcentajeIva,
        price: values.precioFinal,
        stock_current: values.stock,
        stock: values.stock,
        is_active: values.estadoActivo,
        is_favorite: Boolean(values.favorito),
        is_published_web: values.publicadoWeb,
        is_featured_web: values.destacadoWeb,
      } as Partial<Product>);

      if (values.codigoBarras !== undefined) {
        await productsService.setPrimaryBarcode(tenantId, entity.id, values.codigoBarras ?? "");
      }

      if (updated) {
        useProductsStore.getState().upsertProduct(updated);
      }

      setPendingPriceAlerts((prev) =>
        prev.map((a) =>
          a.id === alertId
            ? {
                ...a,
                product_name: values.nombre.trim(),
                barcode: values.codigoBarras?.trim() || a.barcode || null,
                image_url: nextImageUrl,
                new_price: Number(values.precioFinal) || a.new_price,
              }
            : a
        )
      );
      toast.success("Producto actualizado");
      setEditingAlertProduct(null);
    } catch {
      toast.error("No se pudo actualizar el producto");
    } finally {
      setIsSavingAlertProduct(false);
    }
  };

  const loadPriceAlerts = useCallback(async () => {
    if (!tenantId) {
      setPendingPriceAlerts([]);
      return;
    }
    try {
      const list = await priceUpdateAlertsService.getPendingByTenant(tenantId);
      setPendingPriceAlerts(list);
    } catch {
      // Silencioso si la tabla aún no fue migrada en algún entorno
    }
  }, [tenantId]);

  useEffect(() => {
    void loadPriceAlerts();
    if (!tenantId) return;

    const onUpdated = () => {
      void loadPriceAlerts();
    };
    const onFocus = () => {
      void loadPriceAlerts();
    };
    window.addEventListener(PRICE_ALERTS_UPDATED_EVENT, onUpdated);
    window.addEventListener("focus", onFocus);
    const interval = window.setInterval(() => {
      void loadPriceAlerts();
    }, 60_000);

    return () => {
      window.removeEventListener(PRICE_ALERTS_UPDATED_EVENT, onUpdated);
      window.removeEventListener("focus", onFocus);
      window.clearInterval(interval);
    };
  }, [tenantId, loadPriceAlerts]);

  const [taskTitle, setTaskTitle] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskAssigneeId, setTaskAssigneeId] = useState("");

  const [chatRecipientId, setChatRecipientId] = useState("");
  const [chatText, setChatText] = useState("");

  const currentTitle = useMemo(() => {
    const match = routeLabels.find(
      ({ path }) => location.pathname === path || location.pathname.startsWith(`${path}/`)
    );

    return match?.label ?? "Panel";
  }, [location.pathname]);

  const formattedDate = useMemo(() => {
    return new Intl.DateTimeFormat("es-AR", {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "America/Argentina/Buenos_Aires",
    })
      .format(now)
      .replace(",", "")
      .trim();
  }, [now]);

  const connectionLabel =
    connectionState === "syncing" ? "Sincronizando" : connectionState === "online" ? "Conectado" : "Sin conexion";
  const connectionBadgeClass =
    connectionState === "syncing"
      ? "ui-badge ui-badge--warn"
      : connectionState === "online"
        ? "ui-badge ui-badge--success"
        : "ui-badge ui-badge--danger";

  const tenantName = tenant?.tradeName ?? "Sin comercio";
  const currentUserId = user?.id ?? "";
  const currentUserLabel = getDisplayName({
    fullName: user?.fullName,
    username: user?.username,
    email: user?.email,
    fallback: "Invitado",
  });

  const userInitials = useMemo(() => {
    const trimmed = currentUserLabel.trim();
    const parts = trimmed.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return trimmed.slice(0, 2).toUpperCase() || "US";
  }, [currentUserLabel]);

  const usersForAssignments = useMemo(() => {
    const deduped = new Map<string, UserRecord>();
    for (const item of users) {
      if (!item.id) continue;
      deduped.set(item.id, item);
    }

    if (user && !deduped.has(user.id)) {
      deduped.set(user.id, {
        id: user.id,
        tenant_id: tenantId ?? user.tenantId,
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
        full_name: user.fullName,
        email: user.email,
        username: user.username,
        role_code: user.role,
        permission_profile_id: user.permissionProfileId ?? "",
        is_active: user.isActive,
      });
    }

    return [...deduped.values()].filter((item) => item.is_active !== false);
  }, [now, tenantId, user, users]);

  const tasksAssignedToMe = useMemo(
    () => tasks.filter((task) => task.assignedToUserId === currentUserId),
    [currentUserId, tasks]
  );
  const pendingTasksCount = useMemo(
    () => tasksAssignedToMe.filter((task) => task.status === "pendiente").length,
    [tasksAssignedToMe]
  );

  const unreadChatCount = useMemo(() => {
    return chatMessages.filter(
      (message) =>
        message.recipientId === currentUserId &&
        message.senderId !== currentUserId &&
        !message.readByUserIds.includes(currentUserId)
    ).length;
  }, [chatMessages, currentUserId]);

  const notificationCount = lowStockProducts.length;

  const chatRecipient = useMemo(
    () => usersForAssignments.find((item) => item.id === chatRecipientId) ?? null,
    [chatRecipientId, usersForAssignments]
  );

  const currentConversation = useMemo(() => {
    if (!chatRecipientId || !currentUserId) return [];

    return chatMessages
      .filter(
        (message) =>
          (message.senderId === currentUserId && message.recipientId === chatRecipientId) ||
          (message.senderId === chatRecipientId && message.recipientId === currentUserId)
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [chatMessages, chatRecipientId, currentUserId]);

  const refreshTenantStreams = useCallback(() => {
    if (!tenantId) {
      setTasks([]);
      setChatMessages([]);
      setPresenceMap({});
      return;
    }

    const taskRows = readStorageArray<TaskItem>(storageKeys.topbarTasks).filter((item) => item.tenantId === tenantId);
    const messageRows = readStorageArray<ChatMessage>(storageKeys.topbarChatMessages).filter(
      (item) => item.tenantId === tenantId
    );

    setTasks(taskRows.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    setChatMessages(messageRows);
    setPresenceMap(readPresenceMap());
  }, [tenantId]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 60_000);

    return () => {
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let active = true;

    const loadUsers = async () => {
      if (!tenantId) {
        setUsers([]);
        return;
      }

      try {
        const rows = await usersService.getAllByTenant(tenantId);
        if (!active) return;
        setUsers(rows);
      } catch {
        if (!active) return;
        setUsers([]);
      }
    };

    void loadUsers();

    return () => {
      active = false;
    };
  }, [tenantId]);

  // Carga inicial pasiva del catalogo solo si esta vacio para este tenant (sin polling recurrente)
  useEffect(() => {
    if (!tenantId) return;
    const store = useProductsStore.getState();
    if (store.loadedTenantId !== tenantId || store.products.length === 0) {
      void store.loadCatalog(tenantId);
    }
  }, [tenantId]);

  useEffect(() => {
    refreshTenantStreams();
    const poll = window.setInterval(refreshTenantStreams, 10_000);

    const onStorage = (event: StorageEvent) => {
      if (
        event.key === storageKeys.topbarTasks ||
        event.key === storageKeys.topbarChatMessages ||
        event.key === storageKeys.topbarPresence
      ) {
        refreshTenantStreams();
      }
    };

    window.addEventListener("storage", onStorage);

    return () => {
      window.clearInterval(poll);
      window.removeEventListener("storage", onStorage);
    };
  }, [refreshTenantStreams]);

  useEffect(() => {
    if (!user?.id) return;

    const updatePresence = () => {
      const latest = readPresenceMap();
      latest[user.id] = new Date().toISOString();
      writePresenceMap(latest);
      setPresenceMap(latest);
    };

    updatePresence();
    const timer = window.setInterval(updatePresence, 20_000);

    return () => {
      window.clearInterval(timer);
    };
  }, [user?.id]);

  useEffect(() => {
    if (!chatRecipientId || !currentUserId || !tenantId) return;

    const all = readStorageArray<ChatMessage>(storageKeys.topbarChatMessages);
    let changed = false;
    const next = all.map((message) => {
      const isConversationMessage =
        message.tenantId === tenantId &&
        message.senderId === chatRecipientId &&
        message.recipientId === currentUserId;
      if (!isConversationMessage || message.readByUserIds.includes(currentUserId)) {
        return message;
      }

      changed = true;
      return {
        ...message,
        readByUserIds: [...message.readByUserIds, currentUserId],
      };
    });

    if (!changed) return;

    writeStorageArray(storageKeys.topbarChatMessages, next);
    refreshTenantStreams();
  }, [chatRecipientId, currentUserId, refreshTenantStreams, tenantId]);

  const togglePanel = (panel: TopbarPanel) => {
    setActivePanel((prev) => (prev === panel ? null : panel));
  };

  const createTask = () => {
    if (!tenantId || !currentUserId) {
      toast.error("Debes iniciar sesion para crear tareas");
      return;
    }

    const title = taskTitle.trim();
    const description = taskDescription.trim();

    if (!title || !description || !taskAssigneeId) {
      toast.error("Completa titulo, descripcion y destinatario");
      return;
    }

    const assignee = usersForAssignments.find((item) => item.id === taskAssigneeId);
    if (!assignee) {
      toast.error("Selecciona un usuario valido");
      return;
    }

    const record: TaskItem = {
      id: generateUuid(),
      tenantId,
      title,
      description,
      assignedToUserId: assignee.id,
      assignedToLabel: getDisplayName({
        fullName: assignee.full_name,
        username: assignee.username,
        email: assignee.email,
      }),
      assignedByUserId: currentUserId,
      assignedByLabel: currentUserLabel,
      createdAt: new Date().toISOString(),
      status: "pendiente",
      completedAt: null,
    };

    const all = readStorageArray<TaskItem>(storageKeys.topbarTasks);
    all.unshift(record);
    writeStorageArray(storageKeys.topbarTasks, all);
    refreshTenantStreams();

    setTaskTitle("");
    setTaskDescription("");
    setTaskAssigneeId("");
    toast.success("Tarea creada y asignada");
  };

  const toggleTaskStatus = (taskId: string) => {
    const all = readStorageArray<TaskItem>(storageKeys.topbarTasks);
    const next = all.map((task) => {
      if (task.id !== taskId) return task;

      if (task.status === "pendiente") {
        return {
          ...task,
          status: "completada" as const,
          completedAt: new Date().toISOString(),
        };
      }

      return {
        ...task,
        status: "pendiente" as const,
        completedAt: null,
      };
    });

    writeStorageArray(storageKeys.topbarTasks, next);
    refreshTenantStreams();
  };

  const sendChatMessage = () => {
    if (!tenantId || !currentUserId) {
      toast.error("Debes iniciar sesion para usar el chat");
      return;
    }

    const body = chatText.trim();
    if (!chatRecipientId || !body) {
      toast.error("Selecciona destinatario y escribe un mensaje");
      return;
    }

    const recipient = usersForAssignments.find((item) => item.id === chatRecipientId);
    if (!recipient) {
      toast.error("El destinatario ya no esta disponible");
      return;
    }

    const message: ChatMessage = {
      id: generateUuid(),
      tenantId,
      senderId: currentUserId,
      senderLabel: currentUserLabel,
      recipientId: recipient.id,
      recipientLabel: getDisplayName({
        fullName: recipient.full_name,
        username: recipient.username,
        email: recipient.email,
      }),
      body,
      createdAt: new Date().toISOString(),
      readByUserIds: [currentUserId],
    };

    const all = readStorageArray<ChatMessage>(storageKeys.topbarChatMessages);
    all.push(message);
    writeStorageArray(storageKeys.topbarChatMessages, all);
    refreshTenantStreams();
    setChatText("");
  };

  const isUserOnline = (targetUserId: string) => {
    const lastSeen = presenceMap[targetUserId];
    if (!lastSeen) return false;

    const diff = Date.now() - new Date(lastSeen).getTime();
    return diff <= 120_000;
  };

  return (
    <header className="app-topbar sticky top-0 z-30 w-full flex-nowrap shadow-sm">
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
        <button
          type="button"
          className="app-menu-button flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-xs transition hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          aria-label={sidebarPinned ? "Ocultar menú lateral" : "Fijar menú lateral"}
          title={sidebarPinned ? "Ocultar menú lateral" : "Fijar menú lateral abierto"}
          onClick={handleToggleMenu}
        >
          <Menu aria-hidden="true" size={18} />
        </button>

        <div className="min-w-0 flex-1">
          <p className="truncate text-xs sm:text-[15px] font-semibold text-slate-900 capitalize dark:text-slate-100">
            <span className="hidden sm:inline">{formattedDate}</span>
            <span className="sm:hidden font-bold">{currentTitle}</span>
          </p>
          <p className="truncate text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
            <span className="hidden sm:inline">{currentTitle} · </span>
            {tenantName}
          </p>
          {lastSyncMessage ? (
            <p className={'truncate text-[10px] sm:text-[11px] ' + (lastSyncError ? 'text-red-600' : 'text-slate-500')}>{lastSyncMessage}</p>
          ) : null}
        </div>
      </div>
      <div className="app-topbar-actions flex shrink-0 items-center gap-1.5 md:gap-2">
        {/* Primeros pasos */}
        <button
          type="button"
          className="hidden md:inline-flex h-9 items-center gap-2 rounded-2xl bg-blue-50 px-3.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 dark:bg-blue-950/70 dark:text-blue-300 dark:hover:bg-blue-900/60 dark:border dark:border-blue-800/60"
          onClick={() => {
            setActivePanel(null);
            setIsQuickStartModalOpen(true);
          }}
          title="Manual de Primeros Pasos y Guías Rápidas"
        >
          <BookOpen aria-hidden="true" size={15} className="text-blue-600 dark:text-blue-400" />
          <span>Primeros pasos</span>
        </button>

        {/* Soporte */}
        <button
          type="button"
          className="hidden sm:inline-flex h-9 items-center gap-2 rounded-2xl bg-slate-100 px-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200/80 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:bg-slate-700 dark:border dark:border-slate-700/60"
          onClick={() => {
            setActivePanel(null);
            setIsSupportReportModalOpen(true);
          }}
          title="Soporte y reporte de problemas"
        >
          <Headset aria-hidden="true" size={16} className="text-slate-600 dark:text-slate-300" />
          <span>Soporte</span>
        </button>

        {/* Consulta rápida */}
        <button
          type="button"
          className="flex h-9 w-9 sm:w-auto shrink-0 items-center justify-center gap-2 rounded-2xl bg-slate-100 sm:px-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-200/80 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:bg-slate-700 dark:border dark:border-slate-700/60"
          title="Consulta rápida de precios y stock (escanear o buscar)"
          onClick={(e) => {
            e.stopPropagation();
            setActivePanel(null);
            setIsQuickPriceModalOpen(true);
          }}
        >
          <Search aria-hidden="true" size={16} className="text-slate-600 dark:text-slate-300" />
          <span className="hidden sm:inline">Consulta</span>
        </button>

        {/* Tema */}
        <button
          type="button"
          className="hidden sm:flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-700 transition hover:bg-slate-200/80 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:bg-slate-700 dark:border dark:border-slate-700/60"
          title={'Tema: ' + (theme === 'midnight' ? 'Azul Oscuro (Intermedio)' : theme === 'dark' ? 'Oscuro' : 'Claro') + '. Clic para cambiar.'}
          onClick={(e) => {
            e.stopPropagation();
            cycleTheme();
          }}
        >
          {theme === "midnight" ? (
            <MoonStar aria-hidden="true" size={16} className="text-indigo-400" />
          ) : theme === "dark" ? (
            <Sun aria-hidden="true" size={16} className="text-amber-400" />
          ) : (
            <Moon aria-hidden="true" size={16} className="text-slate-600 dark:text-slate-300" />
          )}
        </button>

        {/* Alertas de Precios Actualizados (Etiquetas) */}
        <button
          type="button"
          className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-700 transition hover:bg-slate-200/80 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:bg-slate-700 dark:border dark:border-slate-700/60 cursor-pointer"
          onClick={(e) => {
            e.stopPropagation();
            setActivePanel(null);
            setIsPriceAlertsModalOpen(true);
            void loadPriceAlerts();
          }}
          title="Precios actualizados para etiquetar"
        >
          <Tag
            aria-hidden="true"
            size={16}
            className={
              pendingPriceAlerts.length > 0
                ? "text-amber-600 dark:text-amber-400"
                : "text-slate-600 dark:text-slate-300"
            }
          />
          {pendingPriceAlerts.length > 0 ? (
            <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white shadow-xs ring-2 ring-white dark:ring-slate-900">
              {pendingPriceAlerts.length}
            </span>
          ) : null}
        </button>

        {/* Alertas */}
        <button
          type="button"
          className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-700 transition hover:bg-slate-200/80 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:bg-slate-700 dark:border dark:border-slate-700/60"
          onClick={(e) => {
            e.stopPropagation();
            togglePanel("notifications");
          }}
          title="Alertas de stock"
        >
          <Bell aria-hidden="true" size={16} className="text-slate-600 dark:text-slate-300" />
          {notificationCount > 0 ? (
            <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white shadow-xs ring-2 ring-white dark:ring-slate-900">
              {notificationCount}
            </span>
          ) : null}
        </button>

        {/* Mas herramientas */}
        <button
          type="button"
          className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-slate-700 transition hover:bg-slate-200/80 dark:bg-slate-800/90 dark:text-slate-200 dark:hover:bg-slate-700 dark:border dark:border-slate-700/60"
          onClick={(e) => {
            e.stopPropagation();
            togglePanel("more");
          }}
          title="Más herramientas"
        >
          <MoreHorizontal aria-hidden="true" size={18} className="text-slate-600 dark:text-slate-300" />
          {pendingTasksCount + unreadChatCount > 0 ? (
            <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-bold text-white shadow-xs ring-2 ring-white dark:ring-slate-900">
              {pendingTasksCount + unreadChatCount}
            </span>
          ) : null}
        </button>

        {/* Divisor vertical */}
        <div className="mx-0.5 hidden h-6 w-px bg-slate-200 dark:bg-slate-700 sm:block" />

        {/* Usuario */}
        <button
          type="button"
          className="flex items-center gap-2.5 rounded-2xl p-1 sm:pr-2 text-left transition hover:bg-slate-100 dark:hover:bg-slate-800/80"
          aria-label={`Opciones de ${currentUserLabel}`}
          onClick={(e) => {
            e.stopPropagation();
            togglePanel("user");
          }}
          title={currentUserLabel}
        >
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-600 dark:bg-blue-950 dark:text-blue-300 dark:ring-1 dark:ring-blue-800">
            {userInitials}
          </div>
          <span className="hidden min-w-0 md:block">
            <span className="block max-w-[140px] truncate text-[13px] font-semibold text-slate-800 dark:text-slate-100 leading-tight">
              {currentUserLabel}
            </span>
            <span className="block max-w-[140px] truncate text-[11px] text-slate-400 dark:text-slate-400 leading-tight">
              {user?.email ?? "sin-sesion@local"}
            </span>
          </span>
          <ChevronDown aria-hidden="true" size={14} className="hidden text-slate-400 dark:text-slate-400 sm:block shrink-0" />
        </button>
      </div>

      {activePanel ? (
        <div
          className="fixed inset-0 z-40 bg-black/25 backdrop-blur-[0.5px]"
          onClick={() => setActivePanel(null)}
          aria-hidden="true"
        />
      ) : null}

      {activePanel === "more" ? (
        <div
          className="ui-card app-topbar-popover fixed inset-x-3 top-14 z-50 max-h-[85vh] overflow-y-auto md:absolute md:inset-x-auto md:right-4 md:top-[calc(100%+8px)] w-auto md:w-full max-w-[280px] space-y-2 shadow-2xl rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="ui-section-label">Herramientas</p>
          <button
            type="button"
            className="ui-popover-action sm:hidden"
            onClick={() => {
              setActivePanel(null);
              setIsSupportReportModalOpen(true);
            }}
          >
            <span className="inline-flex items-center gap-2">
              <Headset aria-hidden="true" size={15} />
              Soporte y ayuda
            </span>
          </button>
          <button
            type="button"
            className="ui-popover-action sm:hidden"
            onClick={() => cycleTheme()}
          >
            <span className="inline-flex items-center gap-2">
              {theme === "midnight" ? (
                <MoonStar aria-hidden="true" size={15} className="text-indigo-400" />
              ) : theme === "dark" ? (
                <Sun aria-hidden="true" size={15} className="text-amber-400" />
              ) : (
                <Moon aria-hidden="true" size={15} className="text-slate-600 dark:text-slate-300" />
              )}
              Tema: {theme === "midnight" ? "Medianoche" : theme === "dark" ? "Oscuro" : "Claro"}
            </span>
          </button>
          <button type="button" className="ui-popover-action" onClick={() => togglePanel("tasks")}>
            <span>Tareas del equipo</span>
            {pendingTasksCount > 0 ? <span className="ui-badge ui-badge--warn">{pendingTasksCount}</span> : null}
          </button>
          <button type="button" className="ui-popover-action" onClick={() => togglePanel("chat")}>
            <span>Chat interno</span>
            {unreadChatCount > 0 ? <span className="ui-badge ui-badge--info">{unreadChatCount}</span> : null}
          </button>
          <button type="button" className="ui-popover-action" onClick={() => togglePanel("changelog")}>
            <span className="inline-flex items-center gap-2">
              <Newspaper aria-hidden="true" size={15} />
              Novedades del sistema
            </span>
          </button>
          <button
            type="button"
            className="ui-popover-action"
            onClick={() => {
              setActivePanel(null);
              setIsQuickStartModalOpen(true);
            }}
          >
            <span className="inline-flex items-center gap-2">
              <BookOpen aria-hidden="true" size={15} />
              Primeros pasos y guías
            </span>
          </button>
        </div>
      ) : null}

      {activePanel === "changelog" ? (
        <div
          className="ui-card app-topbar-popover fixed inset-x-3 top-14 z-50 max-h-[85vh] overflow-y-auto md:absolute md:inset-x-auto md:right-6 md:top-[calc(100%+8px)] w-auto md:w-full max-w-[460px] space-y-3 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="ui-section-label">Actualizaciones</p>
              <h2 className="mt-1 text-base font-semibold text-slate-900">Novedades del sistema</h2>
            </div>
            <button type="button" className="ui-btn-ghost px-2 py-1 text-xs" onClick={() => setActivePanel(null)}>
              Cerrar
            </button>
          </div>

          {publicChangelogEntries.length ? (
            <div className="max-h-[420px] space-y-3 overflow-auto pr-1">
              {publicChangelogEntries.map((entry) => (
                <article key={entry.version} className="rounded-lg border border-slate-200 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="font-semibold text-slate-900">{entry.title}</h3>
                    <span className="ui-badge ui-badge--info">v{entry.version}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Realizada el {new Date(entry.developedAt).toLocaleDateString("es-AR")}
                    {entry.publishedAt
                      ? ` | Publicada el ${new Date(entry.publishedAt).toLocaleDateString("es-AR")}`
                      : ""}
                  </p>
                  <p className="mt-2 text-sm text-slate-700">{entry.summary}</p>
                  <ul className="mt-2 space-y-1 text-sm text-slate-600">
                    {entry.changes.map((change) => (
                      <li key={change}>• {change}</li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          ) : (
            <div className="ui-empty-state">Todavia no hay actualizaciones publicadas.</div>
          )}
        </div>
      ) : null}



      {activePanel === "tasks" ? (
        <div
          className="ui-card fixed inset-x-3 top-14 z-50 max-h-[85vh] overflow-y-auto md:absolute md:inset-x-auto md:right-6 md:top-[calc(100%+8px)] w-auto md:w-full max-w-[560px] space-y-3 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-slate-900">Tareas del equipo</p>
              <p className="text-xs text-slate-500">Crea tareas y delégalas entre usuarios del comercio.</p>
            </div>
            <button type="button" className="ui-btn-ghost px-2 py-1 text-xs" onClick={() => setActivePanel(null)}>
              Cerrar
            </button>
          </div>

          <div className="grid gap-2 md:grid-cols-2">
            <input
              className="ui-input"
              value={taskTitle}
              onChange={(event) => setTaskTitle(event.target.value)}
              placeholder="Titulo"
            />
            <select
              className="ui-input"
              value={taskAssigneeId}
              onChange={(event) => setTaskAssigneeId(event.target.value)}
            >
              <option value="">Asignar a...</option>
              {usersForAssignments.map((item) => (
                <option key={item.id} value={item.id}>
                  {getDisplayName({ fullName: item.full_name, username: item.username, email: item.email })}
                </option>
              ))}
            </select>
          </div>

          <textarea
            className="ui-input min-h-24"
            value={taskDescription}
            onChange={(event) => setTaskDescription(event.target.value)}
            placeholder="Descripcion de la tarea"
          />

          <div className="flex justify-end">
            <button type="button" className="ui-btn-primary" onClick={createTask}>
              Crear tarea
            </button>
          </div>

          <div className="max-h-64 space-y-2 overflow-y-auto">
            {tasksAssignedToMe.length === 0 ? (
              <div className="ui-empty-state">No tienes tareas asignadas.</div>
            ) : (
              tasksAssignedToMe.map((task) => (
                <div key={task.id} className="rounded-lg border border-slate-200 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{task.title}</p>
                      <p className="text-xs text-slate-500">Asignada por {task.assignedByLabel}</p>
                    </div>
                    <span className={task.status === "pendiente" ? "ui-badge ui-badge--warn" : "ui-badge ui-badge--success"}>
                      {task.status}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-slate-600">{task.description}</p>
                  <div className="mt-2 flex justify-end">
                    <button type="button" className="ui-btn-ghost text-xs" onClick={() => toggleTaskStatus(task.id)}>
                      {task.status === "pendiente" ? "Marcar completada" : "Reabrir"}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}

      {activePanel === "chat" ? (
        <div
          className="ui-card fixed inset-x-3 top-14 z-50 max-h-[85vh] overflow-y-auto md:absolute md:inset-x-auto md:right-6 md:top-[calc(100%+8px)] w-auto md:w-full max-w-[620px] space-y-3 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-slate-900">Chat interno</p>
              <p className="text-xs text-slate-500">Comunicate con usuarios del sistema y revisa lectura/conexion.</p>
            </div>
            <button type="button" className="ui-btn-ghost px-2 py-1 text-xs" onClick={() => setActivePanel(null)}>
              Cerrar
            </button>
          </div>

          <select
            className="ui-input"
            value={chatRecipientId}
            onChange={(event) => setChatRecipientId(event.target.value)}
          >
            <option value="">Selecciona un usuario...</option>
            {usersForAssignments
              .filter((item) => item.id !== currentUserId)
              .map((item) => {
                const label = getDisplayName({
                  fullName: item.full_name,
                  username: item.username,
                  email: item.email,
                });
                const online = isUserOnline(item.id);

                return (
                  <option key={item.id} value={item.id}>
                    {`${label} (${online ? "conectado" : "desconectado"})`}
                  </option>
                );
              })}
          </select>

          <div className="max-h-72 space-y-2 overflow-y-auto rounded-lg border border-slate-200 p-3">
            {!chatRecipient ? (
              <p className="text-xs text-slate-500">Elige un usuario para iniciar la conversacion.</p>
            ) : currentConversation.length === 0 ? (
              <p className="text-xs text-slate-500">Todavia no hay mensajes en esta conversacion.</p>
            ) : (
              currentConversation.map((message) => {
                const isMine = message.senderId === currentUserId;
                const isRead = message.readByUserIds.includes(chatRecipientId);

                return (
                  <div
                    key={message.id}
                    className={`rounded-lg border p-2 text-xs ${
                      isMine ? "border-sky-200 bg-sky-50" : "border-slate-200 bg-white"
                    }`}
                  >
                    <p className="font-semibold text-slate-900">{isMine ? "Tu" : message.senderLabel}</p>
                    <p className="mt-1 text-slate-700">{message.body}</p>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {new Date(message.createdAt).toLocaleTimeString("es-AR", {
                        hour: "2-digit",
                        minute: "2-digit",
                        timeZone: "America/Argentina/Buenos_Aires",
                      })}
                      {isMine ? ` · ${isRead ? "leido" : "enviado"}` : ""}
                    </p>
                  </div>
                );
              })
            )}
          </div>

          <div className="flex items-center gap-2">
            <input
              className="ui-input"
              value={chatText}
              onChange={(event) => setChatText(event.target.value)}
              placeholder="Escribe un mensaje"
            />
            <button type="button" className="ui-btn-primary" onClick={sendChatMessage}>
              Enviar
            </button>
          </div>
        </div>
      ) : null}

      {activePanel === "notifications" ? (
        <div
          className="ui-card fixed inset-x-3 top-14 z-50 max-h-[85vh] overflow-y-auto md:absolute md:inset-x-auto md:right-4 md:top-[calc(100%+8px)] w-auto md:w-full max-w-[420px] space-y-3 shadow-2xl rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
            <div className="flex items-center gap-2">
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">Alertas de Stock</p>
              <span className="ui-badge ui-badge--warn font-mono font-bold">{lowStockProducts.length}</span>
            </div>
            <button type="button" className="ui-btn-ghost px-2 py-1 text-xs" onClick={() => setActivePanel(null)}>
              Cerrar
            </button>
          </div>

          <section className="space-y-2.5">
            {lowStockProducts.length === 0 ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 p-4 text-center">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Sin alertas de stock. Todos los productos tienen stock suficiente.
                </p>
              </div>
            ) : (
              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {lowStockProducts.map((product) => (
                  <div
                    key={product.id}
                    className="rounded-xl border border-amber-300 dark:border-amber-600/70 bg-amber-50 dark:bg-amber-950/40 p-2.5 text-xs transition"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-slate-900 dark:text-slate-100 truncate">{product.name}</p>
                      <span className="font-mono font-black text-rose-600 dark:text-rose-400 shrink-0">
                        Stock: {product.stock_current}
                      </span>
                    </div>
                    {typeof product.stock_min === "number" ? (
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                        Mínimo sugerido: {product.stock_min}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="button"
                className="ui-btn-primary text-xs"
                onClick={() => {
                  navigate(routePaths.stock);
                  setActivePanel(null);
                }}
              >
                Ver módulo Stock
              </button>
            </div>
          </section>
        </div>
      ) : null}

      {activePanel === "user" ? (
        <div
          className="ui-card fixed inset-x-3 top-14 z-50 max-h-[85vh] overflow-y-auto md:absolute md:inset-x-auto md:right-4 md:top-[calc(100%+8px)] w-auto md:w-full max-w-[360px] space-y-3 shadow-2xl rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{user?.fullName ?? "Invitado"}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{user?.email ?? "sin-sesion@local"}</p>
            </div>
            <button
              type="button"
              className="ui-btn-ghost px-2 py-1 text-xs dark:text-slate-200 dark:border-slate-700"
              onClick={() => setActivePanel(null)}
            >
              Cerrar
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className={connectionBadgeClass}>{connectionLabel}</span>
            {totalPendingCount > 0 ? <span className="ui-badge ui-badge--info">Pendientes: {totalPendingCount}</span> : null}
            {isInstalled ? <span className="ui-badge ui-badge--info">App instalada</span> : null}
            <span className="ml-auto inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 dark:border-indigo-500/40 dark:bg-indigo-950/60 dark:text-indigo-300">
              Perfil: {user?.permissionProfileName || permissionProfileName || "Sin perfil"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                clearSyncError();
                void syncNow();
              }}
              className="ui-btn-ghost text-xs"
              disabled={!isOnline || isSyncing || totalPendingCount === 0}
            >
              <RefreshCw aria-hidden="true" className={isSyncing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
              {lastSyncError ? "Reintentar sync" : "Sincronizar"}
            </button>

            {isInstallSupported && canInstall ? (
              <button
                type="button"
                onClick={() => {
                  void installApp().then((accepted) => {
                    if (accepted) {
                      toast.success("App instalada");
                    }
                  });
                }}
                className="ui-btn-ghost text-xs"
                disabled={isInstalling}
              >
                {isInstalling ? "Instalando..." : "Instalar app"}
              </button>
            ) : (
              <div className="rounded-lg border border-slate-200 px-3 py-2 text-center text-xs text-slate-500">
                Instalacion no disponible
              </div>
            )}

          </div>

          <div className="space-y-1.5 border-t border-slate-200/80 pt-2.5 dark:border-slate-800">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Tema del sistema
            </p>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => setTheme("light")}
                className={cn(
                  "flex items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition",
                  theme === "light"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                )}
              >
                <Sun size={13} className="text-amber-500" />
                Claro
              </button>
              <button
                type="button"
                onClick={() => setTheme("midnight")}
                className={cn(
                  "flex items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition",
                  theme === "midnight"
                    ? "bg-slate-900 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                )}
              >
                <MoonStar size={13} className="text-indigo-400" />
                Azul
              </button>
              <button
                type="button"
                onClick={() => setTheme("dark")}
                className={cn(
                  "flex items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition",
                  theme === "dark"
                    ? "bg-slate-900 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                )}
              >
                <Moon size={13} className="text-amber-300" />
                Oscuro
              </button>
            </div>
          </div>

          <div className="space-y-1.5 border-t border-slate-200/80 pt-2 dark:border-slate-800">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Menú lateral
            </p>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => setSidebarTheme("auto")}
                className={cn(
                  "rounded-md px-2 py-1 text-xs font-medium transition text-center",
                  sidebarTheme === "auto"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                )}
                title="Sigue el modo claro/oscuro del sistema automáticamente"
              >
                Auto
              </button>
              <button
                type="button"
                onClick={() => setSidebarTheme("dark")}
                className={cn(
                  "rounded-md px-2 py-1 text-xs font-medium transition text-center",
                  sidebarTheme === "dark"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                )}
                title="Menú lateral siempre oscuro"
              >
                Oscuro
              </button>
              <button
                type="button"
                onClick={() => setSidebarTheme("light")}
                className={cn(
                  "rounded-md px-2 py-1 text-xs font-medium transition text-center",
                  sidebarTheme === "light"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                )}
                title="Menú lateral siempre claro"
              >
                Claro
              </button>
            </div>
          </div>

          <div className="border-t border-slate-200/80 pt-2 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                void authService.signOut();
                clearSession();
                navigate(routePaths.login, { replace: true });
              }}
              className="ui-btn-ghost w-full justify-center text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
            >
              Cerrar sesión
            </button>
          </div>
        </div>
      ) : null}

      <SupportReportModal
        isOpen={isSupportReportModalOpen}
        onClose={() => setIsSupportReportModalOpen(false)}
        adminWhatsAppNumber={env.supportWhatsappPhone}
      />

      <QuickStartGuideModal
        isOpen={isQuickStartModalOpen}
        onClose={() => setIsQuickStartModalOpen(false)}
      />

      {isQuickPriceModalOpen ? (
        <QuickPriceGlobalModal
          open={isQuickPriceModalOpen}
          onClose={() => setIsQuickPriceModalOpen(false)}
        />
      ) : null}

      <PriceUpdateAlertsModal
        open={isPriceAlertsModalOpen}
        alerts={pendingPriceAlerts}
        isSubmitting={isUpdatingPriceAlerts}
        canEditProduct={canEditProducts}
        onEditProduct={(alert) => void handleOpenEditProductFromAlert(alert)}
        onClose={() => setIsPriceAlertsModalOpen(false)}
        onAcknowledgeOne={async (alertId) => {
          if (!tenantId) return;
          setIsUpdatingPriceAlerts(true);
          try {
            const ok = await priceUpdateAlertsService.acknowledgeOne(
              tenantId,
              alertId,
              user?.id ?? null
            );
            if (ok) {
              setPendingPriceAlerts((prev) => prev.filter((a) => a.id !== alertId));
            }
          } finally {
            setIsUpdatingPriceAlerts(false);
          }
        }}
        onAcknowledgeAll={async () => {
          if (!tenantId || !pendingPriceAlerts.length) return;
          setIsUpdatingPriceAlerts(true);
          try {
            const ids = pendingPriceAlerts.map((a) => a.id);
            const ok = await priceUpdateAlertsService.acknowledgeAll(
              tenantId,
              ids,
              user?.id ?? null
            );
            if (ok) {
              setPendingPriceAlerts([]);
              setIsPriceAlertsModalOpen(false);
            }
          } finally {
            setIsUpdatingPriceAlerts(false);
          }
        }}
      />

      {editingAlertProduct && (
        <ProductFormModal
          open={Boolean(editingAlertProduct)}
          mode="edit"
          product={editingAlertProduct.productVm}
          disabled={isSavingAlertProduct}
          categoryOptions={categoryOptions}
          subcategoryOptions={subcategoryOptions}
          onClose={() => setEditingAlertProduct(null)}
          onSubmit={handleSaveEditedProductFromAlert}
        />
      )}
    </header>
  );
};
