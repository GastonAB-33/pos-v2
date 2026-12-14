import { supabase } from "@/lib/supabase/client";
import type { TenantScopedTableName } from "@/lib/database/tables";
import { dataProvider } from "@/services/config/data-provider";
import { nowIso, generateEntityId } from "@/services/base/entity-factory";
import { getMockTable, persistMockDatabase } from "@/services/mock/mock-db";
import type { TenantScopedEntity } from "@/types/entities";

export type CreateEntityInput<TEntity extends TenantScopedEntity> = Omit<
  TEntity,
  "id" | "tenant_id" | "created_at" | "updated_at"
>;

export type UpdateEntityInput<TEntity extends TenantScopedEntity> = Partial<
  Omit<TEntity, "id" | "tenant_id" | "created_at" | "updated_at">
>;

export interface QueryPaginatedOptions {
  select?: string;
  eq?: Record<string, unknown>;
  in?: Record<string, unknown[]>;
  gte?: Record<string, unknown>;
  lte?: Record<string, unknown>;
  order?: { column: string; ascending?: boolean };
  limit?: number;
  offset?: number;
  search?: {
    term: string;
    terms?: string[];
    columns: string[];
  };
}

export interface PaginatedQueryResult<TEntity> {
  data: TEntity[];
  total: number;
}

const isAuthExpiredError = (error: unknown): boolean => {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: string; message?: string; status?: number };
  const message = String(candidate.message ?? "").toLowerCase();
  const code = String(candidate.code ?? "");
  const status = Number(candidate.status ?? 0);
  return (
    status === 401 ||
    code === "PGRST301" ||
    message.includes("jwt expired") ||
    message.includes("invalid claim") ||
    message.includes("token is expired")
  );
};

const isMissingColumnError = (error: unknown): string | null => {
  if (!error || typeof error !== "object") return null;
  const candidate = error as { message?: string; details?: string };
  const message = String(candidate.message ?? "");
  const details = String(candidate.details ?? "");
  const pgrst = message.match(/could not find the '([^']+)' column/i);
  if (pgrst) return pgrst[1];
  const pg = message.match(/column "([^"]+)" of relation "[^"]+" does not exist/i);
  if (pg) return pg[1];
  const pgDetails = details.match(/column "([^"]+)" of relation "[^"]+" does not exist/i);
  if (pgDetails) return pgDetails[1];
  return null;
};

const isMissingTableError = (error: unknown): boolean => {
  if (!error || typeof error !== "object") return false;
  // Si es un error de columna faltante en PostgREST/Postgres, NO es tabla faltante
  if (isMissingColumnError(error)) return false;

  const candidate = error as { code?: string; message?: string; status?: number; details?: string };
  const message = String(candidate.message ?? "").toLowerCase();
  const code = String(candidate.code ?? "");
  const status = Number(candidate.status ?? 0);

  if (message.includes("column") || message.includes("columna")) {
    return false;
  }

  return (
    code === "PGRST205" ||
    code === "42P01" ||
    status === 404 ||
    message.includes("could not find the table") ||
    (message.includes("schema cache") && (message.includes("table") || message.includes("relation"))) ||
    (message.includes("does not exist") && (message.includes("table") || message.includes("relation")))
  );
};

export class TenantCrudService<TEntity extends TenantScopedEntity> {
  constructor(private readonly tableName: TenantScopedTableName) {}

  private getMockRows(): TEntity[] {
    return getMockTable(this.tableName) as unknown as TEntity[];
  }

  private async execWithAuthRetry<TResult>(
    operation: () => Promise<{ data: TResult | null; error: unknown }>
  ): Promise<TResult | null> {
    const firstResult = await operation();
    if (!firstResult.error) {
      return firstResult.data;
    }

    if (dataProvider === "supabase" && isAuthExpiredError(firstResult.error)) {
      try {
        const { error: refreshError } = await supabase.auth.refreshSession();
        if (!refreshError) {
          const retryResult = await operation();
          if (!retryResult.error) {
            return retryResult.data;
          }
        }
      } catch {
        // Ignorar y lanzar error original
      }
    }

    throw firstResult.error;
  }

