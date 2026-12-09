import { useCallback, useEffect, useMemo, useState } from "react";
import { auditService } from "@/services/audit.service";
import { bankAccountMovementsService } from "@/services/bank-account-movements.service";
import { cashService } from "@/services/cash.service";
import { generalCashService } from "@/services/general-cash.service";
import { offlineService } from "@/services/offline.service";
import { normalizePaymentMethodCode } from "@/services/payment-methods.service";
import { useCashStore } from "@/modules/caja/store/cash.store";
import { useAuthStore } from "@/features/auth/store/auth.store";
import {
  formatLocalDateKey,
  getShiftLabel,
  formatLocalTime,
  type ShiftPeriod,
} from "@/modules/caja/utils/cash-date.utils";
import type {
  CashMovement,
  CashSession,
} from "@/types/entities";
import type {
  CashMovementValues,
  CloseCashValues,
  OpenCashValues,
} from "@/modules/caja/schemas/cash.schemas";

type FeedbackType = "success" | "error";

interface CashFeedback {
  type: FeedbackType;
  message: string;
}

type CashMovementFilter = "all" | CashMovement["movement_type"];

export interface CashDailyShiftSummary {
  session: CashSession;
  shiftLabel: string;
  period: ShiftPeriod;
  timeRange: string;
  openedByUserId: string;
  closedByUserId: string | null;
  status: CashSession["status"];
  openingAmount: number;
  incomes: number;
  expenses: number;
  expectedBalance: number;
  realClosingAmount: number | null;
  differenceAmount: number | null;
  movementsCount: number;
  saleMovementsCount: number;
  manualMovementsCount: number;
}

export interface CashDailyTrackingRow {
  date: string;
  sessionsCount: number;
  openSessionsCount: number;
  openingAmount: number;
  incomes: number;
  expenses: number;
  expectedClosingAmount: number;
  realClosingAmount: number;
  differenceAmount: number;
  saleMovementsCount: number;
  manualMovementsCount: number;
  shifts: CashDailyShiftSummary[];
  sessions: CashSession[];
}

export interface CashCloseSnapshot {
  billCounts?: Record<number, number>;
  coinsAmount?: number;
  openingBillCounts?: Record<number, number>;
  openingCoinsAmount?: number;
  expectedAmount?: number;
  expectedCashAmount?: number;
  expectedFullAmount?: number;
  realAmount?: number;
  difference?: number;
  reconciliationMode?: "cash_only" | "full";
  userNotes?: string;
  deferredOpeningPending?: boolean;
  deferredOpeningCompletedAt?: string;
  deferredOpeningCountedTotal?: number;
  deferredOpeningNetCashDelta?: number;
}

export const serializeCloseSnapshot = (
  snapshot: CashCloseSnapshot,
  userNotes?: string | null
): string => {
  const json = JSON.stringify(snapshot);
  const cleanNotes = userNotes?.trim() || "";
  return `<!--SNAPSHOT:${json}-->${cleanNotes}`;
};

export const parseCloseSnapshot = (
  notes: string | null | undefined
): { snapshot: CashCloseSnapshot | null; cleanNotes: string } => {
  if (!notes) return { snapshot: null, cleanNotes: "" };
  const match = notes.match(/<!--SNAPSHOT:(.*?)-->([\s\S]*)/);
  if (match) {
    try {
      const snapshot = JSON.parse(match[1]) as CashCloseSnapshot;
      return { snapshot, cleanNotes: match[2]?.trim() || "" };
    } catch {
      return { snapshot: null, cleanNotes: notes };
    }
  }
  return { snapshot: null, cleanNotes: notes };
};

interface CashSessionComputedSummary {
  openingAmount: number;
  incomes: number;
  expenses: number;
  cashIncomes: number;
  cashExpenses: number;
  expectedBalance: number;
  expectedCashBalance: number;
  expectedFullBalance: number;
  saleMovementsCount: number;
  manualMovementsCount: number;
  salePaymentsTotal: number;
  cashSalesTotal: number;
  manualIncomesTotal: number;
  positiveAdjustmentsTotal: number;
  negativeAdjustmentsTotal: number;
}

export interface CashCloseResult {
  session: CashSession | null;
  expectedAmount: number;
  realAmount: number;
  difference: number;
  salePaymentsTotal: number;
  cashSalesTotal: number;
  totalIncomes: number;
  reconciliationMode?: "cash_only" | "full";
  userNotes?: string;
  deferredOpeningPending?: boolean;
  deferredOpeningCompletedAt?: string;
  deferredOpeningCountedTotal?: number;
  deferredOpeningNetCashDelta?: number;
}

export interface CashBreakdownItem {
  code: string;
  label: string;
  amount: number;
  movementsCount: number;
}

export interface CashSessionBreakdown {
  sessionId: string;
  incomes: {
    total: number;
    items: CashBreakdownItem[];
  };
  expenses: {
    total: number;
    items: CashBreakdownItem[];
  };
  totalCash: {
    openingAmount: number;
    incomes: number;
    expenses: number;
    expectedBalance: number;
  };
}

export interface CurrentAccountDailyCustomerSummary {
  customerId: string;
  customerName: string;
  dailyDebitsAmount: number;
  dailyPaymentsAmount: number;
  dailyAdjustmentsAmount: number;
  dailyNetAmount: number;
  currentBalance: number;
  movementsCount: number;
}

export interface CurrentAccountDailySummary {
  date: string;
  totalDebitsAmount: number;
  totalPaymentsAmount: number;
  totalAdjustmentsAmount: number;
  totalNetAmount: number;
  totalCurrentBalance: number;
  customersCount: number;
  customers: CurrentAccountDailyCustomerSummary[];
}

const roundAmount = (value: number): number => Number(value.toFixed(2));

const normalizeKey = (value: string | null | undefined): string =>
  (value ?? "").trim().toLowerCase();

const NON_CASH_REFERENCE_TYPES = new Set([
  "transfer",
  "card_debit",
  "card_credit",
  "mercado_pago",
  "cheque",
  "current_account",
  "cash_general",
]);

const CASH_INCOME_REFERENCE_TYPES = new Set([
  "cash",
  "efectivo",
  "manual_income",
  "purchase_refund",
  "purchase_payment_adjustment",
]);

const toTitleCaseFromCode = (value: string): string =>
  value
    .replace(/[_-]+/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^./, (char) => char.toUpperCase());

const defaultPaymentMethodLabels: Record<string, string> = {
  cash: "Efectivo",
  card_debit: "Tarjeta de debito",
  card_credit: "Tarjeta de credito",
  transfer: "Transferencia bancaria",
  mercado_pago: "Mercado Pago",
  cheque: "Cheque",
  current_account: "Cuenta corriente",
};

const incomeReferenceLabels: Record<string, string> = {
  manual_income: "Ingreso manual",
  current_account_payment: "Pago de cuenta corriente",
};

const expenseReferenceLabels: Record<string, string> = {
  manual_expense: "Egreso manual",
  transfer: "Transferencia bancaria",
  cash: "Efectivo",
  purchase: "Pago a proveedores",
  purchase_payment: "Pago a proveedores",
  supplier_payment: "Pago a proveedores",
};

