/* eslint-disable @typescript-eslint/no-explicit-any -- a chainable PostgREST stand-in; its builders are free-form by design. */
/**
 * In-memory PostgREST stand-in for the consent tests: rows really change, so
 * a test reads what the code stored. `missingConsentColumns` answers every
 * query that names a marketing_* column with 42703, as production does before
 * migration 20270114090000. rpc lift_mail_suppression and suppress_mail
 * follow the SQL functions of 20261113090000 (one active row per address and
 * cause; a lift happens once).
 */
import { createHash } from "node:crypto";

export type Row = Record<string, unknown>;
const key = (email: string) => createHash("sha256").update(email.trim().toLowerCase(), "utf8").digest("hex");
export const emailKey = key;

export function memoryDb(seed: Record<string, Row[]>, opts: { missingConsentColumns?: boolean; failTable?: string; failRpc?: string; now?: () => Date } = {}) {
  const tables: Record<string, Row[]> = { users: [], user_events: [], mail_suppression: [], processed_webhook_events: [], ...seed };
  const calls: Array<{ table: string; op: string }> = [];
  const nowIso = () => (opts.now?.() ?? new Date()).toISOString();
  let seq = 0;

  const from = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let op: "select" | "update" | "insert" | "upsert" | "delete" = "select";
    let patch: Row = {};
    let conflict = "id";
    let columns = "";
    let head = false;
    let sort: { c: string; asc: boolean } | null = null;
    let max = Infinity;
    let skip = 0;
    const touchesConsent = () => /marketing_/.test(columns) || Object.keys(patch).some((k) => k.startsWith("marketing_"));
    const run = () => {
      calls.push({ table, op });
      if (opts.failTable === table) return { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" }, count: null };
      if (table === "users" && opts.missingConsentColumns && touchesConsent()) return { data: null, error: { code: "42703", message: "column users.marketing_opt_in does not exist" }, count: null };
      const rows = (tables[table] ??= []);
      if (op === "insert" && table === "processed_webhook_events" && rows.some((r) => r.provider === patch.provider && r.event_id === patch.event_id)) {
        return { data: null, error: { code: "23505", message: "duplicate key" }, count: null };
      }
      if (op === "insert") {
        const row = { id: `row-${++seq}`, created_at: nowIso(), processed_at: nowIso(), ...patch };
        rows.push(row);
        return { data: [row], error: null, count: null };
      }
      if (op === "upsert") {
        const old = rows.find((r) => r[conflict] === patch[conflict]);
        if (old) Object.assign(old, patch);
        else rows.push({ id: `row-${++seq}`, created_at: nowIso(), ...patch });
        return { data: null, error: null, count: null };
      }
      let hit = rows.filter((r) => filters.every((f) => f(r)));
      if (op === "update") hit.forEach((r) => Object.assign(r, patch));
      if (op === "delete") tables[table] = rows.filter((r) => !hit.includes(r));
      if (sort) { const s = sort; hit = [...hit].sort((a, b) => String(a[s.c]).localeCompare(String(b[s.c])) * (s.asc ? 1 : -1)); }
      const page = hit.slice(skip, skip + max);
      return { data: head ? null : page.map((r) => ({ ...r })), error: null, count: hit.length };
    };
    const q: any = {
      select: (c?: string, o?: { head?: boolean }) => { columns += c ?? ""; head = o?.head === true; return q; },
      update: (p: Row) => { op = "update"; patch = p; return q; },
      insert: (p: Row) => { op = "insert"; patch = p; return q; },
      upsert: (p: Row, o: { onConflict: string }) => { op = "upsert"; patch = p; conflict = o.onConflict; return q; },
      delete: () => { op = "delete"; return q; },
      eq: (c: string, v: unknown) => { filters.push((r) => r[c] === v); return q; },
      in: (c: string, v: unknown[]) => { filters.push((r) => v.includes(r[c])); return q; },
      is: (c: string, v: unknown) => { filters.push((r) => (r[c] ?? null) === v); return q; },
      not: (c: string, _o: string, v: unknown) => { filters.push((r) => (r[c] ?? null) !== v); return q; },
      gt: (c: string, v: string) => { filters.push((r) => r[c] != null && String(r[c]) > v); return q; },
      gte: (c: string, v: string) => { filters.push((r) => r[c] != null && String(r[c]) >= v); return q; },
      lt: (c: string, v: string) => { filters.push((r) => r[c] != null && String(r[c]) < v); return q; },
      lte: (c: string, v: string) => { filters.push((r) => r[c] != null && String(r[c]) <= v); return q; },
      range: (a: number, b: number) => { skip = a; max = b - a + 1; return q; },
      or: (expr: string) => {
        const parts = expr.split(",").map((p) => p.split("."));
        filters.push((r) => parts.some(([c, op, ...v]) => op === "lt" ? r[c] != null && String(r[c]) < v.join(".").replaceAll("\"", "") : String(r[c] ?? null) === v.join(".")));
        return q;
      },
      order: (c: string, o?: { ascending?: boolean }) => { sort = { c, asc: o?.ascending !== false }; return q; },
      limit: (n: number) => { max = n; return q; },
      maybeSingle: async () => { const r = run(); return { ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : null }; },
      single: async () => { const r = run(); return { ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : null }; },
      then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, no),
    };
    return q;
  };

  const rpc = async (fn: string, args: Record<string, any>) => {
    calls.push({ table: `rpc:${fn}`, op: "rpc" });
    if (opts.failRpc === fn) return { data: null, error: { message: "boom" } };
    if (fn === "lift_mail_suppression") {
      const row = tables.mail_suppression.find((r) => r.id === args.p_id && (r.lifted_at ?? null) === null);
      if (!row) return { data: false, error: null };
      Object.assign(row, { lifted_at: nowIso(), lifted_by: args.p_actor, lift_reason: args.p_reason });
      return { data: true, error: null };
    }
    if (fn === "suppress_mail") {
      const active = tables.mail_suppression.find((r) => r.email_key === key(args.p_email) && r.cause === args.p_cause && (r.lifted_at ?? null) === null);
      if (active) return { data: active.id, error: null };
      const row = { id: `sup-${++seq}`, email_key: key(args.p_email), cause: args.p_cause, scope: args.p_scope, source: args.p_source, user_id: args.p_user_id, created_by: args.p_actor, created_at: nowIso(), lifted_at: null };
      tables.mail_suppression.push(row);
      return { data: row.id, error: null };
    }
    throw new Error(`rpc ${fn} not in the stand-in`);
  };
  return { sb: { from, rpc } as any, tables, calls };
}