  async getAllByTenant(tenantId: string, maxLimit = 3000): Promise<TEntity[]> {
    if (dataProvider === "mock") {
      const table = this.getMockRows();
      return table.filter((row) => row.tenant_id === tenantId);
    }

    const pageSize = 1000;
    let from = 0;
    const allRecords: TEntity[] = [];

    try {
      while (true) {
        const to = from + pageSize - 1;
        const data = await this.execWithAuthRetry(async () =>
          supabase
            .from(this.tableName)
            .select("*")
            .eq("tenant_id", tenantId)
            .order("created_at", { ascending: false })
            .range(from, to)
        );

        const chunk = (data ?? []) as TEntity[];
        if (chunk.length === 0) break;
        allRecords.push(...chunk);
        if (chunk.length < pageSize || allRecords.length >= maxLimit) break;
        from += pageSize;
      }

      return allRecords;
    } catch (error) {
      if (isMissingTableError(error)) {
        console.warn(
          `[TenantCrudService] Tabla "${this.tableName}" no encontrada en Supabase (PGRST205). Utilizando almacenamiento local de respaldo.`
        );
        const table = this.getMockRows();
        return table.filter((row) => row.tenant_id === tenantId);
      }
      throw error;
    }
  }

  async query(
    tenantId: string,
    options: {
      eq?: Record<string, unknown>;
      in?: Record<string, unknown[]>;
      gte?: Record<string, unknown>;
      lte?: Record<string, unknown>;
      order?: { column: string; ascending?: boolean };
      limit?: number;
    } = {}
  ): Promise<TEntity[]> {
    // Si un filtro 'in' viene vacio (ej. sale_id: []), el resultado logico debe ser vacio
    if (options.in && Object.values(options.in).some((vals) => Array.isArray(vals) && vals.length === 0)) {
      return [];
    }

    // Prevencion de desbordamiento de URL (HTTP 414 / URI Too Long) en filtros 'in' grandes
    if (options.in) {
      const inEntries = Object.entries(options.in);
      const largeEntry = inEntries.find(([, vals]) => Array.isArray(vals) && vals.length > 30);
      if (largeEntry) {
        const [largeKey, largeVals] = largeEntry;
        const CHUNK_SIZE = 30;
        const chunks: unknown[][] = [];
        for (let i = 0; i < largeVals.length; i += CHUNK_SIZE) {
          chunks.push(largeVals.slice(i, i + CHUNK_SIZE));
        }

        const otherIn = Object.fromEntries(inEntries.filter(([k]) => k !== largeKey));
        const chunkResults = await Promise.all(
          chunks.map((chunk) =>
            this.query(tenantId, {
              ...options,
              in: {
                ...otherIn,
                [largeKey]: chunk as unknown[],
              },
              limit: undefined, // No truncar pedazos intermedios
            })
          )
        );

        let merged = chunkResults.flat();
        if (options.order) {
          const col = options.order.column;
          const asc = options.order.ascending ?? true;
          merged = merged.sort((a, b) => {
            const valA = (a as unknown as Record<string, unknown>)[col];
            const valB = (b as unknown as Record<string, unknown>)[col];
            if (valA == null && valB == null) return 0;
            if (valA == null) return asc ? -1 : 1;
            if (valB == null) return asc ? 1 : -1;
            if (valA < valB) return asc ? -1 : 1;
            if (valA > valB) return asc ? 1 : -1;
            return 0;
          });
        }

        if (options.limit != null) {
          merged = merged.slice(0, options.limit);
        }

        return merged;
      }
    }

    const filterAndSortMock = (rawRows: TEntity[]): TEntity[] => {
      let rows = rawRows.filter((row) => {
        if (row.tenant_id !== tenantId) return false;
        const rowRec = row as unknown as Record<string, unknown>;
        if (options.eq) {
          for (const [key, val] of Object.entries(options.eq)) {
            if (rowRec[key] !== val) return false;
          }
        }
        if (options.in) {
          for (const [key, vals] of Object.entries(options.in)) {
            const rowVal = rowRec[key];
            if (!vals.includes(rowVal)) return false;
          }
        }
        if (options.gte) {
          for (const [key, val] of Object.entries(options.gte)) {
            const rowVal = rowRec[key];
            if (rowVal == null || (rowVal as any) < (val as any)) return false;
          }
        }
        if (options.lte) {
          for (const [key, val] of Object.entries(options.lte)) {
            const rowVal = rowRec[key];
            if (rowVal == null || (rowVal as any) > (val as any)) return false;
          }
        }
        return true;
      });
      if (options.order) {
        const col = options.order.column;
        const asc = options.order.ascending ?? true;
        rows = [...rows].sort((a, b) => {
          const valA = (a as unknown as Record<string, unknown>)[col];
          const valB = (b as unknown as Record<string, unknown>)[col];
          if (valA == null && valB == null) return 0;
          if (valA == null) return asc ? -1 : 1;
          if (valB == null) return asc ? 1 : -1;
          if (valA < valB) return asc ? -1 : 1;
          if (valA > valB) return asc ? 1 : -1;
          return 0;
        });
      }
      if (options.limit != null) {
        rows = rows.slice(0, options.limit);
      }
      return rows;
    };

    if (dataProvider === "mock") {
      return filterAndSortMock(this.getMockRows());
    }

    try {
      const buildBaseQuery = () => {
        let builder = supabase.from(this.tableName).select("*").eq("tenant_id", tenantId);
        if (options.eq) {
          for (const [key, val] of Object.entries(options.eq)) {
            builder = builder.eq(key, val);
          }
        }
        if (options.in) {
          for (const [key, vals] of Object.entries(options.in)) {
            if (vals && vals.length > 0) {
              builder = builder.in(key, vals);
            }
          }
        }
        if (options.gte) {
          for (const [key, val] of Object.entries(options.gte)) {
            if (val != null) {
              builder = builder.gte(key, val);
            }
          }
        }
        if (options.lte) {
          for (const [key, val] of Object.entries(options.lte)) {
            if (val != null) {
              builder = builder.lte(key, val);
            }
          }
        }
        if (options.order) {
          builder = builder.order(options.order.column, {
            ascending: options.order.ascending ?? true,
          });
        }
        return builder;
      };

      if (options.limit != null && options.limit <= 1000) {
        const data = await this.execWithAuthRetry(async () =>
          buildBaseQuery().limit(options.limit!)
        );
        return (data as TEntity[] | null) ?? [];
      }

      // Paginar automáticamente de a 1000 filas cuando no hay límite (o es > 1000)
      // para evitar el corte silencioso de PostgREST/Supabase en comercios de alto volumen.
      const pageSize = 1000;
      const maxRecords = options.limit ?? 20000;
      let from = 0;
      const allRows: TEntity[] = [];

      while (true) {
        const to = Math.min(from + pageSize - 1, maxRecords - 1);
        const chunk = await this.execWithAuthRetry(async () =>
          buildBaseQuery().range(from, to)
        );
        const rows = (chunk as TEntity[] | null) ?? [];
        if (rows.length === 0) break;
        allRows.push(...rows);
        if (rows.length < pageSize || allRows.length >= maxRecords) break;
        from += pageSize;
      }

      return allRows;
    } catch (error) {
      if (isMissingTableError(error)) {
        console.warn(
          `[TenantCrudService] Tabla "${this.tableName}" no encontrada en Supabase al consultar. Utilizando almacenamiento local de respaldo.`
        );
        return filterAndSortMock(this.getMockRows());
      }
      throw error;
    }
  }

