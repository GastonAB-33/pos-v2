import { useEffect, useMemo, useState } from "react";
import { LoadingState } from "@/components/ui/UiStates";
import { ModalCloseButton } from "@/components/ui/ModalCloseButton";
import {
  ArrowDownLeft,
  ArrowUpRight,
  DollarSign,
  Lock,
  LockOpen,
  Banknote,
  ChevronDown,
  Coins,
  Clock,
  X,
  Eye,
  EyeOff,
  RefreshCw,
  Users,
  CalendarClock,
  ArrowLeftRight,
  ListFilter,
  CheckCircle2,
} from "lucide-react";
import { usePermissions } from "@/features/auth/hooks/usePermissions";
import { useAuthStore } from "@/features/auth/store/auth.store";
import { useTenant } from "@/features/tenant/hooks/useTenant";
import { CashCloseForm } from "@/modules/caja/components/CashCloseForm";
import { CashDailyTrackingTable } from "@/modules/caja/components/CashDailyTrackingTable";
import {
  formatLocalDateKey,
  formatLocalDateDisplay,
  getShiftLabel,
  formatLocalTime,
} from "@/modules/caja/utils/cash-date.utils";
import { ManualCashMovementModal } from "@/modules/caja/components/ManualCashMovementModal";
import { PurchaseDetailModal } from "@/modules/compras/components/PurchaseDetailModal";
import { CashMovementsTable } from "@/modules/caja/components/CashMovementsTable";
import { CashOpenForm } from "@/modules/caja/components/CashOpenForm";
import { CashSessionCloseDetailModal } from "@/modules/caja/components/CashSessionCloseDetailModal";
import { ReceiptTicketPanel } from "@/modules/comprobantes/components/ReceiptTicketPanel";
import { useCashModule, parseCloseSnapshot } from "@/modules/caja/hooks/useCashModule";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { invoicesService } from "@/services/invoices.service";
import { receiptsService } from "@/services/receipts.service";
import type { CashSession, Invoice, Receipt } from "@/types/entities";

const currency = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  maximumFractionDigits: 2,
});

const formatMoney = (amount: number | null | undefined): string => {
  const num = typeof amount === "number" ? amount : Number(amount) || 0;
  return currency.format(num);
};

const formatDateTime = (dateStr: string | null | undefined): string => {
  if (!dateStr) return "-";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleString("es-AR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return dateStr;
  }
};