export const useCashModule = (tenantId: string | null, userId: string | null) => {
  const {
    sessions,
    movements,
    currentAccountMovements,
    recentBankMovements,
    recentGeneralCashMovements,
    customersById,
    paymentMethods,
    paymentMethodsByCode,
    bankAccounts,
    salePayments,
    salesById,
    invoicesBySaleId,
    purchasesById,
    suppliersById,
    usersById,
    cashSettings,
    isLoading,
    isBackgroundRefreshing,
  } = useCashStore();

  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [movementTypeFilter, setMovementTypeFilter] = useState<CashMovementFilter>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<CashFeedback | null>(null);

  const clearFeedback = () => setFeedback(null);

  const loadCashData = useCallback(
    async (force = false) => {
      if (!tenantId) {
        useCashStore.getState().clearCache();
        setSelectedSessionId("");
        return;
      }

      try {
        await useCashStore.getState().loadCashData(tenantId, force);
      } catch {
        setFeedback({ type: "error", message: "No se pudo cargar informacion de caja" });
      }
    },
    [tenantId]
  );

  useEffect(() => {
    void loadCashData();
  }, [loadCashData]);

  useEffect(() => {
    if (tenantId && selectedSessionId) {
      void useCashStore.getState().ensureSessionDetails(tenantId, selectedSessionId);
    }
  }, [tenantId, selectedSessionId]);

  const currentSession = useMemo(() => {
    // 1. Si el usuario actual abrió una sesión abierta propia, usarla
    const userSession = userId
      ? sessions.find(
          (session) => session.status === "open" && session.opened_by_user_id === userId
        )
      : null;
    if (userSession) return userSession;

    // 2. Si no, pero hay una sesión abierta en el comercio (ej. abierta por otro compañero como Patricia), continuar con esa caja abierta
    return sessions.find((session) => session.status === "open") ?? null;
  }, [sessions, userId]);

  useEffect(() => {
    if (!sessions.length) {
      setSelectedSessionId("");
      return;
    }

    setSelectedSessionId((current) => {
      if (current && sessions.some((session) => session.id === current)) {
        return current;
      }

      if (currentSession) return currentSession.id;
      return sessions[0].id;
    });
  }, [currentSession, sessions]);

  const selectedSession = useMemo(() => {
    if (!sessions.length) return null;
    if (!selectedSessionId) return currentSession ?? sessions[0] ?? null;
    return sessions.find((session) => session.id === selectedSessionId) ?? null;
  }, [sessions, selectedSessionId, currentSession]);

  const sessionHistory = useMemo(() => sessions, [sessions]);

  const selectedSessionMovements = useMemo(() => {
    if (!selectedSession) return [];

    return movements.filter((movement) => {
      if (movement.cash_session_id !== selectedSession.id) return false;
      if (movementTypeFilter !== "all" && movement.movement_type !== movementTypeFilter) {
        return false;
      }
      if (dateFrom && formatLocalDateKey(movement.created_at) < dateFrom) return false;
      if (dateTo && formatLocalDateKey(movement.created_at) > dateTo) return false;
      return true;
    });
  }, [movements, selectedSession, movementTypeFilter, dateFrom, dateTo]);

  const sessionSummariesById = useMemo(() => {
    const movementsBySessionId = movements.reduce<Map<string, CashMovement[]>>((acc, movement) => {
      const list = acc.get(movement.cash_session_id) ?? [];
      list.push(movement);
      acc.set(movement.cash_session_id, list);
      return acc;
    }, new Map<string, CashMovement[]>());

    return sessions.reduce<Map<string, CashSessionComputedSummary>>((acc, session) => {
      const sessionMovements = movementsBySessionId.get(session.id) ?? [];
      let incomes = 0;
      let expenses = 0;
      let cashIncomes = 0;
      let cashExpenses = 0;
      let cashSalesTotal = 0;
      let saleMovementsCount = 0;
      let manualMovementsCount = 0;
      let salePaymentsTotal = 0;
      let manualIncomesTotal = 0;
      let positiveAdjustmentsTotal = 0;
      let negativeAdjustmentsTotal = 0;

      for (const movement of sessionMovements) {
        const amount = Math.abs(movement.amount);
        const refType = normalizeKey(movement.reference_type);

        if (movement.movement_type === "expense") {
          expenses += amount;
          // Egresos del cajón son en efectivo a menos que sean explícitamente electrónicos o externos
          if (!NON_CASH_REFERENCE_TYPES.has(refType)) {
            cashExpenses += amount;
          }
        } else if (movement.movement_type === "income") {
          incomes += amount;
          manualIncomesTotal += amount;
          // Ingreso al cajón físico (efectivo, ingreso manual, reintegro o ajuste de compra en caja diaria)
          if (CASH_INCOME_REFERENCE_TYPES.has(refType) || !refType) {
            cashIncomes += amount;
          }
        } else if (movement.movement_type === "sale_payment") {
          incomes += amount;
          salePaymentsTotal += amount;
          // Cobro por venta: SOLO SI ES EFECTIVO ingresa al cajón de caja física
          if (refType === "cash" || refType === "efectivo") {
            cashIncomes += amount;
            cashSalesTotal += amount;
          }
        } else if (movement.movement_type === "adjustment" && movement.amount < 0) {
          expenses += amount;
          negativeAdjustmentsTotal += amount;
          if (!NON_CASH_REFERENCE_TYPES.has(refType)) {
            cashExpenses += amount;
          }
        } else if (movement.movement_type === "adjustment" && movement.amount > 0) {
          incomes += amount;
          positiveAdjustmentsTotal += amount;
          if (!NON_CASH_REFERENCE_TYPES.has(refType)) {
            cashIncomes += amount;
          }
        } else {
          incomes += amount;
        }

        if (movement.movement_type === "sale_payment") {
          saleMovementsCount += 1;
        }

        if (
          movement.reference_type.startsWith("manual_") ||
          movement.movement_type === "income" ||
          movement.movement_type === "expense"
        ) {
          manualMovementsCount += 1;
        }
      }

      const normalizedIncomes = roundAmount(incomes);
      const normalizedExpenses = roundAmount(expenses);
      const normalizedCashIncomes = roundAmount(cashIncomes);
      const normalizedCashExpenses = roundAmount(cashExpenses);

      const expectedCashBalance = roundAmount(
        session.opening_amount + normalizedCashIncomes - normalizedCashExpenses
      );
      const expectedFullBalance = roundAmount(
        session.opening_amount + normalizedIncomes - normalizedExpenses
      );
      const isFull = cashSettings.cash_reconciliation_mode === "full";
      const expectedBalance = isFull ? expectedFullBalance : expectedCashBalance;

      acc.set(session.id, {
        openingAmount: session.opening_amount,
        incomes: normalizedIncomes,
        expenses: normalizedExpenses,
        cashIncomes: normalizedCashIncomes,
        cashExpenses: normalizedCashExpenses,
        expectedBalance,
        expectedCashBalance,
        expectedFullBalance,
        saleMovementsCount,
        manualMovementsCount,
        salePaymentsTotal: roundAmount(salePaymentsTotal),
        cashSalesTotal: roundAmount(cashSalesTotal),
        manualIncomesTotal: roundAmount(manualIncomesTotal),
        positiveAdjustmentsTotal: roundAmount(positiveAdjustmentsTotal),
        negativeAdjustmentsTotal: roundAmount(negativeAdjustmentsTotal),
      });
      return acc;
    }, new Map());
  }, [movements, sessions, cashSettings]);

  const summary = useMemo(() => {
    if (!selectedSession) {
      return {
        openingAmount: 0,
        incomes: 0,
        expenses: 0,
        expectedBalance: 0,
        expectedCashBalance: 0,
        expectedFullBalance: 0,
      };
    }

    const selectedSummary = sessionSummariesById.get(selectedSession.id);
    if (!selectedSummary) {
      return {
        openingAmount: selectedSession.opening_amount,
        incomes: 0,
        expenses: 0,
        expectedBalance: selectedSession.opening_amount,
        expectedCashBalance: selectedSession.opening_amount,
        expectedFullBalance: selectedSession.opening_amount,
      };
    }

    return {
      openingAmount: selectedSummary.openingAmount,
      incomes: selectedSummary.incomes,
      expenses: selectedSummary.expenses,
      expectedBalance: selectedSummary.expectedBalance,
      expectedCashBalance: selectedSummary.expectedCashBalance,
      expectedFullBalance: selectedSummary.expectedFullBalance,
    };
  }, [selectedSession, sessionSummariesById]);

  const currentSessionSummary = useMemo(() => {
    if (!currentSession) {
      return {
        openingAmount: 0,
        incomes: 0,
        expenses: 0,
        cashIncomes: 0,
        cashExpenses: 0,
        expectedBalance: 0,
        expectedCashBalance: 0,
        expectedFullBalance: 0,
      };
    }

    const currentSummary = sessionSummariesById.get(currentSession.id);
    if (!currentSummary) {
      return {
        openingAmount: currentSession.opening_amount,
        incomes: 0,
        expenses: 0,
        cashIncomes: 0,
        cashExpenses: 0,
        expectedBalance: currentSession.opening_amount,
        expectedCashBalance: currentSession.opening_amount,
        expectedFullBalance: currentSession.opening_amount,
      };
    }

    return {
      openingAmount: currentSummary.openingAmount,
      incomes: currentSummary.incomes,
      expenses: currentSummary.expenses,
      cashIncomes: currentSummary.cashIncomes,
      cashExpenses: currentSummary.cashExpenses,
      expectedBalance: currentSummary.expectedBalance,
      expectedCashBalance: currentSummary.expectedCashBalance,
      expectedFullBalance: currentSummary.expectedFullBalance,
    };
  }, [currentSession, sessionSummariesById]);

  const currentSessionIncomeSummary = useMemo(() => {
    if (!currentSession) {
      return {
        salePaymentsTotal: 0,
        cashSalesTotal: 0,
        manualIncomesTotal: 0,
        positiveAdjustmentsTotal: 0,
        totalIncomes: 0,
        totalCash: 0,
      };
    }

    const sessionSummary = sessionSummariesById.get(currentSession.id);
    if (!sessionSummary) {
      return {
        salePaymentsTotal: 0,
        cashSalesTotal: 0,
        manualIncomesTotal: 0,
        positiveAdjustmentsTotal: 0,
        totalIncomes: 0,
        totalCash: roundAmount(currentSession.opening_amount),
      };
    }

    return {
      salePaymentsTotal: sessionSummary.salePaymentsTotal,
      cashSalesTotal: sessionSummary.cashSalesTotal,
      manualIncomesTotal: sessionSummary.manualIncomesTotal,
      positiveAdjustmentsTotal: sessionSummary.positiveAdjustmentsTotal,
      totalIncomes: roundAmount(
        sessionSummary.salePaymentsTotal +
          sessionSummary.manualIncomesTotal +
          sessionSummary.positiveAdjustmentsTotal
      ),
      totalCash: sessionSummary.expectedBalance,
    };
  }, [currentSession, sessionSummariesById]);

  const dailyTracking = useMemo(() => {
    const rowsByDate = new Map<
      string,
      {
        row: CashDailyTrackingRow;
        daySessions: CashSession[];
      }
    >();

    for (const session of sessions) {
      const date = formatLocalDateKey(session.opened_at);
      const sessionSummary = sessionSummariesById.get(session.id);
      const openingAmount = sessionSummary?.openingAmount ?? session.opening_amount;
      const incomes = sessionSummary?.incomes ?? 0;
      const expenses = sessionSummary?.expenses ?? 0;
      const expectedClosingAmount =
        sessionSummary?.expectedBalance ?? roundAmount(session.opening_amount + incomes - expenses);

      const entry = rowsByDate.get(date) ?? {
        row: {
          date,
          sessionsCount: 0,
          openSessionsCount: 0,
          openingAmount: 0,
          incomes: 0,
          expenses: 0,
          expectedClosingAmount: 0,
          realClosingAmount: 0,
          differenceAmount: 0,
          saleMovementsCount: 0,
          manualMovementsCount: 0,
          shifts: [],
          sessions: [],
        },
        daySessions: [],
      };

      entry.daySessions.push(session);
      const current = entry.row;
      current.sessionsCount += 1;
      current.openSessionsCount += session.status === "open" ? 1 : 0;
      current.openingAmount = roundAmount(current.openingAmount + openingAmount);
      current.incomes = roundAmount(current.incomes + incomes);
      current.expenses = roundAmount(current.expenses + expenses);
      current.expectedClosingAmount = roundAmount(
        current.expectedClosingAmount + expectedClosingAmount
      );
      current.realClosingAmount = roundAmount(
        current.realClosingAmount + (session.closing_amount ?? 0)
      );
      current.differenceAmount = roundAmount(
        current.differenceAmount + (session.closing_difference ?? 0)
      );
      current.saleMovementsCount += sessionSummary?.saleMovementsCount ?? 0;
      current.manualMovementsCount += sessionSummary?.manualMovementsCount ?? 0;

      rowsByDate.set(date, entry);
    }

    const result: CashDailyTrackingRow[] = [];
    for (const { row, daySessions } of rowsByDate.values()) {
      // Ordenar cronológicamente ascendente: primero la mañana, luego la tarde
      const sortedDaySessions = [...daySessions].sort((a, b) =>
        a.opened_at.localeCompare(b.opened_at)
      );
      row.sessions = sortedDaySessions;

      row.shifts = sortedDaySessions.map((session, idx) => {
        const sessionSummary = sessionSummariesById.get(session.id);
        const shiftInfo = getShiftLabel(session.opened_at, idx);
        const openTime = formatLocalTime(session.opened_at);
        const closeTime = session.closed_at
          ? formatLocalTime(session.closed_at)
          : session.status === "open"
          ? "En curso"
          : "--:--";
        const timeRange = `${openTime} - ${closeTime}`;

        const openingAmount = sessionSummary?.openingAmount ?? session.opening_amount;
        const incomes = sessionSummary?.incomes ?? 0;
        const expenses = sessionSummary?.expenses ?? 0;
        const expectedBalance =
          sessionSummary?.expectedBalance ??
          roundAmount(session.opening_amount + incomes - expenses);

        return {
          session,
          shiftLabel: sortedDaySessions.length > 1 ? shiftInfo.label : "Turno único",
          period: shiftInfo.period,
          timeRange,
          openedByUserId: session.opened_by_user_id,
          closedByUserId: session.closed_by_user_id,
          status: session.status,
          openingAmount,
          incomes,
          expenses,
          expectedBalance,
          realClosingAmount: session.closing_amount,
          differenceAmount: session.closing_difference,
          movementsCount:
            (sessionSummary?.saleMovementsCount ?? 0) +
            (sessionSummary?.manualMovementsCount ?? 0),
          saleMovementsCount: sessionSummary?.saleMovementsCount ?? 0,
          manualMovementsCount: sessionSummary?.manualMovementsCount ?? 0,
        };
      });

      result.push(row);
    }

    return result.sort((a, b) => b.date.localeCompare(a.date));
  }, [sessionSummariesById, sessions]);

  const sessionDateById = useMemo(
    () =>
      sessions.reduce<Record<string, string>>((acc, session) => {
        acc[session.id] = formatLocalDateKey(session.opened_at);
        return acc;
      }, {}),
    [sessions]
  );

  const saleNumbersById = useMemo(
    () =>
      Object.entries(salesById).reduce<Record<string, string>>((acc, [saleId, sale]) => {
        acc[saleId] = sale.sale_number;
        return acc;
      }, {}),
    [salesById]
  );

  const saleBankAccountsById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of salePayments) {
      const meta = p.metadata as { payment_details?: { destination_account_id?: string } } | null;
      const destAccId = meta?.payment_details?.destination_account_id;
      if (destAccId && p.sale_id) {
        map[p.sale_id] = destAccId;
        const code = normalizeKey(p.payment_method_code);
        if (code) {
          map[`${p.sale_id}_${code}`] = destAccId;
        }
      }
    }
    return map;
  }, [salePayments]);

  const getSessionMovements = useCallback(
    (sessionId: string | null): CashMovement[] => {
      if (!sessionId) return [];
      return movements.filter((m) => m.cash_session_id === sessionId);
    },
    [movements]
  );

  const getDailyMovements = useCallback(
    (date: string | null, movementType: CashMovementFilter = "all"): CashMovement[] => {
      if (!date) return [];

      return movements.filter((movement) => {
        const sessionDate = sessionDateById[movement.cash_session_id];
        if (sessionDate !== date) return false;
        if (movementType !== "all" && movement.movement_type !== movementType) return false;
        return true;
      });
    },
    [movements, sessionDateById]
  );

  // Movimientos externos de pagos a proveedores (Bancos / Caja General) para unificar la auditoría del día
  // sin alterar los cálculos de arqueo de efectivo de Caja Diaria.
  const getExternalDailyMovements = useCallback(
    (date: string | null, session?: CashSession | null): CashMovement[] => {
      if (!date && !session) return [];

      const inScope = (createdAt: string): boolean => {
        if (session) {
          const opened = session.opened_at;
          const closed = session.closed_at;
          if (createdAt < opened) return false;
          if (closed && createdAt > closed) return false;
          return true;
        }
        return formatLocalDateKey(createdAt) === date;
      };

      const bankItems: CashMovement[] = recentBankMovements
        .filter((m) => m.origin_type === "supplier_payment" && inScope(m.created_at))
        .map((m) => ({
          id: `ext-bank-${m.id}`,
          tenant_id: m.tenant_id,
          cash_session_id: session?.id ?? "external-bank",
          movement_type: "expense",
          amount: Math.abs(m.amount),
          currency_code: "ARS",
          reference_type: "transfer",
          reference_id: m.reference_id ?? null,
          notes: `[EXTERNO_BANCO:${m.bank_account_id}] ${m.concept}${
            m.voucher_number ? ` • Comp. ${m.voucher_number}` : ""
          }`,
          created_by: m.created_by ?? null,
          created_at: m.created_at,
          updated_at: m.updated_at,
        }));

      const generalCashItems: CashMovement[] = recentGeneralCashMovements
        .filter((m) => m.origin_type === "supplier_payment" && inScope(m.created_at))
        .map((m) => ({
          id: `ext-gc-${m.id}`,
          tenant_id: m.tenant_id,
          cash_session_id: session?.id ?? "external-gc",
          movement_type: "expense",
          amount: Math.abs(m.amount),
          currency_code: "ARS",
          reference_type: "supplier_payment",
          reference_id: m.reference_id ?? null,
          notes: `[EXTERNO_TESORERIA] ${m.concept}`,
          created_by: m.created_by ?? null,
          created_at: m.created_at,
          updated_at: m.updated_at,
        }));

      return [...bankItems, ...generalCashItems];
    },
    [recentBankMovements, recentGeneralCashMovements]
  );

  const getSessionBreakdown = useCallback(
    (sessionId: string | null): CashSessionBreakdown | null => {
      if (!sessionId) return null;

      const session = sessions.find((entry) => entry.id === sessionId);
      if (!session) return null;

      const sessionMovements = movements.filter((movement) => movement.cash_session_id === sessionId);
      const incomesByCode = new Map<string, CashBreakdownItem>();
      const expensesByCode = new Map<string, CashBreakdownItem>();
      let incomesTotal = 0;
      let expensesTotal = 0;

      // Mapa de cuenta bancaria destino por venta para cobros con transferencia
      const destinationAccountBySaleAndMethod = new Map<string, string>();
      for (const p of salePayments) {
        const meta = p.metadata as { payment_details?: { destination_account_id?: string } } | null;
        const destAccId = meta?.payment_details?.destination_account_id;
        if (destAccId) {
          destinationAccountBySaleAndMethod.set(
            `${p.sale_id}_${normalizeKey(p.payment_method_code)}`,
            destAccId
          );
        }
      }

      const addBreakdown = (
        target: Map<string, CashBreakdownItem>,
        code: string,
        label: string,
        amount: number
      ) => {
        const current = target.get(code);
        if (!current) {
          target.set(code, {
            code,
            label,
            amount: roundAmount(amount),
            movementsCount: 1,
          });
          return;
        }

        current.amount = roundAmount(current.amount + amount);
        current.movementsCount += 1;
      };

      for (const movement of sessionMovements) {
        const amount = roundAmount(Math.abs(movement.amount));
        const referenceKey = normalizeKey(movement.reference_type);

        if (movement.movement_type === "sale_payment") {
          const methodCode = referenceKey || "sale_payment";
          const normMethod = normalizeKey(methodCode);

          let targetCode = methodCode;
          let targetLabel =
            paymentMethodsByCode[methodCode] ??
            defaultPaymentMethodLabels[methodCode] ??
            toTitleCaseFromCode(methodCode);

          // Si es transferencia y tiene cuenta bancaria asignada
          if (normMethod === "transfer" && movement.reference_id) {
            const destAccountId = destinationAccountBySaleAndMethod.get(
              `${movement.reference_id}_transfer`
            );
            const bankAcc = destAccountId
              ? bankAccounts.find((b) => b.id === destAccountId)
              : null;
            if (bankAcc) {
              targetCode = `bank_acc_${bankAcc.id}`;
              const holderPart = bankAcc.holder_name ? ` (${bankAcc.holder_name})` : "";
              targetLabel = `Transferencia ${bankAcc.bank_name}${holderPart}`;
            }
          }

          addBreakdown(incomesByCode, targetCode, targetLabel, amount);
          incomesTotal = roundAmount(incomesTotal + amount);
          continue;
        }

        if (movement.movement_type === "income") {
          const incomeCode = referenceKey || "income";
          const label = incomeReferenceLabels[incomeCode] ?? toTitleCaseFromCode(incomeCode);
          addBreakdown(incomesByCode, incomeCode, label, amount);
          incomesTotal = roundAmount(incomesTotal + amount);
          continue;
        }

        if (movement.movement_type === "expense") {
          const expenseCode = referenceKey || "expense";
          const label = expenseReferenceLabels[expenseCode] ?? toTitleCaseFromCode(expenseCode);
          addBreakdown(expensesByCode, expenseCode, label, amount);
          expensesTotal = roundAmount(expensesTotal + amount);
          continue;
        }

        if (movement.movement_type === "adjustment" && movement.amount > 0) {
          addBreakdown(incomesByCode, "adjustment_positive", "Ajuste positivo", amount);
          incomesTotal = roundAmount(incomesTotal + amount);
          continue;
        }

        if (movement.movement_type === "adjustment" && movement.amount < 0) {
          addBreakdown(expensesByCode, "adjustment_negative", "Ajuste negativo", amount);
          expensesTotal = roundAmount(expensesTotal + amount);
        }
      }

      // Cuentas de banco activas y habilitadas para POS (idéntico al modal del POS)
      const posBankAccounts = bankAccounts.filter(
        (b) => b.is_active && b.is_pos_available !== false
      );

      const dynamicBaseItems: CashBreakdownItem[] = [];
      const configuredCodes = Object.keys(paymentMethodsByCode);

      // 1. Efectivo
      if (configuredCodes.some((c) => normalizeKey(c) === "cash")) {
        const existing = incomesByCode.get("cash");
        if (existing) incomesByCode.delete("cash");
        dynamicBaseItems.push({
          code: "cash",
          label: paymentMethodsByCode["cash"] || "Efectivo",
          amount: existing?.amount ?? 0,
          movementsCount: existing?.movementsCount ?? 0,
        });
      }

      // 2. Transferencias Bancarias (Desglose por bancos habilitados en POS)
      const hasTransferMethod = configuredCodes.some((c) => normalizeKey(c) === "transfer");
      if (hasTransferMethod) {
        if (posBankAccounts.length > 0) {
          for (const acc of posBankAccounts) {
            const code = `bank_acc_${acc.id}`;
            const holderPart = acc.holder_name ? ` (${acc.holder_name})` : "";
            const label = `Transferencia ${acc.bank_name}${holderPart}`;
            const existing = incomesByCode.get(code);
            if (existing) incomesByCode.delete(code);
            dynamicBaseItems.push({
              code,
              label,
              amount: existing?.amount ?? 0,
              movementsCount: existing?.movementsCount ?? 0,
            });
          }
        } else {
          const existing = incomesByCode.get("transfer");
          if (existing) incomesByCode.delete("transfer");
          dynamicBaseItems.push({
            code: "transfer",
            label: paymentMethodsByCode["transfer"] || "Transferencia bancaria",
            amount: existing?.amount ?? 0,
            movementsCount: existing?.movementsCount ?? 0,
          });
        }
      }

      // 3. Tarjeta de débito
      if (configuredCodes.some((c) => normalizeKey(c) === "card_debit")) {
        const existing = incomesByCode.get("card_debit");
        if (existing) incomesByCode.delete("card_debit");
        dynamicBaseItems.push({
          code: "card_debit",
          label: paymentMethodsByCode["card_debit"] || "Tarjeta de debito",
          amount: existing?.amount ?? 0,
          movementsCount: existing?.movementsCount ?? 0,
        });
      }

      // 4. Tarjeta de crédito
      if (configuredCodes.some((c) => normalizeKey(c) === "card_credit")) {
        const existing = incomesByCode.get("card_credit");
        if (existing) incomesByCode.delete("card_credit");
        dynamicBaseItems.push({
          code: "card_credit",
          label: paymentMethodsByCode["card_credit"] || "Tarjeta de credito",
          amount: existing?.amount ?? 0,
          movementsCount: existing?.movementsCount ?? 0,
        });
      }

      // 5. Mercado Pago
      if (configuredCodes.some((c) => normalizeKey(c) === "mercado_pago")) {
        const existing = incomesByCode.get("mercado_pago");
        if (existing) incomesByCode.delete("mercado_pago");
        dynamicBaseItems.push({
          code: "mercado_pago",
          label: paymentMethodsByCode["mercado_pago"] || "Mercado Pago",
          amount: existing?.amount ?? 0,
          movementsCount: existing?.movementsCount ?? 0,
        });
      }

      // 6. Cuenta Corriente
      if (configuredCodes.some((c) => normalizeKey(c) === "current_account")) {
        const existing = incomesByCode.get("current_account");
        if (existing) incomesByCode.delete("current_account");
        dynamicBaseItems.push({
          code: "current_account",
          label: paymentMethodsByCode["current_account"] || "Cuenta corriente",
          amount: existing?.amount ?? 0,
          movementsCount: existing?.movementsCount ?? 0,
        });
      }

      // 7. Otros métodos configurados (que no sean cheque)
      for (const [code, label] of Object.entries(paymentMethodsByCode)) {
        const norm = normalizeKey(code);
        if (
          norm === "cash" ||
          norm === "transfer" ||
          norm === "card_debit" ||
          norm === "card_credit" ||
          norm === "mercado_pago" ||
          norm === "current_account" ||
          norm === "cheque"
        ) {
          continue;
        }
        const existing = incomesByCode.get(code);
        if (existing) incomesByCode.delete(code);
        dynamicBaseItems.push({
          code,
          label,
          amount: existing?.amount ?? 0,
          movementsCount: existing?.movementsCount ?? 0,
        });
      }

      // 8. Cheque (al final de los métodos de pago)
      if (configuredCodes.some((c) => normalizeKey(c) === "cheque")) {
        const existing = incomesByCode.get("cheque");
        if (existing) incomesByCode.delete("cheque");
        dynamicBaseItems.push({
          code: "cheque",
          label: paymentMethodsByCode["cheque"] || "Cheque",
          amount: existing?.amount ?? 0,
          movementsCount: existing?.movementsCount ?? 0,
        });
      }

      // Ingresos extras / ajustes no clasificados
      const extraIncomeItems = [...incomesByCode.values()].sort((a, b) => b.amount - a.amount);

      const getIncomeItemPriority = (code: string): number => {
        const norm = normalizeKey(code);
        if (norm === "cash") return 1;
        if (norm.startsWith("bank_acc_") || norm === "transfer") return 2;
        if (norm === "card_debit") return 3;
        if (norm === "card_credit") return 4;
        if (norm === "mercado_pago") return 5;
        if (norm === "current_account") return 6;
        if (norm === "cheque") return 999; // Cheque SIEMPRE al final
        return 50; // Ajustes u otros ingresos
      };

      const incomesItems = [...dynamicBaseItems, ...extraIncomeItems].sort((a, b) => {
        const pA = getIncomeItemPriority(a.code);
        const pB = getIncomeItemPriority(b.code);
        if (pA !== pB) return pA - pB;
        return a.label.localeCompare(b.label);
      });

      const expensesItems = [...expensesByCode.values()].sort((a, b) => b.amount - a.amount);
      const computedSummary = sessionSummariesById.get(session.id);
      const cashIncomes =
        computedSummary?.cashIncomes ??
        (incomesItems.find((i) => normalizeKey(i.code) === "cash")?.amount ?? 0);
      const cashExpenses = computedSummary?.cashExpenses ?? expensesTotal;
      const expectedCashBalance =
        computedSummary?.expectedBalance ??
        roundAmount(session.opening_amount + cashIncomes - cashExpenses);

      return {
        sessionId: session.id,
        incomes: {
          total: incomesTotal,
          items: incomesItems,
        },
        expenses: {
          total: expensesTotal,
          items: expensesItems,
        },
        totalCash: {
          openingAmount: roundAmount(session.opening_amount),
          incomes: cashIncomes,
          expenses: cashExpenses,
          expectedBalance: expectedCashBalance,
        },
      };
    },
    [
      bankAccounts,
      movements,
      paymentMethodsByCode,
      salePayments,
      sessions,
      sessionSummariesById,
      cashSettings,
    ]
  );

  const getCurrentAccountDailySummary = useCallback(
    (date: string | null): CurrentAccountDailySummary | null => {
      if (!date) return null;

      const byCustomer = new Map<
        string,
        {
          dailyDebitsAmount: number;
          dailyPaymentsAmount: number;
          dailyAdjustmentsAmount: number;
          dailyNetAmount: number;
          movementsCount: number;
        }
      >();

      for (const movement of currentAccountMovements) {
        if (formatLocalDateKey(movement.created_at) !== date) continue;
        const current = byCustomer.get(movement.customer_id) ?? {
          dailyDebitsAmount: 0,
          dailyPaymentsAmount: 0,
          dailyAdjustmentsAmount: 0,
          dailyNetAmount: 0,
          movementsCount: 0,
        };

        const amount = roundAmount(Math.abs(movement.amount));
        if (movement.type === "debt") {
          current.dailyDebitsAmount = roundAmount(current.dailyDebitsAmount + amount);
          current.dailyNetAmount = roundAmount(current.dailyNetAmount + amount);
        } else if (movement.type === "payment") {
          current.dailyPaymentsAmount = roundAmount(current.dailyPaymentsAmount + amount);
          current.dailyNetAmount = roundAmount(current.dailyNetAmount - amount);
        } else {
          current.dailyAdjustmentsAmount = roundAmount(current.dailyAdjustmentsAmount + movement.amount);
          current.dailyNetAmount = roundAmount(current.dailyNetAmount + movement.amount);
        }

        current.movementsCount += 1;
        byCustomer.set(movement.customer_id, current);
      }

      const customers = [...byCustomer.entries()]
        .map<CurrentAccountDailyCustomerSummary>(([customerId, summary]) => {
          const customer = customersById[customerId];
          return {
            customerId,
            customerName: customer?.full_name?.trim() || customerId,
            dailyDebitsAmount: summary.dailyDebitsAmount,
            dailyPaymentsAmount: summary.dailyPaymentsAmount,
            dailyAdjustmentsAmount: summary.dailyAdjustmentsAmount,
            dailyNetAmount: summary.dailyNetAmount,
            currentBalance: roundAmount(customer?.current_balance ?? 0),
            movementsCount: summary.movementsCount,
          };
        })
        .sort((a, b) => b.dailyNetAmount - a.dailyNetAmount);

      const totalDebitsAmount = roundAmount(
        customers.reduce((acc, customer) => acc + customer.dailyDebitsAmount, 0)
      );
      const totalPaymentsAmount = roundAmount(
        customers.reduce((acc, customer) => acc + customer.dailyPaymentsAmount, 0)
      );
      const totalAdjustmentsAmount = roundAmount(
        customers.reduce((acc, customer) => acc + customer.dailyAdjustmentsAmount, 0)
      );
      const totalNetAmount = roundAmount(
        customers.reduce((acc, customer) => acc + customer.dailyNetAmount, 0)
      );
      const totalCurrentBalance = roundAmount(
        customers.reduce((acc, customer) => acc + customer.currentBalance, 0)
      );

      return {
        date,
        totalDebitsAmount,
        totalPaymentsAmount,
        totalAdjustmentsAmount,
        totalNetAmount,
        totalCurrentBalance,
        customersCount: customers.length,
        customers,
      };
    },
    [currentAccountMovements, customersById]
  );

  const openCash = async (values: OpenCashValues) => {
    if (!tenantId || !userId) {
      setFeedback({ type: "error", message: "No se pudo identificar el usuario responsable" });
      return;
    }

    setIsSubmitting(true);
    try {
      const alreadyOpen = await cashService.getOpenSession(tenantId);
      if (alreadyOpen) {
        setFeedback({ type: "error", message: "Ya existe una caja diaria abierta en este comercio" });
        return;
      }

      const isDeferred = Boolean(values.deferredOpening);
      const effectiveOpeningAmount = isDeferred ? 0 : values.openingAmount;
      const openSnapshot: CashCloseSnapshot = {
        openingBillCounts: isDeferred ? undefined : values.billCounts,
        openingCoinsAmount: isDeferred ? undefined : values.coinsAmount,
        userNotes: values.notes?.trim() || "",
        deferredOpeningPending: isDeferred ? true : undefined,
      };
      const serializedNotes =
        values.billCounts || isDeferred
          ? serializeCloseSnapshot(openSnapshot, values.notes?.trim() || null)
          : values.notes?.trim() || null;

      const createdSession = await cashService.create(tenantId, {
        branch_id: null,
        opened_by_user_id: userId,
        closed_by_user_id: null,
        status: "open",
        opened_at: new Date().toISOString(),
        closed_at: null,
        opening_amount: effectiveOpeningAmount,
        closing_amount: null,
        expected_closing_amount: null,
        closing_difference: null,
        notes: serializedNotes,
        opening_bill_counts: isDeferred ? null : ((values.billCounts as Record<string, number>) ?? null),
        opening_coins_amount: isDeferred ? null : (values.coinsAmount ?? null),
      });
      await auditService.createSafe(tenantId, {
        user_id: userId,
        module: "caja",
        action: isDeferred ? "open_deferred" : "open",
        entity_type: "cash_session",
        entity_id: createdSession.id,
        description: isDeferred ? "Apertura de caja con conteo pospuesto ($0)" : "Apertura de caja",
        metadata: {
          opening_amount: effectiveOpeningAmount,
          deferred_opening: isDeferred,
          notes: values.notes?.trim() || null,
          bill_counts: isDeferred ? null : values.billCounts,
          coins_amount: isDeferred ? null : values.coinsAmount,
        },
      });

      offlineService.updateCachedCashSession(tenantId, createdSession);

      if (effectiveOpeningAmount > 0) {
        try {
          await generalCashService.createMovement(tenantId, {
            type: "expense",
            amount: effectiveOpeningAmount,
            origin_type: "daily_cash_open",
            concept: `Fondo inicial para apertura de Caja diaria - Sesión #${createdSession.id.slice(-6)}`,
            reference_id: createdSession.id,
            created_by: userId,
          });
        } catch (genCashErr) {
          console.error("Error al registrar egreso en Caja General al abrir caja:", genCashErr);
        }
      }
      setFeedback({
        type: "success",
        message: isDeferred ? "Caja abierta en $0 (conteo inicial pospuesto)" : "Caja diaria abierta",
      });
      await loadCashData(true);
      setSelectedSessionId(createdSession.id);
    } catch {
      setFeedback({ type: "error", message: "No se pudo abrir la caja diaria" });
    } finally {
      setIsSubmitting(false);
    }
  };

  const closeCash = async (values: CloseCashValues): Promise<CashCloseResult | null> => {
    if (!tenantId || !userId || !currentSession) {
      setFeedback({ type: "error", message: "No hay una caja diaria abierta para cerrar" });
      return null;
    }

    setIsSubmitting(true);
    try {
      const reconciliationMode = cashSettings.cash_reconciliation_mode ?? "cash_only";
      const expectedAmount = currentSessionSummary.expectedBalance;
      const difference = roundAmount(values.realAmount - expectedAmount);

      const existingSnapshot = parseCloseSnapshot(currentSession.notes).snapshot;

      const snapshot: CashCloseSnapshot = {
        billCounts: values.billCounts,
        coinsAmount: values.coinsAmount,
        openingBillCounts:
          existingSnapshot?.openingBillCounts ??
          (currentSession.opening_bill_counts as Record<number, number> | undefined),
        openingCoinsAmount:
          existingSnapshot?.openingCoinsAmount ?? currentSession.opening_coins_amount ?? undefined,
        expectedAmount,
        expectedCashAmount: currentSessionSummary.expectedCashBalance,
        expectedFullAmount: currentSessionSummary.expectedFullBalance,
        realAmount: values.realAmount,
        difference,
        reconciliationMode,
        userNotes: values.notes?.trim() || "",
      };

      const serializedNotes = serializeCloseSnapshot(
        snapshot,
        values.notes?.trim() || currentSession.notes
      );

      const closedSession = await cashService.update(tenantId, currentSession.id, {
        status: "closed",
        closed_by_user_id: userId,
        closed_at: new Date().toISOString(),
        closing_amount: values.realAmount,
        expected_closing_amount: expectedAmount,
        closing_difference: difference,
        notes: serializedNotes,
        closing_bill_counts: (values.billCounts as Record<string, number>) ?? null,
        closing_coins_amount: values.coinsAmount ?? null,
      });
      await auditService.createSafe(tenantId, {
        user_id: userId,
        module: "caja",
        action: "close",
        entity_type: "cash_session",
        entity_id: closedSession?.id ?? currentSession.id,
        description: "Cierre de caja",
        metadata: {
          expected_amount: expectedAmount,
          real_amount: values.realAmount,
          difference,
          reconciliation_mode: reconciliationMode,
          bill_counts: values.billCounts,
        },
      });

      offlineService.updateCachedCashSession(tenantId, null);

      if (values.realAmount > 0) {
        try {
          await generalCashService.createMovement(tenantId, {
            type: "income",
            amount: values.realAmount,
            origin_type: "daily_cash_close",
            concept: `Ingreso por cierre de Caja diaria - Sesión #${currentSession.id.slice(-6)}`,
            reference_id: currentSession.id,
            created_by: userId,
          });
        } catch (genCashErr) {
          console.error("Error al registrar ingreso en Caja General al cerrar caja:", genCashErr);
        }
      }
      setFeedback({ type: "success", message: "Caja diaria cerrada" });
      await loadCashData(true);
      return {
        session: closedSession,
        expectedAmount: currentSessionSummary.expectedBalance,
        realAmount: values.realAmount,
        difference,
        salePaymentsTotal: currentSessionIncomeSummary.salePaymentsTotal,
        cashSalesTotal: currentSessionIncomeSummary.cashSalesTotal,
        totalIncomes: currentSessionIncomeSummary.totalIncomes,
        userNotes: values.notes?.trim() || "",
      };
    } catch {
      setFeedback({ type: "error", message: "No se pudo cerrar la caja diaria" });
      return null;
    } finally {
      setIsSubmitting(false);
    }
  };

  const updateSessionNotes = async (
    sessionId: string,
    notes: string
  ): Promise<boolean> => {
    if (!tenantId) return false;
    try {
      const existingSession =
        sessions.find((s) => s.id === sessionId) ||
        (await cashService.getById(tenantId, sessionId));
      const parsed = parseCloseSnapshot(existingSession?.notes);
      let serializedNotes: string;
      if (parsed.snapshot) {
        const updatedSnapshot: CashCloseSnapshot = {
          ...parsed.snapshot,
          userNotes: notes.trim(),
        };
        serializedNotes = serializeCloseSnapshot(updatedSnapshot, notes.trim());
      } else {
        serializedNotes = notes.trim();
      }

      await cashService.update(tenantId, sessionId, {
        notes: serializedNotes,
      });

      await loadCashData(true);
      return true;
    } catch (err) {
      console.error("Error al actualizar observaciones de caja:", err);
      return false;
    }
  };

  const registerIncome = async (values: CashMovementValues): Promise<boolean> => {
    if (!tenantId || !currentSession) {
      setFeedback({ type: "error", message: "No hay caja abierta para registrar el ingreso" });
      return false;
    }
    if (!userId) {
      setFeedback({ type: "error", message: "No se pudo identificar el usuario responsable" });
      return false;
    }

    const canWriteManual = useAuthStore.getState().hasPermission("caja_movimientos_manuales", "write");
    if (!canWriteManual) {
      setFeedback({ type: "error", message: "No posees permisos para registrar movimientos manuales de caja" });
      return false;
    }

    if (cashSettings.require_notes_on_manual_movements && !values.notes?.trim()) {
      setFeedback({ type: "error", message: "La observacion es obligatoria en movimientos manuales" });
      return false;
    }

    setIsSubmitting(true);
    try {
      const isTransfer = values.paymentType === "transfer" || Boolean(values.bankAccountId);
      const selectedBank = isTransfer && values.bankAccountId
        ? bankAccounts.find((b) => b.id === values.bankAccountId)
        : null;

      if (isTransfer && !selectedBank && bankAccounts.length > 0) {
        setFeedback({ type: "error", message: "Seleccioná la cuenta bancaria de destino" });
        return false;
      }

      let paymentMethod = values.paymentMethodId
        ? paymentMethods.find((method) => method.id === values.paymentMethodId)
        : null;

      if (!paymentMethod) {
        if (isTransfer) {
          paymentMethod = paymentMethods.find((m) => normalizePaymentMethodCode(m.code) === "transfer") || null;
        } else {
          paymentMethod = paymentMethods.find((m) => normalizePaymentMethodCode(m.code) === "cash") || null;
        }
      }

      const paymentMethodCode = isTransfer
        ? "transfer"
        : (paymentMethod ? normalizeKey(paymentMethod.code) : "cash") || "manual_income";

      let noteText = values.notes?.trim() || "";
      if (isTransfer && selectedBank) {
        const bankDetails = `${selectedBank.bank_name}${selectedBank.alias ? ` (${selectedBank.alias})` : ""}${
          values.voucherNumber?.trim() ? ` - Comp: ${values.voucherNumber.trim()}` : ""
        }`;
        if (!noteText) {
          noteText = `Ingreso por transferencia: ${bankDetails}`;
        }
      } else if (!noteText && paymentMethod) {
        noteText = `Ingreso manual - ${paymentMethod.name}`;
      }

      const movement = await cashService.createMovement(tenantId, {
        cash_session_id: currentSession.id,
        movement_type: "income",
        amount: values.amount,
        currency_code: "ARS",
        reference_type: paymentMethodCode,
        reference_id: isTransfer ? (selectedBank?.id || null) : (paymentMethod?.id || null),
        notes: noteText || null,
        created_by: userId,
      });

      // Si es ingreso por transferencia bancaria, registrar el movimiento de entrada en la cuenta de banco propia
      if (isTransfer && selectedBank) {
        try {
          await bankAccountMovementsService.createMovement(tenantId, {
            bank_account_id: selectedBank.id,
            type: "income",
            origin_type: "manual_income",
            concept: values.notes?.trim() || `Ingreso manual a cuenta (${selectedBank.bank_name})`,
            amount: values.amount,
            reference_id: movement.id,
            voucher_number: values.voucherNumber?.trim() || null,
            notes: `Ingreso de caja turno #${currentSession.id.slice(-6)}`,
            created_by: userId,
          });
        } catch (bErr) {
          console.error("Error al registrar ingreso en cuenta bancaria:", bErr);
        }
      }

      await auditService.createSafe(tenantId, {
        user_id: userId,
        module: "caja",
        action: "income",
        entity_type: "cash_movement",
        entity_id: movement.id,
        description: isTransfer
          ? `Ingreso manual por transferencia (${selectedBank?.bank_name || "Banco"})`
          : `Ingreso manual de caja (${paymentMethod?.name || "Efectivo"})`,
        metadata: {
          cash_session_id: currentSession.id,
          amount: values.amount,
          payment_method_id: paymentMethod?.id || null,
          payment_method_code: paymentMethodCode,
          payment_method_name: paymentMethod?.name || (isTransfer ? "Transferencia bancaria" : "Efectivo"),
          bank_account_id: selectedBank?.id || null,
          voucher_number: values.voucherNumber?.trim() || null,
          notes: values.notes?.trim() || null,
        },
      });

      setFeedback({ type: "success", message: "Ingreso registrado" });
      await loadCashData(true);
      return true;
    } catch {
      setFeedback({ type: "error", message: "No se pudo registrar el ingreso" });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const registerExpense = async (values: CashMovementValues): Promise<boolean> => {
    if (!tenantId || !currentSession) {
      setFeedback({ type: "error", message: "No hay caja abierta para registrar el egreso" });
      return false;
    }
    if (!userId) {
      setFeedback({ type: "error", message: "No se pudo identificar el usuario responsable" });
      return false;
    }

    const canWriteManual = useAuthStore.getState().hasPermission("caja_movimientos_manuales", "write");
    if (!canWriteManual) {
      setFeedback({ type: "error", message: "No posees permisos para registrar movimientos manuales de caja" });
      return false;
    }

    if (cashSettings.require_notes_on_manual_movements && !values.notes?.trim()) {
      setFeedback({ type: "error", message: "La observacion es obligatoria en movimientos manuales" });
      return false;
    }

    setIsSubmitting(true);
    try {
      const isTransfer = values.paymentType === "transfer";
      const selectedBank = isTransfer && values.bankAccountId
        ? bankAccounts.find((b) => b.id === values.bankAccountId)
        : null;

      if (isTransfer && !selectedBank) {
        setFeedback({ type: "error", message: "Seleccioná la cuenta bancaria de débito" });
        return false;
      }

      const referenceType = isTransfer ? "transfer" : "cash";
      const referenceId = isTransfer ? selectedBank!.id : null;

      let noteText = values.notes?.trim() || "";
      if (isTransfer && selectedBank) {
        const bankDetails = `${selectedBank.bank_name}${selectedBank.alias ? ` (${selectedBank.alias})` : ""}${
          values.voucherNumber?.trim() ? ` - Comp: ${values.voucherNumber.trim()}` : ""
        }`;
        if (!noteText) {
          noteText = `Egreso por transferencia: ${bankDetails}`;
        }
      }

      const movement = await cashService.createMovement(tenantId, {
        cash_session_id: currentSession.id,
        movement_type: "expense",
        amount: values.amount,
        currency_code: "ARS",
        reference_type: referenceType,
        reference_id: referenceId,
        notes: noteText || null,
        created_by: userId,
      });

      // Si es egreso por transferencia bancaria, registrar el movimiento de salida en la cuenta de banco propia
      if (isTransfer && selectedBank) {
        try {
          await bankAccountMovementsService.createMovement(tenantId, {
            bank_account_id: selectedBank.id,
            type: "expense",
            origin_type: "manual_expense",
            concept: values.notes?.trim() || `Egreso manual desde caja (${selectedBank.bank_name})`,
            amount: values.amount,
            reference_id: movement.id,
            voucher_number: values.voucherNumber?.trim() || null,
            notes: `Egreso de caja turno #${currentSession.id.slice(-6)}`,
            created_by: userId,
          });
        } catch (bErr) {
          console.error("Error al registrar egreso en cuenta bancaria:", bErr);
        }
      }

      await auditService.createSafe(tenantId, {
        user_id: userId,
        module: "caja",
        action: "expense",
        entity_type: "cash_movement",
        entity_id: movement.id,
        description: isTransfer
          ? `Egreso manual por transferencia (${selectedBank?.bank_name})`
          : "Egreso manual de caja (Efectivo)",
        metadata: {
          cash_session_id: currentSession.id,
          amount: values.amount,
          payment_type: referenceType,
          bank_account_id: referenceId,
          bank_name: selectedBank?.bank_name ?? null,
          voucher_number: values.voucherNumber?.trim() || null,
          notes: values.notes?.trim() || null,
        },
      });

      setFeedback({
        type: "success",
        message: isTransfer
          ? `Egreso registrado y debitado de ${selectedBank?.bank_name}`
          : "Egreso en efectivo registrado correctamente",
      });
      await loadCashData(true);
      return true;
    } catch {
      setFeedback({ type: "error", message: "No se pudo registrar el egreso" });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  const activeShiftMovements = useMemo(() => {
    if (!currentSession) return [];
    return movements.filter((m) => m.cash_session_id === currentSession.id);
  }, [currentSession, movements]);

  const isDeferredOpeningPending = Boolean(
    currentSession &&
      currentSession.status === "open" &&
      parseCloseSnapshot(currentSession.notes).snapshot?.deferredOpeningPending
  );

  const completeDeferredOpening = async (values: OpenCashValues): Promise<boolean> => {
    if (!tenantId || !userId || !currentSession) {
      setFeedback({ type: "error", message: "No hay una sesi?n de caja abierta para completar" });
      return false;
    }
    const parsed = parseCloseSnapshot(currentSession.notes);
    if (!parsed.snapshot?.deferredOpeningPending) {
      setFeedback({ type: "error", message: "Esta sesión no tiene un conteo de apertura pendiente" });
      return false;
    }

    setIsSubmitting(true);
    try {
      const netCashDelta = Number(
        (currentSessionSummary.cashIncomes - currentSessionSummary.cashExpenses).toFixed(2)
      );
      const computedOpeningAmount = Number(Math.max(0, values.openingAmount - netCashDelta).toFixed(2));
      const completedAt = new Date().toISOString();
      const mergedNotes = [parsed.cleanNotes, values.notes?.trim()].filter(Boolean).join(" | ");
      const nextSnapshot: CashCloseSnapshot = {
        ...(parsed.snapshot ?? {}),
        openingBillCounts: values.billCounts,
        openingCoinsAmount: values.coinsAmount,
        userNotes: mergedNotes,
        deferredOpeningPending: false,
        deferredOpeningCompletedAt: completedAt,
        deferredOpeningCountedTotal: values.openingAmount,
        deferredOpeningNetCashDelta: netCashDelta,
      };
      const serializedNotes = serializeCloseSnapshot(nextSnapshot, mergedNotes || null);

      const updated = await cashService.update(tenantId, currentSession.id, {
        opening_amount: computedOpeningAmount,
        opening_bill_counts: (values.billCounts as Record<string, number>) ?? null,
        opening_coins_amount: values.coinsAmount ?? null,
        notes: serializedNotes,
      });
      if (updated) {
        offlineService.updateCachedCashSession(tenantId, updated);
      }

      await auditService.createSafe(tenantId, {
        user_id: userId,
        module: "caja",
        action: "complete_deferred_opening",
        entity_type: "cash_session",
        entity_id: currentSession.id,
        description: `Conteo inicial diferido completado (Contado: $${values.openingAmount.toFixed(2)} | Neto previo: $${netCashDelta.toFixed(2)} | Apertura real: $${computedOpeningAmount.toFixed(2)})`,
        metadata: {
          counted_total: values.openingAmount,
          net_cash_delta: netCashDelta,
          computed_opening_amount: computedOpeningAmount,
          bill_counts: values.billCounts,
          coins_amount: values.coinsAmount,
        },
      });

      if (computedOpeningAmount > 0) {
        try {
          await generalCashService.createMovement(tenantId, {
            type: "expense",
            amount: computedOpeningAmount,
            origin_type: "daily_cash_open",
            concept: `Fondo inicial diferido de Caja diaria - Sesión #${currentSession.id.slice(-6)}`,
            reference_id: currentSession.id,
            created_by: userId,
          });
        } catch (genCashErr) {
          console.error("Error al registrar egreso en Caja General tras conteo diferido:", genCashErr);
        }
      }

      setFeedback({
        type: "success",
        message: "Conteo inicial completado y ajustado con las ventas en efectivo previas.",
      });
      await loadCashData(true);
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo guardar el conteo inicial";
      setFeedback({ type: "error", message });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
    currentSession,
    isDeferredOpeningPending,
    completeDeferredOpening,
    selectedSession,
    selectedSessionId,
    setSelectedSessionId,
    sessionHistory,
    movements,
    activeShiftMovements,
    currentSessionMovements: selectedSessionMovements,
    selectedSessionMovements,
    paymentMethods,
    bankAccounts,
    saleBankAccountsById,
    dailyTracking,
    usersById,
    cashSettings,
    summary,
    currentSessionSummary,
    currentSessionIncomeSummary,
    getSessionBreakdown,
    getCurrentAccountDailySummary,
    getDailyMovements,
    getSessionMovements,
    getExternalDailyMovements,
    saleNumbersById,
    salesById,
    invoicesBySaleId,
    purchasesById,
    suppliersById,
    movementTypeFilter,
    setMovementTypeFilter,
    dateFrom,
    setDateFrom,
    dateTo,
    setDateTo,
    isLoading,
    isBackgroundRefreshing,
    isSubmitting,
    feedback,
    clearFeedback,
    reload: (force = true) => loadCashData(force),
    openCash,
    closeCash,
    updateSessionNotes,
    registerIncome,
    registerExpense,
  };
};