  async queryPaginated(
    tenantId: string,
    options: QueryPaginatedOptions = {}
  ): Promise<PaginatedQueryResult<TEntity>> {
    const filterAndSortMock = (rawRows: TEntity[]): PaginatedQueryResult<TEntity> => {
      let rows = rawRows.filter((row) => {
        if (row.tenant_id !== tenantId) return false;
        const rowRec = row as unknown as Record<string, unknown>;
        if (options.eq) {
          for (const [key, val] of Object.entries(options.eq)) {
            if (rowRec[key] !== val) return false;
          }
        }
        if (options.in) {
          for (const [key, vals] of Object.entries(options.in)) {
            const rowVal = rowRec[key];
            if (!vals.includes(rowVal)) return false;
          }
        }
        if (options.gte) {
          for (const [key, val] of Object.entries(options.gte)) {
            const rowVal = rowRec[key];
            if (rowVal == null || (rowVal as any) < (val as any)) return false;
          }
        }
        if (options.lte) {
          for (const [key, val] of Object.entries(options.lte)) {
            const rowVal = rowRec[key];
            if (rowVal == null || (rowVal as any) > (val as any)) return false;
          }
        }
        if (options.search && options.search.columns.length > 0) {
          const rawTerms = [options.search.term, ...(options.search.terms ?? [])]
            .map((t) => (t ?? "").trim().toLowerCase())
            .filter(Boolean);
          const uniqueTerms = Array.from(new Set(rawTerms));
          if (uniqueTerms.length > 0) {
            const match = options.search.columns.some((col) => {
              const val = rowRec[col];
              if (val == null) return false;
              const strVal = String(val).toLowerCase();
              return uniqueTerms.some((t) => strVal.includes(t));
            });
            if (!match) return false;
          }
        }
        return true;
      });

      if (options.order) {
        const col = options.order.column;
        const asc = options.order.ascending ?? true;
        rows = [...rows].sort((a, b) => {
          const valA = (a as unknown as Record<string, unknown>)[col];
          const valB = (b as unknown as Record<string, unknown>)[col];
          if (valA == null && valB == null) return 0;
          if (valA == null) return asc ? -1 : 1;
          if (valB == null) return asc ? 1 : -1;
          if (valA < valB) return asc ? -1 : 1;
          if (valA > valB) return asc ? 1 : -1;
          return 0;
        });
      }

      const total = rows.length;
      const offset = options.offset ?? 0;
      const limit = options.limit ?? 25;
      const data = rows.slice(offset, offset + limit);
      return { data, total };
    };

    if (dataProvider === "mock") {
      return filterAndSortMock(this.getMockRows());
    }

    const buildQuery = (selectClause: string, withCount: boolean) => {
      let builder = supabase
        .from(this.tableName)
        .select(selectClause, withCount ? { count: "exact" } : undefined)
        .eq("tenant_id", tenantId);

      if (options.eq) {
        for (const [key, val] of Object.entries(options.eq)) {
          builder = builder.eq(key, val);
        }
      }
      if (options.in) {
        for (const [key, vals] of Object.entries(options.in)) {
          if (vals && vals.length > 0) {
            builder = builder.in(key, vals);
          }
        }
      }
      if (options.gte) {
        for (const [key, val] of Object.entries(options.gte)) {
          if (val != null) {
            builder = builder.gte(key, val);
          }
        }
      }
      if (options.lte) {
        for (const [key, val] of Object.entries(options.lte)) {
          if (val != null) {
            builder = builder.lte(key, val);
          }
        }
      }
      if (options.search && options.search.columns.length > 0) {
        const rawTerms = [options.search.term, ...(options.search.terms ?? [])]
          .map((t) => (t ?? "").trim().replace(/[,()]/g, " "))
          .filter(Boolean);
        const uniqueTerms = Array.from(new Set(rawTerms));
        if (uniqueTerms.length > 0) {
          const orFilter = uniqueTerms
            .flatMap((t) => options.search!.columns.map((col) => `${col}.ilike.%${t}%`))
            .join(",");
          builder = builder.or(orFilter);
        }
      }
      if (options.order) {
        builder = builder.order(options.order.column, {
          ascending: options.order.ascending ?? true,
        });
      }
      const offset = options.offset ?? 0;
      const limit = options.limit ?? 25;
      const to = offset + limit - 1;
      builder = builder.range(offset, to);

      return builder;
    };

    // Estrategia de reintentos progresivos ante fallos de PostgREST:
    // 1. Con proyección optimizada y count exacto.
    // 2. Con select('*') y count exacto (si falló por nombres de columnas).
    // 3. Con select('*') sin count (si falló por restricción del header count en RLS).
    const attempts = [
      { selectClause: options.select || "*", withCount: true },
      { selectClause: "*", withCount: true },
      { selectClause: "*", withCount: false },
    ];

    for (let i = 0; i < attempts.length; i++) {
      const attempt = attempts[i];
      try {
        const result = await this.execWithAuthRetry<{ rows: TEntity[]; count: number | null }>(
          async () => {
            const builder = buildQuery(attempt.selectClause, attempt.withCount);
            const { data, count, error } = await builder;
            return {
              data: error ? null : { rows: (data ?? []) as unknown as TEntity[], count: count ?? null },
              error,
            };
          }
        );

        if (result && Array.isArray(result.rows)) {
          const total = result.count != null ? result.count : result.rows.length;
          return {
            data: result.rows,
            total,
          };
        }
      } catch (error) {
        if (isMissingTableError(error)) {
          return filterAndSortMock(this.getMockRows());
        }
        if (i === attempts.length - 1) {
          console.warn("[TenantCrudService] Agotados los reintentos de consulta paginada:", error);
          throw error;
        }
      }
    }

    throw new Error(`[TenantCrudService] No se pudo completar la consulta paginada en ${this.tableName}`);
  }

