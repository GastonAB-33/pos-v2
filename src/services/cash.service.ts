import { dbTables } from "@/lib/database/tables";
import { supabase } from "@/lib/supabase/client";
import { generateEntityId, nowIso } from "@/services/base/entity-factory";
import {
  TenantCrudService,
  type CreateEntityInput,
  type UpdateEntityInput,
} from "@/services/base/tenant-crud.service";
import { dataProvider } from "@/services/config/data-provider";
import { getCachedActiveCashSession, setCachedActiveCashSession } from "@/services/offline.service";
import type { CashMovement, CashSession } from "@/types/entities";

const cashSessionsCrud = new TenantCrudService<CashSession>(dbTables.cash_sessions);
const cashMovementsCrud = new TenantCrudService<CashMovement>(dbTables.cash_movements);

export type CreateCashSessionInput = CreateEntityInput<CashSession>;
export type UpdateCashSessionInput = UpdateEntityInput<CashSession>;
export type CreateCashMovementInput = CreateEntityInput<CashMovement>;

type CashMovementDbCompat = CashMovement & {
  type?: CashMovement["movement_type"] | null;
};

type CashMovementInsertCompat = Omit<CashMovement, never> & {
  type: CashMovement["movement_type"];
};

const normalizeMovement = (row: CashMovementDbCompat): CashMovement => {
  const movementType = row.movement_type ?? row.type ?? "adjustment";

  return {
    id: row.id,
    tenant_id: row.tenant_id,
    cash_session_id: row.cash_session_id,
    movement_type: movementType,
    amount: row.amount,
    currency_code: row.currency_code,
    reference_type: row.reference_type,
    reference_id: row.reference_id,
    notes: row.notes,
    created_by: row.created_by ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
};

const createMovementRow = (
  tenantId: string,
  input: CreateCashMovementInput
): CashMovementInsertCompat => {
  const timestamp = nowIso();
  return {
    id: generateEntityId(),
    tenant_id: tenantId,
    cash_session_id: input.cash_session_id,
    type: input.movement_type,
    movement_type: input.movement_type,
    amount: input.amount,
    currency_code: input.currency_code,
    reference_type: input.reference_type,
    reference_id: input.reference_id ?? null,
    notes: input.notes ?? null,
    created_by: input.created_by ?? null,
    created_at: timestamp,
    updated_at: timestamp,
  };
};

const getLatestOpenSession = async (tenantId: string, userId?: string): Promise<CashSession | null> => {
  try {
    if (dataProvider === "mock") {
      const sessions = await cashSessionsCrud.getAllByTenant(tenantId);
      if (userId) {
        const userSession = sessions.find(
          (session) => session.status === "open" && session.opened_by_user_id === userId
        );
        if (userSession) {
          setCachedActiveCashSession(tenantId, userSession);
          return userSession;
        }
      }
      const openSession =
        sessions
          .filter((session) => session.status === "open")
          .sort((a, b) => b.opened_at.localeCompare(a.opened_at))[0] ?? null;

      if (openSession) {
        setCachedActiveCashSession(tenantId, openSession);
      }
      return openSession;
    }

    // 1. Si se especificó userId, intentar buscar primero una sesión abierta por este usuario
    if (userId) {
      const { data: userData, error: userError } = await supabase
        .from(dbTables.cash_sessions)
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("status", "open")
        .eq("opened_by_user_id", userId)
        .order("opened_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!userError && userData) {
        const session = userData as CashSession;
        setCachedActiveCashSession(tenantId, session);
        return session;
      }
    }

    // 2. Si el usuario no abrió la caja (o no se especificó), buscar la caja abierta activa del comercio/tenant
    const { data, error } = await supabase
      .from(dbTables.cash_sessions)
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("status", "open")
      .order("opened_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      throw error;
    }

    const session = (data as CashSession | null) ?? null;
    if (session) {
      setCachedActiveCashSession(tenantId, session);
    }
    return session;
  } catch (error) {
    // Si falla la red (sin conexión o corte de internet), rescatar la sesión abierta local
    const fallback = getCachedActiveCashSession(tenantId);
    if (fallback && fallback.status === "open") {
      return fallback;
    }
    throw error;
  }
};

export const cashService = {
  getAllByTenant: (tenantId: string) => cashSessionsCrud.getAllByTenant(tenantId),
  getById: (tenantId: string, id: string) => cashSessionsCrud.getById(tenantId, id),
  create: async (tenantId: string, input: CreateCashSessionInput) => {
    const session = await cashSessionsCrud.create(tenantId, input);
    if (session && session.status === "open") {
      setCachedActiveCashSession(tenantId, session);
    }
    return session;
  },
  update: async (tenantId: string, id: string, input: UpdateCashSessionInput) => {
    const session = await cashSessionsCrud.update(tenantId, id, input);
    if (session) {
      if (session.status === "closed") {
        setCachedActiveCashSession(tenantId, null);
      } else if (session.status === "open") {
        setCachedActiveCashSession(tenantId, session);
      }
    }
    return session;
  },
  delete: (tenantId: string, id: string) => cashSessionsCrud.delete(tenantId, id),
  createMovement: async (tenantId: string, input: CreateCashMovementInput) => {
    let effectiveSessionId = input.cash_session_id;

    if (effectiveSessionId) {
      const resolvedId = await cashService.resolveActiveOpenSessionId(
        tenantId,
        effectiveSessionId
      );
      if (!resolvedId) {
        throw new Error(
          "La sesión de caja ya fue cerrada y no hay otra caja abierta en este momento. Abrí una nueva caja diaria para registrar este movimiento."
        );
      }
      effectiveSessionId = resolvedId;
    }

    const sanitizedInput: CreateCashMovementInput = {
      ...input,
      cash_session_id: effectiveSessionId,
    };

    if (dataProvider === "mock") {
      return cashMovementsCrud.create(tenantId, sanitizedInput);
    }

    const baseRow = createMovementRow(tenantId, sanitizedInput);

    const firstAttempt = await supabase
      .from(dbTables.cash_movements)
      .insert(baseRow)
      .select("*")
      .single();

    if (!firstAttempt.error) {
      return normalizeMovement(firstAttempt.data as CashMovementDbCompat);
    }

    const compatAttempt = await supabase
      .from(dbTables.cash_movements)
      .insert({
        ...baseRow,
        type: baseRow.movement_type,
      })
      .select("*")
      .single();

    if (!compatAttempt.error) {
      return normalizeMovement(compatAttempt.data as CashMovementDbCompat);
    }

    const legacyRow = {
      id: baseRow.id,
      tenant_id: baseRow.tenant_id,
      cash_session_id: baseRow.cash_session_id,
      type: baseRow.movement_type,
      amount: baseRow.amount,
      currency_code: baseRow.currency_code,
      reference_type: baseRow.reference_type,
      reference_id: baseRow.reference_id,
      notes: baseRow.notes,
      created_by: baseRow.created_by,
      created_at: baseRow.created_at,
      updated_at: baseRow.updated_at,
    };

    const legacyAttempt = await supabase
      .from(dbTables.cash_movements)
      .insert(legacyRow)
      .select("*")
      .single();

    if (!legacyAttempt.error) {
      return normalizeMovement(legacyAttempt.data as CashMovementDbCompat);
    }

    throw legacyAttempt.error ?? compatAttempt.error ?? firstAttempt.error;
  },

  getOpenSession: async (tenantId: string) => getLatestOpenSession(tenantId),

  getOpenSessionByUser: async (tenantId: string, userId: string) =>
    getLatestOpenSession(tenantId, userId),

  /**
   * Verifica en vivo que una sesión candidata siga con status='open'.
   * Si ya está cerrada, limpia caché y devuelve la sesión abierta actual (si existe) o null.
   */
  resolveActiveOpenSessionId: async (
    tenantId: string,
    candidateSessionId?: string | null
  ): Promise<string | null> => {
    try {
      if (dataProvider === "mock") {
        const sessions = await cashSessionsCrud.getAllByTenant(tenantId);
        if (candidateSessionId) {
          const candidate = sessions.find((s) => s.id === candidateSessionId);
          if (candidate?.status === "open") return candidate.id;
          setCachedActiveCashSession(tenantId, null);
        }
        const openSession =
          sessions
            .filter((s) => s.status === "open")
            .sort((a, b) => b.opened_at.localeCompare(a.opened_at))[0] ?? null;
        if (openSession) setCachedActiveCashSession(tenantId, openSession);
        return openSession?.id ?? null;
      }

      if (candidateSessionId) {
        const { data: candidate, error } = await supabase
          .from(dbTables.cash_sessions)
          .select("id, status")
          .eq("tenant_id", tenantId)
          .eq("id", candidateSessionId)
          .maybeSingle();

        if (!error && candidate) {
          if ((candidate as { status?: string }).status === "open") {
            return candidate.id as string;
          }
          // La sesión candidata ya fue cerrada: limpiar caché vieja
          setCachedActiveCashSession(tenantId, null);
        }
      }

      const { data: liveOpen, error: liveErr } = await supabase
        .from(dbTables.cash_sessions)
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("status", "open")
        .order("opened_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!liveErr && liveOpen) {
        const session = liveOpen as CashSession;
        setCachedActiveCashSession(tenantId, session);
        return session.id;
      }

      setCachedActiveCashSession(tenantId, null);
      return null;
    } catch {
      return candidateSessionId ?? null;
    }
  },

  /**
   * Sincroniza el egreso de Caja Diaria cuando una compra es modificada en 2da confirmación.
   * Si la sesión original sigue abierta, actualiza el monto directo; si ya cerró, registra la diferencia en la sesión abierta actual.
   */
  syncPurchaseCashMovement: async (
    tenantId: string,
    params: {
      purchaseId: string;
      purchaseNumber: string;
      previousTotal: number;
      newTotal: number;
      userId: string | null;
    }
  ): Promise<void> => {
    const delta = Number((params.newTotal - params.previousTotal).toFixed(2));
    if (Math.abs(delta) < 0.01) return;

    const existingMovements = await cashMovementsCrud.query(tenantId, {
      eq: { reference_id: params.purchaseId, reference_type: "purchase_payment" },
    });
    const expenseMov = existingMovements.find((m) => m.movement_type === "expense");
    if (!expenseMov) return;

    const session = await cashSessionsCrud.getById(tenantId, expenseMov.cash_session_id);
    if (session?.status === "open") {
      // Solo ajustar directo si no fue un pago combinado parcial (el monto coincidía con el total previo)
      const isFullDailyPayment = Math.abs(expenseMov.amount - params.previousTotal) < 0.05;
      const updatedAmount = isFullDailyPayment
        ? Number(params.newTotal.toFixed(2))
        : Math.max(0.01, Number((expenseMov.amount + delta).toFixed(2)));
      await cashMovementsCrud.update(tenantId, expenseMov.id, {
        amount: updatedAmount,
      });
      return;
    }

    // Si la sesión original ya cerró, registrar el ajuste en la caja abierta actual sin mutar la cerrada
    const liveOpenId = await cashService.resolveActiveOpenSessionId(tenantId, null);
    if (!liveOpenId) return;

    await cashService.createMovement(tenantId, {
      cash_session_id: liveOpenId,
      movement_type: delta > 0 ? "expense" : "income",
      amount: Math.abs(delta),
      currency_code: "ARS",
      reference_type: "purchase_payment_adjustment",
      reference_id: params.purchaseId,
      notes: `Ajuste revisión compra ${params.purchaseNumber} ($${params.previousTotal.toFixed(2)} → $${params.newTotal.toFixed(2)})`,
      created_by: params.userId,
    });
  },

  getAllMovementsByTenant: async (tenantId: string) => {
    const rows = await cashMovementsCrud.getAllByTenant(tenantId);
    return rows.map((row) => normalizeMovement(row as CashMovementDbCompat));
  },

  getRecentSessions: (tenantId: string, limit = 60) =>
    cashSessionsCrud.query(tenantId, { order: { column: "opened_at", ascending: false }, limit }),

  getRecentMovements: async (tenantId: string, limit = 500): Promise<CashMovement[]> => {
    const rows = await cashMovementsCrud.query(tenantId, {
      order: { column: "created_at", ascending: false },
      limit,
    });
    return rows.map((row) => normalizeMovement(row as CashMovementDbCompat));
  },

  getMovementsBySessionIds: async (tenantId: string, sessionIds: string[]): Promise<CashMovement[]> => {
    if (sessionIds.length === 0) return [];
    const rows = await cashMovementsCrud.query(tenantId, {
      in: { cash_session_id: sessionIds },
      order: { column: "created_at", ascending: false },
    });
    return rows.map((row) => normalizeMovement(row as CashMovementDbCompat));
  },

  getMovementsSince: async (tenantId: string, sinceIso: string): Promise<CashMovement[]> => {
    const rows = await cashMovementsCrud.query(tenantId, {
      gte: { created_at: sinceIso },
      order: { column: "created_at", ascending: false },
    });
    return rows.map((row) => normalizeMovement(row as CashMovementDbCompat));
  },

  getMovementsBySessionId: async (tenantId: string, cashSessionId: string): Promise<CashMovement[]> => {
    const rows = await cashMovementsCrud.query(tenantId, {
      eq: { cash_session_id: cashSessionId },
      order: { column: "created_at", ascending: true },
    });
    return rows.map((row) => normalizeMovement(row as CashMovementDbCompat));
  },
};
