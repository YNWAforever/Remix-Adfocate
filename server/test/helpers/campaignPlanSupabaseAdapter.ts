import type { SupabaseClient } from "@supabase/supabase-js";
import type { PGlite } from "@electric-sql/pglite";

const RPC_PARAMETERS: Record<string, readonly string[]> = {
  save_studio_campaign_plan: [
    "p_workspace", "p_creator", "p_brand", "p_thread", "p_plan", "p_revision", "p_request",
    "p_campaign", "p_campaign_version", "p_campaign_title", "p_payload",
  ],
  set_studio_campaign_plan_step: [
    "p_workspace", "p_creator", "p_brand", "p_thread", "p_plan", "p_revision", "p_step", "p_done", "p_request",
  ],
  remove_studio_campaign_plan: [
    "p_workspace", "p_creator", "p_brand", "p_thread", "p_plan", "p_revision", "p_request",
  ],
  dismiss_studio_campaign_plan: ["p_workspace", "p_creator", "p_thread", "p_campaign_version"],
  restore_studio_campaign_plan_dismissal: ["p_workspace", "p_creator", "p_thread", "p_campaign_version"],
  link_studio_campaign_plan_step: ["p_workspace", "p_creator", "p_thread", "p_plan", "p_revision", "p_step"],
  clear_studio_campaign_plan_step_link: ["p_workspace", "p_creator", "p_thread"],
};

function errorShape(error: unknown) {
  const value = error as { message?: string; code?: string };
  return { message: typeof value?.message === "string" ? value.message : "database_error", code: value?.code };
}

/**
 * Minimal PostgREST-shaped adapter over the in-process database. It lets the
 * inactive TypeScript repository run against the proposed SQL without a server.
 */
export function supabaseAdapter(db: PGlite): Pick<SupabaseClient, "from" | "rpc"> {
  const rpc = async (name: string, args: Record<string, unknown> = {}) => {
    const parameters = RPC_PARAMETERS[name];
    if (!parameters) return { data: null, error: { message: "unknown_rpc" } };
    const values = parameters.map(parameter => {
      const value = args[parameter];
      return parameter === "p_payload" && value && typeof value === "object" ? JSON.stringify(value) : value;
    });
    const placeholders = parameters.map((_, index) => `$${index + 1}`).join(", ");
    try {
      const result = await db.query<{ result: unknown }>(`select public.${name}(${placeholders}) as result`, values);
      return { data: result.rows[0]?.result ?? null, error: null };
    } catch (error) {
      return { data: null, error: errorShape(error) };
    }
  };
  const from = (table: string) => {
    const state = {
      columns: "*",
      filters: [] as Array<[string, unknown]>,
      order: null as string | null,
      limit: null as number | null,
    };
    const run = async (single: boolean) => {
      const clauses: string[] = [];
      const values: unknown[] = [];
      for (const [column, value] of state.filters) {
        values.push(value);
        clauses.push(`${column} = $${values.length}`);
      }
      let sql = `select ${state.columns} from public.${table}`;
      if (clauses.length) sql += ` where ${clauses.join(" and ")}`;
      if (state.order) sql += ` order by ${state.order}`;
      if (state.limit !== null) sql += ` limit ${state.limit}`;
      try {
        const result = await db.query<Record<string, unknown>>(sql, values);
        const rows = result.rows.map(row => Object.fromEntries(Object.entries(row).map(([column, value]) => [
          column, value instanceof Date ? value.toISOString() : value,
        ])));
        return { data: single ? (rows[0] ?? null) : rows, error: null };
      } catch (error) {
        return { data: null, error: errorShape(error) };
      }
    };
    const builder: Record<string, unknown> = {};
    builder.select = (columns: string) => {
      state.columns = columns;
      return builder;
    };
    builder.eq = (column: string, value: unknown) => {
      state.filters.push([column, value]);
      return builder;
    };
    builder.order = (column: string, options?: { ascending?: boolean }) => {
      state.order = `${column} ${options?.ascending === false ? "desc" : "asc"}`;
      return builder;
    };
    builder.limit = (count: number) => {
      state.limit = count;
      return builder;
    };
    builder.maybeSingle = () => run(true);
    builder.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      run(false).then(resolve, reject);
    return builder;
  };
  return { from, rpc } as unknown as Pick<SupabaseClient, "from" | "rpc">;
}