  async getById(tenantId: string, id: string): Promise<TEntity | null> {
    if (dataProvider === "mock") {
      const table = this.getMockRows();
      return table.find((row) => row.tenant_id === tenantId && row.id === id) ?? null;
    }

    try {
      const data = await this.execWithAuthRetry(async () =>
        supabase
          .from(this.tableName)
          .select("*")
          .eq("tenant_id", tenantId)
          .eq("id", id)
          .maybeSingle()
      );

      return (data as TEntity | null) ?? null;
    } catch (error) {
      if (isMissingTableError(error)) {
        const table = this.getMockRows();
        return table.find((row) => row.tenant_id === tenantId && row.id === id) ?? null;
      }
      throw error;
    }
  }

  async create(tenantId: string, input: CreateEntityInput<TEntity>): Promise<TEntity> {
    const createdAt = nowIso();

    const row = {
      ...input,
      id: generateEntityId(),
      tenant_id: tenantId,
      created_at: createdAt,
      updated_at: createdAt,
    } as TEntity;

    if (dataProvider === "mock") {
      const table = this.getMockRows();
      table.push(row);
      persistMockDatabase();
      return row;
    }

    const payload: Record<string, unknown> = { ...(row as unknown as Record<string, unknown>) };

    while (true) {
      try {
        const data = await this.execWithAuthRetry(async () =>
          supabase.from(this.tableName).insert(payload).select("*").single()
        );

        if (!data) {
          throw new Error("No se pudo crear el registro");
        }

        return data as TEntity;
      } catch (error) {
        const missingCol = isMissingColumnError(error);
        if (missingCol && missingCol in payload) {
          console.warn(
            `[TenantCrudService] Columna "${missingCol}" no existe en "${this.tableName}". Reintentando inserción sin este campo.`
          );
          if (missingCol === "tax_id" && payload.tax_id) {
            const currentObs = typeof payload.observations === "string" ? payload.observations : "";
            if (!currentObs.includes(String(payload.tax_id))) {
              payload.observations = currentObs
                ? `${currentObs} | CUIT: ${payload.tax_id}`
                : `CUIT: ${payload.tax_id}`;
            }
          }
          delete payload[missingCol];
          continue;
        }

        if (isMissingTableError(error)) {
          console.warn(
            `[TenantCrudService] Tabla "${this.tableName}" no encontrada en Supabase al crear. Guardando en almacenamiento local.`
          );
          const table = this.getMockRows();
          table.push(row);
          persistMockDatabase();
          return row;
        }
        throw error;
      }
    }
  }