export const CajaPage = () => {
  const { tenantId } = useTenant();
  const user = useAuthStore((state) => state.user);
  const { canRead, canWrite } = usePermissions();
  const canReadCaja = canRead("caja");
  const canWriteCaja = canWrite("caja");
  const canWriteManualMovements = canWrite("caja_movimientos_manuales");

  const [isOpenCashModalOpen, setIsOpenCashModalOpen] = useState(false);
  const [isManualMovementModalOpen, setIsManualMovementModalOpen] = useState(false);
  const [manualMovementTab, setManualMovementTab] = useState<"income" | "expense">("income");
  const [isCloseCashModalOpen, setIsCloseCashModalOpen] = useState(false);
  const [closingSessionSnapshot, setClosingSessionSnapshot] = useState<CashSession | null>(null);
  const [closingSummarySnapshot, setClosingSummarySnapshot] = useState<{
    expectedBalance: number;
    expectedCashBalance: number;
    expectedFullBalance: number;
  } | null>(null);
  const [closingIncomeSnapshot, setClosingIncomeSnapshot] = useState<typeof currentSessionIncomeSummary | null>(null);
  const [isCashClosed, setIsCashClosed] = useState(false);
  const [isDailyDetailModalOpen, setIsDailyDetailModalOpen] = useState(false);
  const [openSummaryModal, setOpenSummaryModal] = useState<"incomes" | "expenses" | "total" | null>(
    null
  );
  const [isCurrentAccountModalOpen, setIsCurrentAccountModalOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [isRefreshConfirmed, setIsRefreshConfirmed] = useState(false);
  const [detailDate, setDetailDate] = useState<string | null>(null);
  const [isSaleDocumentModalOpen, setIsSaleDocumentModalOpen] = useState(false);
  const [isSaleDocumentLoading, setIsSaleDocumentLoading] = useState(false);
  const [saleDocumentError, setSaleDocumentError] = useState<string | null>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<Receipt | null>(null);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [saleDocumentInitialTab, setSaleDocumentInitialTab] = useState<"ticket" | "invoice">("ticket");
  const [activeViewTab, setActiveViewTab] = useState<"shift" | "history">("shift");
  const [revealBlindAmounts, setRevealBlindAmounts] = useState(false);
  const [isCloseDetailModalOpen, setIsCloseDetailModalOpen] = useState(false);
  const [selectedCloseSession, setSelectedCloseSession] = useState<CashSession | null>(null);
  const [selectedCloseDateSessions, setSelectedCloseDateSessions] = useState<CashSession[]>([]);
  const [detailSessionId, setDetailSessionId] = useState<string | null>(null);
  const [detailPurchaseId, setDetailPurchaseId] = useState<string | null>(null);
  const [isShiftPopoverOpen, setIsShiftPopoverOpen] = useState(false);
  const [isBillsPopoverOpen, setIsBillsPopoverOpen] = useState(false);
  const [isDeferredOpeningModalOpen, setIsDeferredOpeningModalOpen] = useState(false);

  const {
    currentSession,
    sessionHistory,
    dailyTracking,
    activeShiftMovements,
    paymentMethods,
    bankAccounts,
    saleBankAccountsById,
    usersById,
    saleNumbersById,
    salesById,
    invoicesBySaleId,
    purchasesById,
    suppliersById,
    cashSettings,
    currentSessionSummary,
    currentSessionIncomeSummary,
    getSessionBreakdown,
    getCurrentAccountDailySummary,
    getDailyMovements,
    getSessionMovements,
    getExternalDailyMovements,
    isLoading,
    isBackgroundRefreshing,
    isSubmitting,
    feedback,
    clearFeedback,
    reload,
    openCash,
    closeCash,
    isDeferredOpeningPending,
    completeDeferredOpening,
    updateSessionNotes,
  } = useCashModule(tenantId, user?.id ?? null);

  const handleOpenCloseDetailForDate = (
    date: string | null,
    targetSessionOverride?: CashSession
  ) => {
    if (!date) return;
    const sessionsOnDate = sessionHistory
      .filter((s) => formatLocalDateKey(s.opened_at) === date)
      .sort((a, b) => a.opened_at.localeCompare(b.opened_at));

    const targetSession =
      targetSessionOverride ??
      sessionsOnDate.find((s) => s.status === "closed") ??
      sessionsOnDate[sessionsOnDate.length - 1] ??
      null;

    if (targetSession) {
      setSelectedCloseSession(targetSession);
      setSelectedCloseDateSessions(sessionsOnDate);
      setIsCloseDetailModalOpen(true);
    }
  };

  // Permiso para ver / desenmascarar montos de caja (solo administradores, dueños, supervisores o con permisos privilegiados)
  const canRevealBlindCash = useMemo(() => {
    if (!user) return false;

    const role = (user.role || "").toLowerCase();
    const isPrivilegedRole =
      role === "admin" ||
      role === "owner" ||
      role === "manager" ||
      role === "supervisor" ||
      role === "encargado" ||
      role === "superadmin" ||
      role === "platform_admin";

    const profileName = (user.permissionProfileName || "").toLowerCase();
    const isPrivilegedProfile =
      profileName.includes("admin") ||
      profileName.includes("supervisor") ||
      profileName.includes("encargad") ||
      profileName.includes("gerente") ||
      profileName.includes("dueño");

    const hasPrivilegedPermissions =
      canRead("caja_general") ||
      canRead("auditoria") ||
      canRead("reportes") ||
      canWrite("configuracion") ||
      canRead("usuarios");

    return isPrivilegedRole || isPrivilegedProfile || hasPrivilegedPermissions;
  }, [user, canRead, canWrite]);

  const canDeferCashOpening = canRead("caja_apertura_diferida") || canWrite("caja_apertura_diferida");

  const hasBlindClosePermission = useMemo(() => {
    return Boolean(canRead("caja_cierre_ciego") || canWrite("caja_cierre_ciego"));
  }, [canRead, canWrite]);

  const isBlindModeActive = Boolean(
    Boolean(hasBlindClosePermission)
  );

  const dailySession = useMemo(
    () => currentSession ?? sessionHistory[0] ?? null,
    [currentSession, sessionHistory]
  );

  const dailyDate = dailySession ? formatLocalDateKey(dailySession.opened_at) : null;
  const activeDetailDate = detailDate ?? dailyDate;
  const dailySessionBreakdown = useMemo(
    () => getSessionBreakdown(dailySession?.id ?? null),
    [dailySession?.id, getSessionBreakdown]
  );
  const dailySessionTotals = dailySessionBreakdown?.totalCash ?? {
    openingAmount: dailySession?.opening_amount ?? 0,
    incomes: 0,
    expenses: 0,
    expectedBalance: dailySession?.opening_amount ?? 0,
  };

  const totalIncomes = dailySessionBreakdown?.incomes.total ?? dailySessionTotals.incomes;
  const cashIncomes = dailySessionTotals.incomes;
  const digitalIncomes = Math.max(0, totalIncomes - cashIncomes);

  const totalExpenses = dailySessionBreakdown?.expenses.total ?? dailySessionTotals.expenses;
  const cashExpenses = dailySessionTotals.expenses;
  const digitalExpenses = Math.max(0, totalExpenses - cashExpenses);
  const detailMovements = useMemo(() => {
    const baseMovements = detailSessionId
      ? getSessionMovements(detailSessionId)
      : getDailyMovements(activeDetailDate, "all");
    const selectedSessionObj = detailSessionId
      ? sessionHistory.find((s) => s.id === detailSessionId) ?? null
      : null;
    const externalMovements = getExternalDailyMovements(activeDetailDate, selectedSessionObj);
    if (externalMovements.length === 0) return baseMovements;
    return [...baseMovements, ...externalMovements].sort((a, b) =>
      b.created_at.localeCompare(a.created_at)
    );
  }, [
    detailSessionId,
    activeDetailDate,
    sessionHistory,
    getSessionMovements,
    getDailyMovements,
    getExternalDailyMovements,
  ]);

  const activeDateSessions = useMemo(() => {
    if (!activeDetailDate) return [];
    return sessionHistory
      .filter((s) => formatLocalDateKey(s.opened_at) === activeDetailDate)
      .sort((a, b) => a.opened_at.localeCompare(b.opened_at));
  }, [activeDetailDate, sessionHistory]);
  const currentAccountDailySummary = useMemo(
    () => getCurrentAccountDailySummary(dailyDate),
    [dailyDate, getCurrentAccountDailySummary]
  );

  const dailySessionResponsible = dailySession
    ? usersById[dailySession.opened_by_user_id] ?? dailySession.opened_by_user_id
    : "-";

  useEffect(() => {
    if (isCloseCashModalOpen && !currentSession && !closingSessionSnapshot && !isCashClosed) {
      setIsCloseCashModalOpen(false);
    }
  }, [currentSession, isCloseCashModalOpen, closingSessionSnapshot, isCashClosed]);

  useEffect(() => {
    if (isOpenCashModalOpen && currentSession) {
      setIsOpenCashModalOpen(false);
    }
  }, [currentSession, isOpenCashModalOpen]);

  useEffect(() => {
    if (!dailySession && openSummaryModal) {
      setOpenSummaryModal(null);
    }
  }, [dailySession, openSummaryModal]);

  useEffect(() => {
    if (!isRefreshConfirmed) return;
    const timer = window.setTimeout(() => {
      setIsRefreshConfirmed(false);
    }, 1800);
    return () => {
      window.clearTimeout(timer);
    };
  }, [isRefreshConfirmed]);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => {
      clearFeedback();
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [feedback, clearFeedback]);

  // Tecla ESC para volver un paso atrás cerrando el modal activo
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isCloseDetailModalOpen) {
          e.preventDefault();
          setIsCloseDetailModalOpen(false);
          return;
        }
        if (isSaleDocumentModalOpen) {
          e.preventDefault();
          setIsSaleDocumentModalOpen(false);
          setIsSaleDocumentLoading(false);
          return;
        }
        if (isDailyDetailModalOpen) {
          e.preventDefault();
          setIsDailyDetailModalOpen(false);
          return;
        }
        if (isCurrentAccountModalOpen) {
          e.preventDefault();
          setIsCurrentAccountModalOpen(false);
          return;
        }
        if (openSummaryModal) {
          e.preventDefault();
          setOpenSummaryModal(null);
          return;
        }
        if (isManualMovementModalOpen) {
          e.preventDefault();
          setIsManualMovementModalOpen(false);
          return;
        }
        if (isOpenCashModalOpen) {
          e.preventDefault();
          setIsOpenCashModalOpen(false);
          return;
        }
        if (isCloseCashModalOpen) {
          e.preventDefault();
          setIsCloseCashModalOpen(false);
          return;
        }
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [
    isCloseDetailModalOpen,
    isSaleDocumentModalOpen,
    isDailyDetailModalOpen,
    isCurrentAccountModalOpen,
    openSummaryModal,
    isManualMovementModalOpen,
    isOpenCashModalOpen,
    isCloseCashModalOpen,
  ]);

  const isAnyModalOpen =
    isDailyDetailModalOpen ||
    isCloseDetailModalOpen ||
    isSaleDocumentModalOpen ||
    isCurrentAccountModalOpen ||
    openSummaryModal !== null ||
    isManualMovementModalOpen ||
    isOpenCashModalOpen ||
    isCloseCashModalOpen;

  useBodyScrollLock(isAnyModalOpen);

  const handleRefresh = async () => {
    clearFeedback();
    setIsRefreshing(true);
    try {
      await reload(true);
      setLastUpdatedAt(new Date().toISOString());
      setIsRefreshConfirmed(true);
    } finally {
      setIsRefreshing(false);
    }
  };

  const openDailyDetail = (date: string | null, sessionId?: string) => {
    if (!date) return;
    setDetailDate(date);
    setDetailSessionId(sessionId ?? null);
    setIsDailyDetailModalOpen(true);
  };

  const handleViewSaleDocument = async (
    saleId: string,
    preferredTab: "ticket" | "invoice" = "ticket"
  ) => {
    if (!tenantId) return;

    setIsSaleDocumentModalOpen(true);
    setIsSaleDocumentLoading(true);
    setSaleDocumentError(null);
    setSelectedReceipt(null);
    setSelectedInvoice(null);
    setSaleDocumentInitialTab(preferredTab);

    try {
      const [receipt, invoices] = await Promise.all([
        receiptsService.getBySaleId(tenantId, saleId),
        invoicesService.getBySaleId(tenantId, saleId),
      ]);

      if (!receipt) {
        setSaleDocumentError("No se encontró ticket para esta venta.");
        return;
      }

      const latestInvoice =
        [...invoices].sort((a, b) => b.issue_date.localeCompare(a.issue_date))[0] ?? null;
      setSelectedReceipt(receipt);
      setSelectedInvoice(latestInvoice);
    } catch {
      setSaleDocumentError("No se pudo cargar ticket/factura de la venta.");
    } finally {
      setIsSaleDocumentLoading(false);
    }
  };

  if (!tenantId) {
    return <section className="ui-panel">No hay un comercio activo.</section>;
  }

  if (!canReadCaja) {
    return (
      <section className="ui-panel">No tenés permisos de lectura para este módulo.</section>
    );
  }

  return (
    <div className="ui-page operational-page caja-daily-page flex flex-col space-y-4 w-full min-w-0 max-w-full overflow-x-hidden box-border pb-24 md:pb-6">
      {/* Encabezado Principal Flotante Moderno */}
      <header className="w-full max-w-full min-w-0 box-border flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          {/* Breadcrumbs en mayúsculas con jerarquía */}
          <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wider uppercase">
            <span className="text-slate-400 dark:text-slate-500">CONTABLE</span>
            <span className="text-slate-400 dark:text-slate-500 font-bold">›</span>
            <span className="text-blue-600 dark:text-blue-400 font-bold">CAJA DIARIA</span>
          </div>

          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Caja Diaria
          </h1>
          <p className="mt-0.5 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Control de efectivo, arqueos de turno y movimientos en mostrador.
          </p>
        </div>

        {/* Fila de Botones Píldora Adaptativos para Móvil y Desktop */}
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-1.5 sm:gap-2.5 w-full sm:w-auto min-w-0 max-w-full box-border py-0.5">
          {/* Botón Secundario Píldora Actualizar */}
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={isLoading || isSubmitting || isRefreshing || isBackgroundRefreshing}
            className="w-full min-w-0 sm:w-auto inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-2xl border border-slate-200/90 bg-white px-2 sm:px-3.5 py-1.5 sm:py-2 text-[11px] sm:text-sm font-semibold text-slate-700 shadow-xs hover:border-slate-300 hover:bg-slate-50 active:scale-95 disabled:opacity-50 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-all cursor-pointer overflow-hidden"
            title="Actualizar datos de caja"
          >
            <RefreshCw className={`h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0 text-slate-500 dark:text-slate-400 ${isRefreshing || isBackgroundRefreshing ? "animate-spin" : ""}`} />
            <span className="truncate">Actualizar</span>
          </button>

          {/* Botón Píldora Cta. Cte. */}
          <button
            type="button"
            onClick={() => setIsCurrentAccountModalOpen(true)}
            disabled={isSubmitting || !dailySession}
            className="w-full min-w-0 sm:w-auto inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-2xl border border-slate-200/90 bg-white px-2 sm:px-3.5 py-1.5 sm:py-2 text-[11px] sm:text-sm font-semibold text-slate-700 shadow-xs hover:border-slate-300 hover:bg-slate-50 active:scale-95 disabled:opacity-50 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-all cursor-pointer overflow-hidden"
            title="Cobros y saldos de Cuenta Corriente"
          >
            <Users className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0 text-slate-500 dark:text-slate-400" />
            <span className="truncate">Cta. Cte.</span>
          </button>

          {/* Botón Píldora Revelar / Ocultar A Ciegas */}
          {false && canRevealBlindCash && (
            <button
              type="button"
              onClick={() => setRevealBlindAmounts((prev) => !prev)}
              className="w-full min-w-0 sm:w-auto inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-2xl border border-slate-200/90 bg-white px-2 sm:px-3.5 py-1.5 sm:py-2 text-[11px] sm:text-sm font-semibold text-slate-700 shadow-xs hover:border-slate-300 hover:bg-slate-50 active:scale-95 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-all cursor-pointer overflow-hidden"
            >
              {revealBlindAmounts ? (
                <EyeOff className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0 text-slate-500 dark:text-slate-400" />
              ) : (
                <Eye className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0 text-blue-500 dark:text-blue-400" />
              )}
              <span className="truncate">{revealBlindAmounts ? "Ocultar" : "Revelar"}</span>
            </button>
          )}

          {/* Botón Cerrar Caja Píldora */}
          {currentSession && canWriteCaja && (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                setClosingSessionSnapshot(currentSession);
                setClosingSummarySnapshot({
                  expectedBalance: currentSessionSummary.expectedBalance,
                  expectedCashBalance: currentSessionSummary.expectedCashBalance,
                  expectedFullBalance: currentSessionSummary.expectedFullBalance,
                });
                setClosingIncomeSnapshot(currentSessionIncomeSummary);
                setIsCashClosed(false);
                setIsCloseCashModalOpen(true);
              }}
              className="w-full min-w-0 sm:w-auto inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-2xl bg-rose-600 px-2 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-sm font-semibold text-white shadow-sm shadow-rose-500/25 hover:bg-rose-700 active:scale-95 disabled:opacity-50 transition-all cursor-pointer overflow-hidden"
            >
              <Lock className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
              <span className="truncate">Cerrar caja</span>
            </button>
          )}

          {/* Botón Abrir Caja Píldora */}
          {!currentSession && canWriteCaja && (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setIsOpenCashModalOpen(true)}
              className="w-full min-w-0 sm:w-auto inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-2xl bg-emerald-600 px-2 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-sm font-semibold text-white shadow-sm shadow-emerald-500/25 hover:bg-emerald-700 active:scale-95 disabled:opacity-50 transition-all cursor-pointer overflow-hidden"
            >
              <LockOpen className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
              <span className="truncate">Abrir caja</span>
            </button>
          )}

          {/* Botón Primario Píldora Movimiento Manual */}
          <button
            type="button"
            disabled={
              isSubmitting ||
              !canWriteManualMovements ||
              !currentSession
            }
            title={
              !canWriteManualMovements
                ? "No posees permisos para registrar movimientos manuales de caja"
                : undefined
            }
            onClick={() => {
              setManualMovementTab("income");
              setIsManualMovementModalOpen(true);
            }}
            className="w-full min-w-0 sm:w-auto inline-flex items-center justify-center gap-1 sm:gap-1.5 rounded-2xl bg-blue-600 px-2 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-sm font-semibold text-white shadow-sm shadow-blue-500/25 hover:bg-blue-700 active:scale-95 disabled:opacity-50 transition-all cursor-pointer overflow-hidden"
          >
            <ArrowLeftRight className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
            <span className="truncate">Mov. manual</span>
          </button>
        </div>
      </header>

      <div className="caja-daily-workspace space-y-4">
        {/* Cinta Informativa de Estado de Caja Redondeada 2xl/3xl */}
        <div
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 px-4 sm:px-5 py-3 rounded-2xl sm:rounded-3xl border transition-all duration-200 shadow-xs ${
            isLoading && !currentSession
              ? "bg-white dark:bg-slate-900 border-blue-400/80 dark:border-blue-500/70 ring-1 ring-blue-500/20"
              : currentSession
              ? "bg-white dark:bg-slate-900 border-emerald-400/80 dark:border-emerald-500/70 ring-1 ring-emerald-500/20"
              : "bg-white dark:bg-slate-900 border-amber-400/80 dark:border-amber-500/70 ring-1 ring-amber-500/20"
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 min-w-0">
            {isLoading && !currentSession ? (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border self-start shrink-0 bg-blue-50 text-blue-700 border-blue-300 dark:bg-blue-950/60 dark:text-blue-400 dark:border-blue-800/80">
                <span className="h-2 w-2 rounded-full bg-blue-500 animate-ping" />
                <span>Verificando estado de turno de caja...</span>
              </span>
            ) : (
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border transition-colors self-start shrink-0 ${
                  currentSession
                    ? "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-400 dark:border-emerald-800/80"
                    : "bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-700/80"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    currentSession ? "bg-emerald-500 animate-pulse" : "bg-amber-500"
                  }`}
                />
                {currentSession ? "Caja abierta" : "Sin caja abierta"}
              </span>
            )}

      {isDeferredOpeningPending && currentSession && canWriteCaja && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-5 py-3 rounded-2xl border border-amber-300/90 bg-amber-50/90 dark:border-amber-700/80 dark:bg-amber-950/50 shadow-xs">
          <div className="flex items-start sm:items-center gap-2.5">
            <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
            <div className="text-xs text-amber-900 dark:text-amber-200">
              <span className="font-bold">Conteo inicial de apertura pendiente:</span> La caja inició en $0 para atender rápido. Cuando cuentes el efectivo físico del cajón, cargalo acá y descontaremos automáticamente las ventas previas.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsDeferredOpeningModalOpen(true)}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition active:scale-95 cursor-pointer"
          >
            <Clock className="h-3.5 w-3.5" />
            <span>Completar conteo inicial</span>
          </button>
        </div>
      )}
            {dailySession && (
              <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                <span className="hidden sm:inline text-slate-300 dark:text-slate-600">•</span>
                <span>Responsable de apertura: <strong className="text-slate-800 dark:text-slate-200 font-semibold">{dailySessionResponsible}</strong></span>
                {user?.id && dailySession.opened_by_user_id !== user.id && (
                  <>
                    <span className="text-slate-300 dark:text-slate-600">•</span>
                    <span className="text-blue-600 dark:text-blue-400 font-medium">Operando: <strong>{user.fullName || user.username || "Tú"}</strong></span>
                  </>
                )}
                <span className="text-slate-300 dark:text-slate-600">•</span>
                <span>Desde {formatDateTime(dailySession.opened_at)}</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 shrink-0 self-end sm:self-auto">
            {lastUpdatedAt && (
              <span>Actualizado: {new Date(lastUpdatedAt).toLocaleTimeString("es-AR")}</span>
            )}
          </div>
        </div>

        {/* Feedback / Notifications */}
        {(isRefreshing || isBackgroundRefreshing || lastUpdatedAt || isRefreshConfirmed) && (
          <div className="flex items-center gap-1.5 text-xs px-1">
            {isRefreshing || isBackgroundRefreshing ? (
              <>
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700 dark:border-slate-600 dark:border-t-slate-200" />
                <span className="text-slate-500 dark:text-slate-400">Actualizando datos de caja en segundo plano...</span>
              </>
            ) : (
              <span className={`inline-flex items-center gap-1 ${isRefreshConfirmed ? "text-emerald-600 dark:text-emerald-400 font-semibold" : "text-slate-400 dark:text-slate-500"}`}>
                <CheckCircle2 className="h-3.5 w-3.5" />
                {isRefreshConfirmed ? "Caja actualizada correctamente." : "Caja actualizada."}
                {lastUpdatedAt ? ` ${new Date(lastUpdatedAt).toLocaleTimeString("es-AR")}` : ""}
              </span>
            )}
          </div>
        )}

        {feedback && feedback.type === "error" && (
          <div className="flex items-center justify-between p-3 rounded-xl border text-xs font-semibold bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/80">
            <span>{feedback.message}</span>
            <button
              type="button"
              onClick={clearFeedback}
              className="text-rose-600 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-200 cursor-pointer p-0.5 ml-2"
              aria-label="Cerrar notificación"
            >
              ✕
            </button>
          </div>
        )}

        {/* Panel Principal: Hero Saldo en Mano + Métricas Condensadas */}
        {dailySession ? (
          <div className="w-full max-w-full min-w-0 box-border grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch">
            {/* Tarjeta Hero: Saldo Teórico en Mano (Col 1 a 5 en XL, ancho completo en menores) */}
            <article className="w-full max-w-full min-w-0 box-border xl:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0b1325] p-3.5 sm:p-5 shadow-sm flex flex-col justify-between overflow-hidden">
              <div>
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5 truncate">
                    Efectivo en Caja (Teórico)
                    {isBlindModeActive && (
                      <span className="px-1.5 py-0.5 text-[9px] font-bold rounded-md bg-blue-100 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 shrink-0">
                        A ciegas
                      </span>
                    )}
                  </span>
                  <div className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 shrink-0">
                    <DollarSign className="h-4 w-4" />
                  </div>
                </div>
                <p className="mt-2 text-2xl sm:text-3xl font-black tracking-tight text-emerald-600 dark:text-emerald-400 truncate">
                  {isBlindModeActive ? "$ ••••••••" : formatMoney(dailySessionTotals.expectedBalance)}
                </p>
                {!isBlindModeActive ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 font-medium leading-relaxed min-w-0">
                    <span className="truncate">Apertura {formatMoney(dailySessionTotals.openingAmount)}</span>
                    <span className="text-slate-300 dark:text-slate-600">+</span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold truncate">Efec. +{formatMoney(cashIncomes)}</span>
                    <span className="text-slate-300 dark:text-slate-600">-</span>
                    <span className="text-rose-600 dark:text-rose-400 font-semibold truncate">Egresos -{formatMoney(cashExpenses)}</span>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                    Saldo protegido para arqueo ciego. Se revelará al confirmar el cierre de turno.
                  </p>
                )}
              </div>

              <div className="pt-3 mt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
                {!isBlindModeActive ? (
                  <button
                    type="button"
                    onClick={() => setOpenSummaryModal("total")}
                    className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition underline underline-offset-2 cursor-pointer text-left truncate"
                  >
                    Ver fórmula de cálculo
                  </button>
                ) : (
                  <span className="text-xs text-slate-400 dark:text-slate-500 italic truncate">
                    Fórmula protegida en modo ciego
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => openDailyDetail(dailyDate)}
                  className="text-xs font-semibold text-blue-600 dark:text-sky-400 hover:underline flex items-center gap-1 cursor-pointer text-left shrink-0"
                >
                  <ListFilter size={13} />
                  <span>Auditar movimientos</span>
                </button>
              </div>
            </article>

            {/* Tarjetas Secundarias Condensadas (Col 6 a 12 en XL: 3 columnas) */}
            <div className="w-full max-w-full min-w-0 box-border xl:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {/* Apertura */}
              <article className="w-full max-w-full min-w-0 box-border rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0b1325] p-3 sm:p-3.5 shadow-sm flex flex-col justify-between overflow-hidden">
                <div className="min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
                      Apertura
                    </span>
                    <CalendarClock className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400 shrink-0" />
                  </div>
                  <p className="mt-1.5 sm:mt-2 text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
                    {formatMoney(dailySession.opening_amount)}
                  </p>
                </div>
                <div className="mt-2.5 py-1.5 px-3 text-center text-xs font-medium text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-900/60 rounded-lg border border-slate-100 dark:border-slate-800 truncate">
                  Fondo de inicio
                </div>
              </article>

              {/* Ingresos */}
              <article className="w-full max-w-full min-w-0 box-border rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0b1325] p-3 sm:p-3.5 shadow-sm flex flex-col justify-between overflow-hidden">
                <div className="min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
                      Ingresos
                    </span>
                    <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-500 dark:text-emerald-400 shrink-0" />
                  </div>
                  <p className="mt-1.5 sm:mt-2 text-base sm:text-lg font-bold tracking-tight text-emerald-600 dark:text-emerald-400 truncate">
                    {isBlindModeActive
                      ? "+••••••••"
                      : `+${formatMoney(totalIncomes)}`}
                  </p>
                  {!isBlindModeActive && (
                    <div className="mt-1 flex flex-col gap-0.5 text-[10px] text-slate-500 dark:text-slate-400 min-w-0">
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400 truncate">
                        En efectivo: +{formatMoney(cashIncomes)}
                      </span>
                      {digitalIncomes > 0 && (
                        <span className="text-slate-400 dark:text-slate-500 truncate">
                          Bancos / Digital: +{formatMoney(digitalIncomes)}
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!isBlindModeActive) setOpenSummaryModal("incomes");
                  }}
                  disabled={isBlindModeActive}
                  title={isBlindModeActive ? "Desglose protegido en modo ciego" : undefined}
                  className={`mt-2.5 w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-semibold rounded-lg transition-colors truncate ${
                    isBlindModeActive
                      ? "opacity-60 cursor-not-allowed text-slate-400 dark:text-slate-500 bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700"
                      : "text-emerald-700 dark:text-emerald-300 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/70 border border-emerald-200/80 dark:border-emerald-800/80 cursor-pointer"
                  }`}
                >
                  <span className="truncate">{isBlindModeActive ? "Oculto en caja a ciegas" : "Ver detalle"}</span>
                </button>
              </article>

              {/* Egresos */}
              <article className="w-full max-w-full min-w-0 box-border rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0b1325] p-3 sm:p-3.5 shadow-sm flex flex-col justify-between overflow-hidden">
                <div className="min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
                      Egresos
                    </span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-rose-500 dark:text-rose-400 shrink-0" />
                  </div>
                  <p className="mt-1.5 sm:mt-2 text-base sm:text-lg font-bold tracking-tight text-rose-600 dark:text-rose-400 truncate">
                    {isBlindModeActive
                      ? "-••••••••"
                      : `-${formatMoney(totalExpenses)}`}
                  </p>
                  {!isBlindModeActive && (
                    <div className="mt-1 flex flex-col gap-0.5 text-[10px] text-slate-500 dark:text-slate-400 min-w-0">
                      <span className="font-semibold text-rose-600 dark:text-rose-400 truncate">
                        En efectivo: -{formatMoney(cashExpenses)}
                      </span>
                      {digitalExpenses > 0 && (
                        <span className="text-slate-400 dark:text-slate-500 truncate">
                          Bancos / Débito: -{formatMoney(digitalExpenses)}
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!isBlindModeActive) setOpenSummaryModal("expenses");
                  }}
                  disabled={isBlindModeActive}
                  title={isBlindModeActive ? "Desglose protegido en modo ciego" : undefined}
                  className={`mt-2.5 w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-semibold rounded-lg transition-colors truncate ${
                    isBlindModeActive
                      ? "opacity-60 cursor-not-allowed text-slate-400 dark:text-slate-500 bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700"
                      : "text-rose-700 dark:text-rose-300 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 dark:hover:bg-rose-900/70 border border-rose-200/80 dark:border-rose-800/80 cursor-pointer"
                  }`}
                >
                  <span className="truncate">{isBlindModeActive ? "Oculto en caja a ciegas" : "Ver detalle"}</span>
                </button>
              </article>
            </div>
          </div>
        ) : null}

        {/* Selector de Pestañas: "Turno Actual" vs "Historial de Jornadas" */}
        <div className="w-full max-w-full min-w-0 box-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="w-full sm:w-auto grid grid-cols-2 sm:flex min-w-0 max-w-full box-border rounded-2xl border border-slate-200/90 bg-white p-1 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setActiveViewTab("shift")}
              className={`w-full sm:w-auto min-w-0 inline-flex items-center justify-center gap-1 px-2 sm:px-4 py-2 text-xs font-bold rounded-xl transition-all cursor-pointer overflow-hidden ${
                activeViewTab === "shift"
                  ? "bg-slate-900 text-white shadow-xs dark:bg-slate-100 dark:text-slate-900"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/60"
              }`}
            >
              <span className="truncate sm:hidden">Turno ({currentSession ? activeShiftMovements.length : 0})</span>
              <span className="hidden sm:inline">Movimientos del turno ({currentSession ? activeShiftMovements.length : 0})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveViewTab("history")}
              className={`w-full sm:w-auto min-w-0 inline-flex items-center justify-center gap-1 px-2 sm:px-4 py-2 text-xs font-bold rounded-xl transition-all cursor-pointer overflow-hidden ${
                activeViewTab === "history"
                  ? "bg-slate-900 text-white shadow-xs dark:bg-slate-100 dark:text-slate-900"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/60"
              }`}
            >
              <span className="truncate sm:hidden">Historial ({dailyTracking.length})</span>
              <span className="hidden sm:inline">Historial de jornadas ({dailyTracking.length})</span>
            </button>
          </div>

          {activeViewTab === "shift" && currentSession && (
            <button
              type="button"
              onClick={() => openDailyDetail(dailyDate)}
              className="self-start sm:self-auto inline-flex items-center gap-1.5 rounded-2xl border border-slate-200/90 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 shadow-xs hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 transition-all cursor-pointer shrink-0"
            >
              <ListFilter size={13} className="text-blue-600 dark:text-blue-400" />
              <span>Filtros y auditoría</span>
            </button>
          )}
        </div>

        {/* Vista Condicional: Tabla de Turno Actual vs Historial */}
        {activeViewTab === "shift" ? (
          currentSession ? (
            <div className="w-full max-w-full min-w-0 box-border bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-xs p-3.5 sm:p-5 space-y-3.5 overflow-hidden">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 uppercase tracking-wider">
                    Movimientos en Curso
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Operaciones registradas durante este turno de caja
                  </p>
                </div>
              </div>

              <CashMovementsTable
                movements={activeShiftMovements}
                bankAccounts={bankAccounts}
                saleBankAccountsById={saleBankAccountsById}
                paymentMethods={paymentMethods}
                usersById={usersById}
                saleNumbersById={saleNumbersById}
                purchasesById={purchasesById}
                suppliersById={suppliersById}
                onViewSaleDocument={handleViewSaleDocument}
                onViewPurchaseDetail={(purchaseId) => setDetailPurchaseId(purchaseId)}
                blindMode={isBlindModeActive}
              />
            </div>
          ) : isLoading && !currentSession ? (
            <LoadingState
              message="Cargando estado de la caja diaria..."
              description="Consultando turnos, arqueos y movimientos de caja en curso..."
            />
          ) : (
            <div className="p-8 text-center bg-white dark:bg-[#0b1325] rounded-2xl border border-slate-200 dark:border-slate-800/90 shadow-sm space-y-3">
              <div className="inline-flex p-3 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 border border-amber-200/80 dark:border-amber-800/80">
                <Lock className="h-6 w-6" />
              </div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                No hay un turno de caja abierto en curso
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Los movimientos del turno cerrado se encuentran archivados en el{" "}
                <strong className="text-slate-700 dark:text-slate-200">Historial de Jornadas</strong>.
                Iniciá un nuevo turno para registrar cobros y movimientos en curso.
              </p>
              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveViewTab("history")}
                  className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors cursor-pointer"
                >
                  Ver Historial de Jornadas
                </button>
                {canWriteCaja && (
                  <button
                    type="button"
                    onClick={() => setIsOpenCashModalOpen(true)}
                    className="px-3.5 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 rounded-xl transition-colors cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <LockOpen className="h-3.5 w-3.5" />
                    <span>Abrir caja</span>
                  </button>
                )}
              </div>
            </div>
          )
        ) : (
          isLoading && dailyTracking.length === 0 ? (
            <LoadingState
              message="Cargando historial de cajas diarias..."
              description="Consultando jornadas anteriores, turnos y arqueos..."
            />
          ) : (
            <div className="w-full min-w-0 max-w-full">
              <CashDailyTrackingTable
                rows={dailyTracking}
                usersById={usersById}
                onViewDetail={(date, sessionId) => {
                  openDailyDetail(date, sessionId);
                }}
                onViewCloseDetail={(date, session) => {
                  handleOpenCloseDetailForDate(date, session);
                }}
              />
            </div>
          )
        )}
      </div>


      {/* MODAL: Movimiento Manual */}
      {isManualMovementModalOpen && (
        <ManualCashMovementModal
          isOpen={isManualMovementModalOpen}
          onClose={() => setIsManualMovementModalOpen(false)}
          defaultMode={manualMovementTab}
          paymentMethods={paymentMethods}
          bankAccounts={bankAccounts}
          canWrite={canWriteManualMovements}
        />
      )}

      {/* MODAL: Apertura de Caja */}
      {isOpenCashModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg max-h-[88vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <header className="shrink-0 px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50/70 dark:bg-slate-800/60">
              <div className="flex items-center gap-2">
                <LockOpen className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Apertura de Turno de Caja
                </h3>
              </div>
              <ModalCloseButton onClick={() => setIsOpenCashModalOpen(false)} />
            </header>

            <div className="flex-1 overflow-y-auto p-4">
              <CashOpenForm
                canWrite={canWriteCaja}
                disabled={isSubmitting}
                defaultOpeningAmount={cashSettings.default_opening_amount}
                allowDeferredOpening={canDeferCashOpening}
                onSubmit={async (values) => {
                  await openCash(values);
                  setIsOpenCashModalOpen(false);
                }}
                onCancel={() => setIsOpenCashModalOpen(false)}
              />
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Completar Conteo Inicial Diferido */}
      {isDeferredOpeningModalOpen && currentSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg max-h-[94vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <header className="shrink-0 px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50/70 dark:bg-slate-800/60">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Completar Conteo Inicial de Caja
                </h3>
              </div>
              <ModalCloseButton onClick={() => setIsDeferredOpeningModalOpen(false)} />
            </header>

            <div className="flex-1 overflow-y-auto p-4">
              <CashOpenForm
                canWrite={canWriteCaja}
                disabled={isSubmitting}
                defaultOpeningAmount={0}
                mode="complete_deferred"
                onSubmit={async (values) => {
                  const ok = await completeDeferredOpening(values);
                  if (ok) {
                    setIsDeferredOpeningModalOpen(false);
                  }
                }}
                onCancel={() => setIsDeferredOpeningModalOpen(false)}
              />
            </div>
          </div>
        </div>
      )}
      {/* MODAL: Cierre de Caja */}
      {isCloseCashModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3">
          <div className="w-full max-w-lg max-h-[96vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <header className="shrink-0 px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50/70 dark:bg-slate-800/60">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100">Cierre de Caja y Arqueo de Turno</h3>
              </div>
              <ModalCloseButton
                onClick={() => {
                  setIsCloseCashModalOpen(false);
                  setClosingSessionSnapshot(null);
                  setClosingSummarySnapshot(null);
                  setClosingIncomeSnapshot(null);
                  setIsCashClosed(false);
                }}
              />
            </header>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {(currentSession || closingSessionSnapshot) ? (
                <>
                  {!isBlindModeActive && !isCashClosed && (
                    <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-lg border border-slate-200/70 dark:border-slate-700">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 text-[11px]">Cobros por venta:</span>
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {formatMoney((closingIncomeSnapshot ?? currentSessionIncomeSummary).salePaymentsTotal)}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 text-[11px]">Ingresos manuales:</span>
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {formatMoney((closingIncomeSnapshot ?? currentSessionIncomeSummary).manualIncomesTotal)}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 text-[11px]">Ajustes positivos:</span>
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {formatMoney((closingIncomeSnapshot ?? currentSessionIncomeSummary).positiveAdjustmentsTotal)}
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 text-[11px]">Total ingresos del turno:</span>
                        <p className="font-bold text-emerald-700 dark:text-emerald-400">
                          {formatMoney((closingIncomeSnapshot ?? currentSessionIncomeSummary).totalIncomes)}
                        </p>
                      </div>
                    </div>
                  )}

                  {isDeferredOpeningPending && (
                    <div className="mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-700/80 dark:bg-amber-950/60 dark:text-amber-200">
                      <span>Tenés pendiente cargar el conteo inicial de apertura. Te recomendamos completarlo antes de cerrar para que el arqueo cuadre.</span>
                      <button
                        type="button"
                        onClick={() => {
                          setIsCloseCashModalOpen(false);
                          setIsDeferredOpeningModalOpen(true);
                        }}
                        className="shrink-0 rounded-lg bg-amber-600 hover:bg-amber-700 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                      >
                        Completar conteo primero
                      </button>
                    </div>
                  )}
                  <CashCloseForm
                    canWrite={canWriteCaja}
                    disabled={isSubmitting}
                    expectedBalance={closingSummarySnapshot?.expectedBalance ?? currentSessionSummary.expectedBalance}
                    expectedCashBalance={closingSummarySnapshot?.expectedCashBalance ?? currentSessionSummary.expectedCashBalance}
                    expectedFullBalance={closingSummarySnapshot?.expectedFullBalance ?? currentSessionSummary.expectedFullBalance}
                    reconciliationMode={cashSettings.cash_reconciliation_mode ?? "cash_only"}
                    blindMode={isBlindModeActive}
                    initialNotes={closingSessionSnapshot?.notes ?? currentSession?.notes}
                    onUpdateNotes={updateSessionNotes}
                    onSubmit={async (values) => {
                      const res = await closeCash(values);
                      if (res) {
                        setIsCashClosed(true);
                        setActiveViewTab("history");
                      }
                      return res;
                    }}
                    onCancel={() => {
                      setIsCloseCashModalOpen(false);
                      setClosingSessionSnapshot(null);
                      setClosingSummarySnapshot(null);
                      setClosingIncomeSnapshot(null);
                      setIsCashClosed(false);
                    }}
                  />
                </>
              ) : (
                <div className="p-4 text-center text-xs text-rose-600 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 rounded-lg border border-rose-200 dark:border-rose-800/80">
                  No hay una caja abierta para cerrar.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Resumen de Ingresos / Egresos / Total Esperado */}
      {openSummaryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-md max-h-[88vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <header className="shrink-0 px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50/70 dark:bg-slate-800/60">
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                {openSummaryModal === "incomes"
                  ? "Detalle de Ingresos del Turno"
                  : openSummaryModal === "expenses"
                    ? "Detalle de Egresos del Turno"
                    : "Fórmula de Saldo Teórico Esperado"}
              </h3>
              <ModalCloseButton onClick={() => setOpenSummaryModal(null)} />
            </header>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {dailySessionBreakdown ? (
                openSummaryModal === "incomes" ? (
                  <div className="space-y-2">
                    <div className="flex justify-between items-center pb-2 border-b border-slate-100 dark:border-slate-800 text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Total Ingresos:</span>
                      <span className="font-bold text-emerald-700 dark:text-emerald-400">
                        {formatMoney(dailySessionBreakdown.incomes.total)}
                      </span>
                    </div>

                    {dailySessionBreakdown.incomes.items.length ? (
                      <div className="space-y-1.5 max-h-60 overflow-y-auto">
                        {dailySessionBreakdown.incomes.items.map((item) => (
                          <div
                            key={item.code}
                            className="flex items-center justify-between rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/60 px-3 py-2 text-xs"
                          >
                            <span className="text-slate-700 dark:text-slate-300 font-medium">{item.label}</span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {formatMoney(item.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400 dark:text-slate-500 text-center py-4">
                        No hay ingresos en esta sesión.
                      </p>
                    )}
                  </div>
                ) : openSummaryModal === "expenses" ? (
                  <div className="space-y-2">
                    <div className="flex justify-between items-center pb-2 border-b border-slate-100 dark:border-slate-800 text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Total Egresos:</span>
                      <span className="font-bold text-rose-700 dark:text-rose-400">
                        {formatMoney(dailySessionBreakdown.expenses.total)}
                      </span>
                    </div>

                    {dailySessionBreakdown.expenses.items.length ? (
                      <div className="space-y-1.5 max-h-60 overflow-y-auto">
                        {dailySessionBreakdown.expenses.items.map((item) => (
                          <div
                            key={item.code}
                            className="flex items-center justify-between rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/60 px-3 py-2 text-xs"
                          >
                            <span className="text-slate-700 dark:text-slate-300 font-medium">{item.label}</span>
                            <span className="font-semibold text-rose-700 dark:text-rose-400">
                              -{formatMoney(item.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400 dark:text-slate-500 text-center py-4">
                        No hay egresos en esta sesión.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Cálculo de control para verificar el efectivo real que debe haber en el cajón físico:
                    </p>

                    {/* Arqueo Efectivo Físico */}
                    <div className="space-y-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 p-3.5 text-xs">
                      <div className="flex justify-between text-slate-700 dark:text-slate-300">
                        <span>Fondo inicial de apertura:</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {formatMoney(dailySessionBreakdown.totalCash.openingAmount)}
                        </span>
                      </div>
                      <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                        <span>+ Cobros en efectivo (cajón):</span>
                        <span className="font-semibold">
                          +{formatMoney(dailySessionBreakdown.totalCash.incomes)}
                        </span>
                      </div>
                      <div className="flex justify-between text-rose-700 dark:text-rose-400">
                        <span>- Egresos en efectivo (cajón):</span>
                        <span className="font-semibold">
                          -{formatMoney(dailySessionBreakdown.totalCash.expenses)}
                        </span>
                      </div>
                      <div className="border-t border-slate-200 dark:border-slate-700 pt-2.5 flex justify-between text-xs font-bold text-slate-900 dark:text-slate-100">
                        <span>Efectivo en mano esperado:</span>
                        <span className="text-emerald-700 dark:text-emerald-400 text-sm">
                          {formatMoney(dailySessionBreakdown.totalCash.expectedBalance)}
                        </span>
                      </div>
                    </div>

                    {/* Cobros electrónicos / bancarios */}
                    {((dailySessionBreakdown?.incomes.total ?? 0) - dailySessionBreakdown.totalCash.incomes) > 0 && (
                      <div className="rounded-xl border border-blue-200/70 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20 p-3 text-xs space-y-1.5">
                        <div className="flex justify-between text-slate-600 dark:text-slate-400">
                          <span>Cobros digitales / bancos (no ingresaron a la caja física):</span>
                          <span className="font-semibold text-blue-700 dark:text-blue-300">
                            +{formatMoney((dailySessionBreakdown.incomes.total ?? 0) - dailySessionBreakdown.totalCash.incomes)}
                          </span>
                        </div>
                        <div className="flex justify-between font-bold text-slate-800 dark:text-slate-200 pt-1.5 border-t border-blue-200/60 dark:border-blue-900/50">
                          <span>Recaudación total consolidada (Efectivo + Bancos):</span>
                          <span className="text-slate-900 dark:text-white">
                            {formatMoney(dailySessionBreakdown.incomes.total)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                )
              ) : (
                <p className="text-xs text-slate-400 dark:text-slate-500 text-center py-4">
                  No hay datos disponibles.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Cuenta Corriente */}
      {isCurrentAccountModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-3xl max-h-[88vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <header className="shrink-0 px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50/70 dark:bg-slate-800/60">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Resumen de Cuenta Corriente del Día
                </h3>
              </div>
              <ModalCloseButton onClick={() => setIsCurrentAccountModalOpen(false)} />
            </header>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Jornada analizada:{" "}
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {dailyDate ? new Date(`${dailyDate}T00:00:00`).toLocaleDateString("es-AR") : "-"}
                </span>
              </p>

              {currentAccountDailySummary ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60">
                      <span className="text-[10px] uppercase font-medium text-slate-500 dark:text-slate-400">
                        Clientes con saldo
                      </span>
                      <p className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                        {currentAccountDailySummary.customersCount}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60">
                      <span className="text-[10px] uppercase font-medium text-slate-500 dark:text-slate-400">
                        Débitos del día
                      </span>
                      <p className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                        {formatMoney(currentAccountDailySummary.totalDebitsAmount)}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60">
                      <span className="text-[10px] uppercase font-medium text-slate-500 dark:text-slate-400">
                        Pagos del día
                      </span>
                      <p className="text-base font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                        {formatMoney(currentAccountDailySummary.totalPaymentsAmount)}
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60">
                      <span className="text-[10px] uppercase font-medium text-slate-500 dark:text-slate-400">
                        Saldo global CC
                      </span>
                      <p className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                        {formatMoney(currentAccountDailySummary.totalCurrentBalance)}
                      </p>
                    </div>
                  </div>

                  {currentAccountDailySummary.customers.length ? (
                    <div className="max-h-60 overflow-auto rounded-lg border border-slate-200/80 dark:border-slate-800">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 dark:bg-slate-900 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                          <tr>
                            <th className="py-2 px-3">Cliente</th>
                            <th className="py-2 px-3 text-right">Débitos</th>
                            <th className="py-2 px-3 text-right">Pagos</th>
                            <th className="py-2 px-3 text-right">Neto día</th>
                            <th className="py-2 px-3 text-right">Saldo total</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900/60">
                          {currentAccountDailySummary.customers.map((c) => (
                            <tr key={c.customerId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors">
                              <td className="py-2 px-3 font-medium text-slate-800 dark:text-slate-200">
                                {c.customerName}
                              </td>
                              <td className="py-2 px-3 text-right font-medium text-slate-700 dark:text-slate-300">
                                {formatMoney(c.dailyDebitsAmount)}
                              </td>
                              <td className="py-2 px-3 text-right font-medium text-emerald-600 dark:text-emerald-400">
                                {formatMoney(c.dailyPaymentsAmount)}
                              </td>
                              <td className="py-2 px-3 text-right font-medium text-slate-800 dark:text-slate-200">
                                {formatMoney(c.dailyNetAmount)}
                              </td>
                              <td className="py-2 px-3 text-right font-bold text-slate-900 dark:text-slate-100">
                                {formatMoney(c.currentBalance)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="p-6 text-center text-xs text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-800/40 rounded-lg border border-slate-200/70 dark:border-slate-800">
                      No hay registros de cuenta corriente para esta jornada.
                    </div>
                  )}
                </>
              ) : (
                <div className="p-6 text-center text-xs text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-800/40 rounded-lg border border-slate-200/70 dark:border-slate-800">
                  No hay datos disponibles para calcular el resumen de cuenta corriente.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Detalle de Caja Unificado (Arqueo de Cierre + Movimientos de la Jornada) */}
      {isDailyDetailModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-2 sm:p-4 overscroll-contain animate-in fade-in duration-150"
          onTouchMove={(e) => {
            if (e.target === e.currentTarget) {
              e.preventDefault();
            }
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setIsDailyDetailModalOpen(false);
              setIsBillsPopoverOpen(false);
              setIsShiftPopoverOpen(false);
            }
          }}
        >
          <div className="w-full max-w-5xl h-[92vh] sm:h-auto sm:max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden overscroll-contain">
            {/* 1. CABECERA: TÍTULO, CRUZ DE CERRAR INAMOVIBLE Y SELECTOR ADAPTATIVO DE TURNOS */}
            <header className="shrink-0 px-3.5 sm:px-5 py-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/60 space-y-2.5">
              {/* FILA 1: Título e ícono a la izquierda + Botón cerrar inamovible y visible a la derecha */}
              <div className="flex items-center justify-between gap-3 w-full">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 border border-blue-200/80 dark:border-blue-800/80 shrink-0">
                    <CalendarClock className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5 truncate">
                      <span>Detalle de Caja</span>
                      <span className="text-xs font-normal text-slate-400">·</span>
                      <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                        {activeDetailDate ? formatLocalDateDisplay(activeDetailDate) : "-"}
                      </span>
                    </h3>
                    <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                      Arqueo de cierre y registro de movimientos
                    </p>
                  </div>
                </div>

                <div className="shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setIsDailyDetailModalOpen(false);
                      setIsBillsPopoverOpen(false);
                      setIsShiftPopoverOpen(false);
                    }}
                    className="h-8 w-8 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center transition shadow-2xs cursor-pointer"
                    title="Cerrar detalle de caja"
                    aria-label="Cerrar modal"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              {/* FILA 2: SELECTOR ADAPTATIVO DE TURNOS (en su propia fila scrollable si hay múltiples turnos) */}
              {activeDateSessions.length > 1 && (
                <div className="w-full overflow-x-auto no-scrollbar pt-0.5">
                  {activeDateSessions.length <= 3 ? (
                    /* Si son 1 a 3 turnos: Pastillitas directas a un clic */
                    <div className="inline-flex items-center gap-1 bg-white dark:bg-slate-900/90 p-1 rounded-xl border border-slate-200 dark:border-slate-700/80 shadow-2xs">
                      <button
                        type="button"
                        onClick={() => {
                          setDetailSessionId(null);
                          setIsBillsPopoverOpen(false);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                          !detailSessionId
                            ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-2xs"
                            : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                        }`}
                      >
                        Toda la jornada
                      </button>
                      {activeDateSessions.map((s, sIdx) => {
                        const sInfo = getShiftLabel(s.opened_at, sIdx);
                        const isSelected = detailSessionId === s.id;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => {
                              setDetailSessionId(s.id);
                              setIsBillsPopoverOpen(false);
                            }}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                              isSelected
                                ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 shadow-2xs"
                                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                            }`}
                          >
                            <span>{sInfo.label}</span>
                            <span className="font-mono text-[10px] opacity-70">
                              ({formatLocalTime(s.opened_at)})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    /* Si son 4 o más turnos: Selector desplegable compacto flotante (Popover) */
                    <div className="relative inline-block">
                      <button
                        type="button"
                        onClick={() => {
                          setIsShiftPopoverOpen(!isShiftPopoverOpen);
                          setIsBillsPopoverOpen(false);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 shadow-2xs transition cursor-pointer"
                      >
                        <Clock size={13} className="text-blue-500" />
                        <span>
                          {detailSessionId
                            ? (() => {
                                const activeS = activeDateSessions.find((s) => s.id === detailSessionId);
                                return activeS
                                  ? `${getShiftLabel(activeS.opened_at).label} (${formatLocalTime(activeS.opened_at)})`
                                  : "Turno seleccionado";
                              })()
                            : `Toda la jornada (${activeDateSessions.length} turnos)`}
                        </span>
                        <ChevronDown size={13} className="text-slate-400" />
                      </button>

                      {isShiftPopoverOpen && (
                        <div className="absolute left-0 sm:right-0 sm:left-auto top-full mt-1.5 z-50 w-72 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl p-2 space-y-1 animate-in fade-in zoom-in-95">
                          <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            Seleccionar turno a auditar:
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setDetailSessionId(null);
                              setIsShiftPopoverOpen(false);
                              setIsBillsPopoverOpen(false);
                            }}
                            className={`w-full text-left px-3 py-2 rounded-lg text-xs font-bold transition flex items-center justify-between cursor-pointer ${
                              !detailSessionId
                                ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                                : "hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                            }`}
                          >
                            <span>Toda la jornada (Consolidado)</span>
                            <span className="text-[10px] opacity-75">
                              {getDailyMovements(activeDetailDate, "all").length} movs
                            </span>
                          </button>
                          {activeDateSessions.map((s, sIdx) => {
                            const sInfo = getShiftLabel(s.opened_at, sIdx);
                            const isSel = detailSessionId === s.id;
                            const shiftMovsCount = getSessionMovements(s.id).length;
                            return (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => {
                                  setDetailSessionId(s.id);
                                  setIsShiftPopoverOpen(false);
                                  setIsBillsPopoverOpen(false);
                                }}
                                className={`w-full text-left px-3 py-2 rounded-lg text-xs font-bold transition flex items-center justify-between cursor-pointer ${
                                  isSel
                                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                                    : "hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                                }`}
                              >
                                <div>
                                  <p className="font-bold text-xs">{sInfo.label}</p>
                                  <p className="text-[10px] opacity-70 font-normal">
                                    {formatLocalTime(s.opened_at)} -{" "}
                                    {s.closed_at ? formatLocalTime(s.closed_at) : "En curso"} ·{" "}
                                    {usersById[s.opened_by_user_id] ?? "Cajero"}
                                  </p>
                                </div>
                                <span className="px-1.5 py-0.2 rounded bg-slate-200 dark:bg-slate-700 text-[10px]">
                                  {shiftMovsCount}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </header>

            {/* 2. FRANJA SUPERIOR COMPACTA: RESUMEN DE CIERRE / ARQUEO Y POPOVER DE BILLETES */}
            {(() => {
              const activeModalSession = detailSessionId
                ? activeDateSessions.find((s) => s.id === detailSessionId) ?? null
                : activeDateSessions.find((s) => s.status === "closed") ??
                  activeDateSessions[activeDateSessions.length - 1] ??
                  null;

              const { snapshot: activeModalSnapshot, cleanNotes: activeModalNotes } = parseCloseSnapshot(
                activeModalSession?.notes
              );

              const modalOpeningAmount = activeModalSession?.opening_amount ?? 0;
              const modalRealAmount =
                activeModalSession?.closing_amount ?? activeModalSnapshot?.realAmount ?? 0;
              const modalExpectedAmount =
                activeModalSession?.expected_closing_amount ?? activeModalSnapshot?.expectedAmount ?? 0;
              const modalDifference =
                activeModalSession?.closing_difference ??
                activeModalSnapshot?.difference ??
                Number((modalRealAmount - modalExpectedAmount).toFixed(2));

              const openingBillCounts =
                activeModalSnapshot?.openingBillCounts ??
                (activeModalSession?.opening_bill_counts as Record<number, number> | undefined);
              const openingCoinsAmount =
                activeModalSnapshot?.openingCoinsAmount ?? activeModalSession?.opening_coins_amount ?? 0;
              const hasOpeningBillBreakdown =
                Boolean(openingBillCounts && Object.values(openingBillCounts).some((c) => Number(c) > 0)) ||
                openingCoinsAmount > 0;

              const billCounts =
                activeModalSnapshot?.billCounts ??
                (activeModalSession?.closing_bill_counts as Record<number, number> | undefined);
              const coinsAmount =
                activeModalSnapshot?.coinsAmount ?? activeModalSession?.closing_coins_amount ?? 0;
              const hasBillBreakdown =
                Boolean(billCounts && Object.values(billCounts).some((c) => Number(c) > 0)) ||
                coinsAmount > 0;

              const BILL_DENOMINATIONS = [20000, 10000, 2000, 1000, 500, 200, 100, 50, 20, 10] as const;
              const totalOpeningBillsCounted = hasOpeningBillBreakdown
                ? BILL_DENOMINATIONS.reduce(
                    (acc, denom) => acc + denom * (Number(openingBillCounts?.[denom]) || 0),
                    0
                  ) + openingCoinsAmount
                : modalOpeningAmount;
              const totalBillsCounted = hasBillBreakdown
                ? BILL_DENOMINATIONS.reduce(
                    (acc, denom) => acc + denom * (Number(billCounts?.[denom]) || 0),
                    0
                  ) + coinsAmount
                : modalRealAmount;

              const renderBillsTable = (
                counts: Record<number, number> | undefined,
                coins: number,
                total: number,
                hasBreakdown: boolean,
                emptyMessage: string,
                totalLabel: string
              ) =>
                hasBreakdown ? (
                  <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden text-xs">
                    <table className="w-full">
                      <thead className="bg-slate-50/90 dark:bg-slate-800/80 text-[10px] uppercase font-bold text-slate-400">
                        <tr>
                          <th className="py-1.5 px-2.5 text-left">Billetes</th>
                          <th className="py-1.5 px-2 text-center">Cant.</th>
                          <th className="py-1.5 px-2.5 text-right">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {BILL_DENOMINATIONS.map((denom) => {
                          const count = Number(counts?.[denom]) || 0;
                          if (count === 0) return null;
                          return (
                            <tr key={denom}>
                              <td className="py-1.5 px-2.5 font-semibold text-slate-700 dark:text-slate-300">
                                ${denom.toLocaleString("es-AR")}
                              </td>
                              <td className="py-1.5 px-2 text-center font-mono text-slate-500 dark:text-slate-400">
                                {count}
                              </td>
                              <td className="py-1.5 px-2.5 text-right font-mono font-bold text-slate-900 dark:text-slate-100">
                                {formatMoney(count * denom)}
                              </td>
                            </tr>
                          );
                        })}
                        {coins > 0 && (
                          <tr>
                            <td className="py-1.5 px-2.5 font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                              <Coins size={11} className="text-amber-500" />
                              <span>Monedas</span>
                            </td>
                            <td className="py-1.5 px-2 text-center text-slate-400 font-mono">-</td>
                            <td className="py-1.5 px-2.5 text-right font-mono font-bold text-slate-900 dark:text-slate-100">
                              {formatMoney(coins)}
                            </td>
                          </tr>
                        )}
                      </tbody>
                      <tfoot className="bg-slate-50/90 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 font-bold">
                        <tr>
                          <td colSpan={2} className="py-2 px-2.5 text-slate-700 dark:text-slate-300">
                            {totalLabel}
                          </td>
                          <td className="py-2 px-2.5 text-right font-mono text-emerald-600 dark:text-emerald-400">
                            {formatMoney(total)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 py-4 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800">
                    {emptyMessage}
                  </p>
                );

              const openedByName = activeModalSession
                ? usersById[activeModalSession.opened_by_user_id] ?? activeModalSession.opened_by_user_id
                : "-";
              const closedByName = activeModalSession?.closed_by_user_id
                ? usersById[activeModalSession.closed_by_user_id] ?? activeModalSession.closed_by_user_id
                : null;

              return (
                <div className="relative shrink-0 px-4 sm:px-5 py-2.5 bg-slate-50/90 dark:bg-slate-800/50 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-3.5 sm:gap-5">
                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                        Apertura
                      </span>
                      <span className="font-mono font-bold text-blue-600 dark:text-blue-400 text-sm">
                        {formatMoney(modalOpeningAmount)}
                      </span>
                    </div>

                    <div className="pl-3 sm:pl-4 border-l border-slate-200 dark:border-slate-700">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                        Esperado (Sistema)
                      </span>
                      <span className="font-mono font-bold text-slate-900 dark:text-slate-100 text-sm">
                        {formatMoney(modalExpectedAmount)}
                      </span>
                    </div>

                    <div className="pl-3 sm:pl-4 border-l border-slate-200 dark:border-slate-700">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                        Real Contado
                      </span>
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 text-sm">
                        {activeModalSession?.status === "open" && !activeModalSession.closing_amount
                          ? "En curso"
                          : formatMoney(modalRealAmount)}
                      </span>
                    </div>

                    <div className="pl-3 sm:pl-4 border-l border-slate-200 dark:border-slate-700">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                        Diferencia
                      </span>
                      <span
                        className={`font-mono font-black text-sm ${
                          modalDifference === 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : modalDifference > 0
                            ? "text-blue-600 dark:text-blue-400"
                            : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {modalDifference > 0
                          ? `+${formatMoney(modalDifference)} (Sobrante)`
                          : modalDifference < 0
                          ? `${formatMoney(modalDifference)} (Faltante)`
                          : "Exacta ($0,00)"}
                      </span>
                    </div>

                    {activeModalSession && (
                      <div className="hidden md:block pl-3 sm:pl-4 border-l border-slate-200 dark:border-slate-700 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>
                          Abierta por:{" "}
                          <strong className="text-slate-700 dark:text-slate-200">{openedByName}</strong>
                          <span className="font-mono text-[10px] opacity-75 ml-1">
                            ({formatLocalTime(activeModalSession.opened_at)})
                          </span>
                        </span>
                        {closedByName && (
                          <span>
                            {" "}· Cerrada por:{" "}
                            <strong className="text-slate-700 dark:text-slate-200">{closedByName}</strong>
                            <span className="font-mono text-[10px] opacity-75 ml-1">
                              ({formatLocalTime(activeModalSession.closed_at)})
                            </span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* BOTÓN Y PANEL FLOTANTE (POPOVER) DE BILLETES - NO EMPUJA LA TABLA */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setIsBillsPopoverOpen(!isBillsPopoverOpen);
                        setIsShiftPopoverOpen(false);
                      }}
                      className={`h-7 inline-flex items-center gap-1.5 px-3 text-xs font-bold rounded-lg border transition shadow-2xs cursor-pointer ${
                        isBillsPopoverOpen
                          ? "bg-emerald-600 text-white border-emerald-600 dark:bg-emerald-500 dark:border-emerald-500"
                          : "bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/60"
                      }`}
                      title="Ver conteo y desglose de billetes"
                    >
                      <Banknote size={14} />
                      <span>Conteo de billetes</span>
                      <ChevronDown
                        size={12}
                        className={`transition-transform duration-150 ${
                          isBillsPopoverOpen ? "rotate-180" : ""
                        }`}
                      />
                    </button>

                    {/* MODAL CENTRADO DE CONTEO DE BILLETES (APERTURA + CIERRE) */}
                    {isBillsPopoverOpen && (
                      <div
                        className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3 sm:p-4 animate-in fade-in duration-150"
                        onClick={(e) => {
                          if (e.target === e.currentTarget) setIsBillsPopoverOpen(false);
                        }}
                      >
                        <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
                          <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200/80 dark:border-slate-800">
                            <div className="flex items-center gap-2.5">
                              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400 dark:border-emerald-800">
                                <Banknote size={18} />
                              </div>
                              <div>
                                <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                                  Desglose Físico de Billetes (Apertura y Cierre)
                                </h3>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                  Comparativa del conteo inicial al abrir la caja y el arqueo final al cerrarla.
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setIsBillsPopoverOpen(false)}
                              className="p-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                            >
                              <X size={16} />
                            </button>
                          </div>

                          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                              {/* Columna 1: Apertura */}
                              <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-3.5 space-y-3">
                                <div className="flex items-center justify-between border-b border-slate-200/70 dark:border-slate-800 pb-2">
                                  <div>
                                    <span className="text-[10px] uppercase font-bold tracking-wider text-blue-600 dark:text-blue-400 block">
                                      Apertura de Caja
                                    </span>
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                      {openedByName}
                                      {activeModalSession ? ` (${formatLocalTime(activeModalSession.opened_at)})` : ""}
                                    </span>
                                  </div>
                                  <span className="font-mono text-sm font-black text-blue-600 dark:text-blue-400">
                                    {formatMoney(modalOpeningAmount)}
                                  </span>
                                </div>

                                {renderBillsTable(
                                  openingBillCounts,
                                  openingCoinsAmount,
                                  totalOpeningBillsCounted,
                                  hasOpeningBillBreakdown,
                                  "Apertura directa sin conteo desglosado de billetes.",
                                  "Total Apertura:"
                                )}
                              </div>

                              {/* Columna 2: Cierre */}
                              <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-3.5 space-y-3">
                                <div className="flex items-center justify-between border-b border-slate-200/70 dark:border-slate-800 pb-2">
                                  <div>
                                    <span className="text-[10px] uppercase font-bold tracking-wider text-emerald-600 dark:text-emerald-400 block">
                                      Cierre de Caja
                                    </span>
                                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                      {closedByName
                                        ? `${closedByName} (${formatLocalTime(activeModalSession?.closed_at)})`
                                        : "Turno en curso"}
                                    </span>
                                  </div>
                                  <span className="font-mono text-sm font-black text-emerald-600 dark:text-emerald-400">
                                    {activeModalSession?.status === "open" && !activeModalSession.closing_amount
                                      ? "En curso"
                                      : formatMoney(modalRealAmount)}
                                  </span>
                                </div>

                                {renderBillsTable(
                                  billCounts,
                                  coinsAmount,
                                  totalBillsCounted,
                                  hasBillBreakdown,
                                  activeModalSession?.status === "open"
                                    ? "La caja aún está abierta (sin conteo de cierre)."
                                    : "Cierre directo sin conteo desglosado de billetes.",
                                  "Total Contado:"
                                )}
                              </div>
                            </div>

                            {activeModalNotes && (
                              <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 text-xs text-slate-600 dark:text-slate-300">
                                <strong className="block text-slate-800 dark:text-slate-100 mb-0.5">
                                  Observaciones:
                                </strong>
                                <p className="whitespace-pre-wrap">{activeModalNotes}</p>
                              </div>
                            )}
                          </div>

                          <div className="flex justify-end border-t border-slate-200/80 dark:border-slate-800 px-5 py-3 bg-slate-50/50 dark:bg-slate-900/50">
                            <button
                              type="button"
                              onClick={() => setIsBillsPopoverOpen(false)}
                              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition cursor-pointer"
                            >
                              Cerrar
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* 3. TABLA DE MOVIMIENTOS EN EL RESTO DE LA PANTALLA */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-2.5 sm:p-4 space-y-3 touch-pan-y">
              {isLoading && detailMovements.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Cargando movimientos...
                </div>
              ) : (
                <CashMovementsTable
                  movements={detailMovements}
                  bankAccounts={bankAccounts}
                  saleBankAccountsById={saleBankAccountsById}
                  paymentMethods={paymentMethods}
                  usersById={usersById}
                  saleNumbersById={saleNumbersById}
                  salesById={salesById}
                  invoicesBySaleId={invoicesBySaleId}
                  purchasesById={purchasesById}
                  suppliersById={suppliersById}
                  onViewSaleDocument={handleViewSaleDocument}
                  onViewPurchaseDetail={(purchaseId) => setDetailPurchaseId(purchaseId)}
                  blindMode={isBlindModeActive && activeDetailDate === dailyDate}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Comprobante / Ticket / Factura */}
      {isSaleDocumentModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-2xl max-h-[88vh] flex flex-col bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-100 dark:border-slate-800 overflow-hidden">
            <header className="shrink-0 px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50/70 dark:bg-slate-800/60">
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-100">Comprobante de Venta</h3>
              <ModalCloseButton
                onClick={() => {
                  setIsSaleDocumentModalOpen(false);
                  setIsSaleDocumentLoading(false);
                  setSaleDocumentError(null);
                  setSelectedReceipt(null);
                  setSelectedInvoice(null);
                }}
              />
            </header>

            <div className="flex-1 overflow-y-auto p-4">
              {isSaleDocumentLoading ? (
                <div className="py-8">
                  <LoadingState message="Cargando comprobante de venta..." />
                </div>
              ) : saleDocumentError ? (
                <div className="p-4 text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 rounded-lg border border-rose-200 dark:border-rose-800/80">
                  {saleDocumentError}
                </div>
              ) : selectedReceipt ? (
                <ReceiptTicketPanel
                  receipt={selectedReceipt}
                  invoice={selectedInvoice}
                  mode={saleDocumentInitialTab === "invoice" ? "invoice" : "both"}
                  onClose={() => {
                    setIsSaleDocumentModalOpen(false);
                    setSelectedReceipt(null);
                    setSelectedInvoice(null);
                  }}
                />
              ) : (
                <div className="p-8 text-center text-xs text-slate-400 dark:text-slate-500">
                  No hay comprobante disponible.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Detalle de Cierre de Caja (Arqueo y Desglose de Billetes) */}
      <CashSessionCloseDetailModal
        isOpen={isCloseDetailModalOpen}
        session={selectedCloseSession}
        availableSessions={selectedCloseDateSessions}
        onClose={() => {
          setIsCloseDetailModalOpen(false);
          setSelectedCloseDateSessions([]);
        }}
        usersById={usersById}
      />

      {/* MODAL: Detalle de Compra a Proveedor desde Caja */}
      <PurchaseDetailModal
        open={Boolean(detailPurchaseId)}
        tenantId={tenantId}
        purchase={detailPurchaseId ? purchasesById[detailPurchaseId] ?? null : null}
        supplierName={
          detailPurchaseId && purchasesById[detailPurchaseId]?.supplier_id
            ? suppliersById[purchasesById[detailPurchaseId].supplier_id]?.name
            : undefined
        }
        usersById={usersById}
        onClose={() => setDetailPurchaseId(null)}
      />
    </div>
  );
};