  /**
   * Batch-inserts multiple tenant-scoped records in a single Supabase request.
   */
  async createMany(
    tenantId: string,
    inputs: Array<CreateEntityInput<TEntity>>
  ): Promise<TEntity[]> {
    if (!inputs.length) return [];

    const createdAt = nowIso();
    const rows = inputs.map(
      (input) =>
        ({
          ...input,
          id: generateEntityId(),
          tenant_id: tenantId,
          created_at: createdAt,
          updated_at: createdAt,
        }) as TEntity
    );

    if (dataProvider === "mock") {
      const table = this.getMockRows();
      table.push(...rows);
      persistMockDatabase();
      return rows;
    }

    const payloads = rows.map(
      (row) => ({ ...(row as unknown as Record<string, unknown>) })
    );

    while (true) {
      try {
        const data = await this.execWithAuthRetry(async () =>
          supabase.from(this.tableName).insert(payloads).select("*")
        );
        return (data ?? []) as TEntity[];
      } catch (error) {
        const missingCol = isMissingColumnError(error);
        if (missingCol && payloads.some((p) => missingCol in p)) {
          console.warn(
            `[TenantCrudService] Columna "${missingCol}" no existe en "${this.tableName}". Reintentando inserción múltiple sin este campo.`
          );
          for (const p of payloads) {
            delete p[missingCol];
          }
          continue;
        }

        if (isMissingTableError(error)) {
          console.warn(
            `[TenantCrudService] Tabla "${this.tableName}" no encontrada en Supabase al crear lote. Guardando en almacenamiento local.`
          );
          const table = this.getMockRows();
          table.push(...rows);
          persistMockDatabase();
          return rows;
        }
        throw error;
      }
    }
  }

  async update(tenantId: string, id: string, input: UpdateEntityInput<TEntity>): Promise<TEntity | null> {
    const payload: Record<string, unknown> = {
      ...input,
      updated_at: nowIso(),
    };

    // Blindaje contra asignación masiva (Mass Assignment)
    delete payload.id;
    delete payload.tenant_id;
    delete payload.created_at;

    if (dataProvider === "mock") {
      const table = this.getMockRows();
      const index = table.findIndex((row) => row.tenant_id === tenantId && row.id === id);

      if (index < 0) return null;

      const updated = {
        ...table[index],
        ...payload,
      } as TEntity;

      table[index] = updated;
      persistMockDatabase();
      return updated;
    }

    while (true) {
      try {
        const data = await this.execWithAuthRetry(async () =>
          supabase
            .from(this.tableName)
            .update(payload)
            .eq("tenant_id", tenantId)
            .eq("id", id)
            .select("*")
            .maybeSingle()
        );

        return (data as TEntity | null) ?? null;
      } catch (error) {
        const missingCol = isMissingColumnError(error);
        if (missingCol && missingCol in payload) {
          console.warn(
            `[TenantCrudService] Columna "${missingCol}" no existe en "${this.tableName}". Reintentando actualización sin este campo.`
          );
          if (missingCol === "tax_id" && payload.tax_id) {
            const currentObs = typeof payload.observations === "string" ? payload.observations : "";
            if (!currentObs.includes(String(payload.tax_id))) {
              payload.observations = currentObs
                ? `${currentObs} | CUIT: ${payload.tax_id}`
                : `CUIT: ${payload.tax_id}`;
            }
          }
          delete payload[missingCol];
          continue;
        }

        if (isMissingTableError(error)) {
          const table = this.getMockRows();
          const index = table.findIndex((row) => row.tenant_id === tenantId && row.id === id);
          if (index < 0) return null;
          const updated = { ...table[index], ...payload } as TEntity;
          table[index] = updated;
          persistMockDatabase();
          return updated;
        }
        throw error;
      }
    }
  }

  async delete(tenantId: string, id: string): Promise<boolean> {
    if (dataProvider === "mock") {
      const table = this.getMockRows();
      const index = table.findIndex((row) => row.tenant_id === tenantId && row.id === id);

      if (index < 0) return false;

      table.splice(index, 1);
      persistMockDatabase();
      return true;
    }

    try {
      const result = await this.execWithAuthRetry(async () => {
        const response = await supabase
          .from(this.tableName)
          .delete({ count: "exact" })
          .eq("tenant_id", tenantId)
          .eq("id", id);
        return { data: response.count, error: response.error };
      });

      return Boolean(result && result > 0);
    } catch (error) {
      if (isMissingTableError(error)) {
        const table = this.getMockRows();
        const index = table.findIndex((row) => row.tenant_id === tenantId && row.id === id);
        if (index < 0) return false;
        table.splice(index, 1);
        persistMockDatabase();
        return true;
      }
      throw error;
    }
  }
}
