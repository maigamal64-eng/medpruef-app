/**
 * a-chat-credits: the changeset on a throwaway PostgreSQL 16 cluster (npm run test:db:chat-credits), with the
 * real meter and turn loop on top. Opt-in only; a local socket in a temp folder, never a connection URL.
 */
import { execFile, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RpcClient } from "@/lib/ai/limits";
import { MODEL_IDS } from "@/lib/ai/pricing";
import { createMessageMeter } from "@/lib/mentor/meter";
import { MENTOR_MESSAGE_CAP_MICRO } from "@/lib/mentor/config";
import type { Wallet } from "@/lib/mentor/seam";
import { createRunMentorTurn } from "@/lib/mentor/turn";
import { COMP_LOT_SQL } from "../../../scripts/release/lib/gate-reads.mjs";
import { collect, makeDeps, turnInput, usage, type Step } from "../mentor/core/helpers";

const databaseEnabled = process.env.CHAT_CREDITS_DATABASE_TESTS === "1";
const PORT = "55491";
const CAP = MENTOR_MESSAGE_CAP_MICRO;
const run = promisify(execFile);
let pgBin = "";
let cluster = "";
let dataDir = "";
let running = false;

function discoverPgBin(): string {
  if (process.env.CHAT_CREDITS_PG_BIN) return resolve(process.env.CHAT_CREDITS_PG_BIN);
  for (const dir of ["/opt/homebrew/opt/postgresql@16/bin", "/usr/local/opt/postgresql@16/bin", "/usr/lib/postgresql/16/bin", ...(process.env.PATH ?? "").split(":")]) {
    if (["initdb", "pg_ctl", "psql"].every((name) => existsSync(join(dir, name)))) return dir;
  }
  throw new Error("PostgreSQL 16 binaries required. Set CHAT_CREDITS_PG_BIN or add them to PATH.");
}
const read = (path: string) => readFileSync(resolve(path), "utf8");
const BASE = [
  "supabase/migrations/20260428100000_ai_call_log.sql",
  "supabase/migrations/20261014090000_ai_call_log_cache_cols.sql",
  "supabase/migrations/20261014095000_ai_quota_rpc.sql",
  "supabase/migrations/20261022100000_mentor_ledger.sql",
  "supabase/migrations/20261022120000_mentor_admin_rollup.sql",
  "supabase/migrations/20261208090000_a38_mentor_spend_split.sql",
  "supabase/migrations/20261210090000_a40_mentor_rollup_statement_trigger.sql",
];
const UP = "supabase/migrations/20270124090000_a_chat_credits.sql";
const DOWN = "scripts/sql/track-a/a-chat-credits/down.sql";
const OLD_FUNCTIONS = ["_mentor_available", "_mentor_consume", "_mentor_settle_core", "_mentor_sweep_user", "mentor_reserve", "mentor_settle_input", "mentor_settle", "mentor_release", "mentor_sweep_stale", "mentor_balance", "mentor_reserved_attempt", "ai_spend_month", "ai_spend_month_split"];

const pgEnv = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("PG"))), LC_ALL: "C", LANG: "C" };
const psqlArgs = () => ["-X", "-h", cluster, "-p", PORT, "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-A", "-t", "-q"];
function binary(name: string, args: string[], input?: string) {
  const result = spawnSync(join(pgBin, name), args, { encoding: "utf8", env: pgEnv, input, timeout: 60_000 });
  if (result.error) throw result.error;
  return result;
}
function sql(text: string, allowFailure = false) {
  const result = binary("psql", psqlArgs(), text);
  if (!allowFailure && result.status !== 0) throw new Error(`Local PostgreSQL proof failed (${result.status}): ${result.stderr}\n${result.stdout}`);
  return result;
}
const value = (text: string) => sql(text).stdout.trim();
const num = (text: string) => Number(value(text));

const ARG_TYPES: Record<string, string> = {
  p_user: "uuid", p_request: "uuid", p_call_index: "smallint", p_ceiling_micro: "bigint", p_cap_micro: "bigint", p_calls: "jsonb",
  p_input_micro: "bigint", p_actual_micro: "bigint", p_usage: "jsonb", p_bill_user: "boolean", p_per_min: "integer", p_per_day: "integer", p_older_than: "interval", p_month: "text",
};
function lit(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return `'${(typeof v === "string" ? v : JSON.stringify(v)).replace(/'/g, "''")}'`;
}
/** PostgREST-shaped client: one connection per call, so two calls race for real. */
const pg: RpcClient = {
  async rpc(fn, args = {}) {
    const named = Object.entries(args).map(([k, v]) => `${k} => ${lit(v)}::${ARG_TYPES[k] ?? "text"}`).join(", ");
    try {
      const { stdout } = await run(join(pgBin, "psql"), [...psqlArgs(), "-c", `SET ROLE service_role`, "-c", `SELECT public.${fn}(${named})::text;`], { env: pgEnv });
      return { data: JSON.parse(stdout.trim()), error: null };
    } catch (err) {
      return { data: null, error: { message: String((err as Error).message).slice(0, 300) } };
    }
  },
};
const call = async (fn: string, args: Record<string, unknown>) => (await pg.rpc(fn, args)).data as Record<string, unknown>;

let seq = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
function learner(micro: number): string {
  const id = uuid();
  sql(`INSERT INTO public.users (id) VALUES ('${id}');`);
  if (micro > 0) value(`SET ROLE service_role; SELECT public.mentor_grant_credits('${id}', 'mentor_plus', 'whop_payment', 'pay_${id}', ${micro})::text;`);
  return id;
}
const wallet = (user: string) => JSON.parse(value(`SELECT public.mentor_balance('${user}')::text;`)) as { available_micro: number; reserved_micro: number; debt_micro: number; lots_micro: number };
const ledger = (request: string) => JSON.parse(value(`SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', kind, 'i', call_index, 'delta', delta_micro_usd, 'hold', hold_micro, 'cost', cost_micro, 'source', source, 'in', input_tokens) ORDER BY id), '[]')::text FROM public.ai_usage_ledger WHERE request_id = '${request}' AND kind <> 'settle_input';`)) as Array<{ kind: string; i: number; delta: number; hold: number; cost: number | null; source: string; in: number | null }>;
const sum = (rows: Array<{ cost: number | null; delta: number; hold: number }>, k: "cost" | "delta" | "hold") => rows.reduce((s, r) => s + (r[k] ?? 0), 0);
const USAGE = { model: "claude-sonnet-5-6", input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 5, cache_creation_input_tokens: 0 };
const item = (call_index: number, actual_micro: number, bill_user: boolean) => ({ call_index, actual_micro, bill_user, usage: USAGE });
const month = () => value(`SELECT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM');`);
const spend = () => ({ month: num(`SELECT public.ai_spend_month('${month()}');`), split: num(`SELECT (public.ai_spend_month_split('${month()}')->>'mentor_micro')::bigint;`), rollup: num(`SELECT COALESCE(sum(mentor_micro), 0) FROM public.ai_mentor_daily_cost WHERE timezone = 'UTC';`), overruns: num(`SELECT COALESCE(sum(overruns), 0) FROM public.ai_mentor_daily_cost WHERE timezone = 'UTC';`) });

describe.skipIf(!databaseEnabled)("a-chat-credits changeset on isolated PostgreSQL 16", () => {
  let before = "";
  const fingerprint = () => value(`SELECT string_agg(p.proname || ':' || md5(pg_get_functiondef(p.oid)), ',' ORDER BY p.proname) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname IN (${OLD_FUNCTIONS.map((f) => `'${f}'`).join(",")});`);

  beforeAll(() => {
    pgBin = discoverPgBin();
    expect(binary("initdb", ["--version"]).stdout).toMatch(/PostgreSQL\) 16\./);
    cluster = mkdtempSync(join(tmpdir(), "chc-pg16-"));
    dataDir = join(cluster, "data");
    const initialized = binary("initdb", ["-D", dataDir, "-U", "postgres", "-A", "trust", "--no-locale", "--encoding=UTF8"]);
    expect(initialized.status, initialized.stderr).toBe(0);
    const started = binary("pg_ctl", ["-D", dataDir, "-l", join(cluster, "server.log"), "-o", `-k ${cluster} -p ${PORT} -h ''`, "-w", "start"]);
    expect(started.status, started.stderr).toBe(0);
    running = true;
    sql(`CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
      GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;
      CREATE TABLE public.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, role text DEFAULT 'user', tier text DEFAULT 'free');
      CREATE TABLE public.payment_events (id bigserial PRIMARY KEY, event text, provider text DEFAULT 'whop', user_id uuid, amount_cents int, currency text, metadata jsonb, created_at timestamptz DEFAULT now());
      CREATE TABLE public.admin_audit_log (id bigserial PRIMARY KEY, actor_id uuid, actor_email text, action text, target_type text, target_id text, payload jsonb, created_at timestamptz DEFAULT now());
      CREATE TABLE public.flags (key text PRIMARY KEY, enabled boolean, env text, rollout_pct int, updated_at timestamptz DEFAULT now());`);
    for (const m of BASE) sql(read(m));
    before = fingerprint();
    expect(before.split(",")).toHaveLength(OLD_FUNCTIONS.length);
    sql(read(UP));
    sql(read(UP));
  }, 180_000);

  afterAll(() => {
    if (running) binary("pg_ctl", ["-D", dataDir, "-m", "immediate", "-w", "stop"]);
    if (cluster) rmSync(cluster, { recursive: true, force: true });
  });

  it("applies twice, leaves every old function as it was, and is open to service_role only", () => {
    expect(fingerprint()).toBe(before);
    for (const f of ["mentor_reserve_message(uuid,uuid,smallint,bigint,bigint)", "mentor_settle_message(uuid,jsonb)", "mentor_swept_message_rest()"]) {
      expect(value(`SELECT has_function_privilege('service_role', 'public.${f}', 'EXECUTE');`), f).toBe("t");
      for (const role of ["anon", "authenticated"]) expect(value(`SELECT has_function_privilege('${role}', 'public.${f}', 'EXECUTE');`), `${f} ${role}`).toBe("f");
      // Same security mode and search path as mentor_reserve and mentor_settle.
      expect(value(`SELECT prosecdef::text || ' ' || array_to_string(proconfig, ',') FROM pg_proc WHERE oid = 'public.${f}'::regprocedure;`), f).toBe("false search_path=public, pg_temp");
    }
  });

  it("the old path books what it booked before: no full ceiling, no mark, no trigger row", async () => {
    const user = learner(100_000);
    const request = uuid();
    expect(await call("mentor_reserve", { p_user: user, p_request: request, p_call_index: 0, p_ceiling_micro: 7_000 })).toMatchObject({ ok: true, remaining_micro: 93_000 });
    expect(await call("mentor_settle", { p_request: request, p_call_index: 0, p_actual_micro: 900, p_usage: USAGE, p_bill_user: true })).toMatchObject({ ok: true, charged_micro: 900, billed_to: "user", overrun: false });
    expect(value(`SELECT full_ceiling_micro IS NULL FROM public.ai_mentor_reservation WHERE request_id = '${request}';`)).toBe("t");
    const stale = uuid();
    await call("mentor_reserve", { p_user: user, p_request: stale, p_call_index: 0, p_ceiling_micro: 7_000 });
    sql(`UPDATE public.ai_mentor_reservation SET created_at = now() - interval '16 minutes' WHERE request_id = '${stale}';`);
    await call("mentor_sweep_stale", { p_older_than: "15 minutes" });
    expect(ledger(stale).filter((r) => r.kind === "house_cost")).toEqual([expect.objectContaining({ cost: 7_000, source: "mentor_call" })]);
    // A message call on a row of the old kind is refused, not mixed.
    expect(await call("mentor_settle_message", { p_request: request, p_calls: [item(0, 1, true)] })).toMatchObject({ ok: false, reason: "invalid_args" });
  });

  it("a cheap message pays its real cost and the rest of the hold comes back", async () => {
    const user = learner(100_000);
    const request = uuid();
    expect(await call("mentor_reserve_message", { p_user: user, p_request: request, p_call_index: 0, p_ceiling_micro: 141_280, p_cap_micro: CAP })).toEqual({ ok: true, remaining_micro: 75_000 });
    expect(await call("mentor_reserved_attempt", { p_user: user, p_request: request, p_per_min: 6, p_per_day: 60 })).toMatchObject({ ok: true, day_used: 1 });
    expect(await call("mentor_settle_message", { p_request: request, p_calls: [item(0, 9_400, true)] })).toEqual({ ok: true, user_micro: 9_400, house_micro: 0, overrun: false });
    expect(wallet(user)).toMatchObject({ available_micro: 90_600, reserved_micro: 0, debt_micro: 0 });
    expect(ledger(request).map((r) => [r.kind, r.cost, r.hold, r.source])).toEqual([["reserve", null, 25_000, "mentor_call"], ["settle", 9_400, -9_400, "mentor_call"], ["release", null, -15_600, "mentor_call"]]);
  });

  it("a dear message over three rounds and a retry takes exactly 25,000; the full cost is booked and counted once", async () => {
    const user = learner(25_000);
    const request = uuid();
    const start = spend();
    for (const i of [0, 1, 2, 3]) expect((await call("mentor_reserve_message", { p_user: user, p_request: request, p_call_index: i, p_ceiling_micro: 141_280, p_cap_micro: CAP })).ok, `call ${i}`).toBe(true);
    expect(wallet(user)).toMatchObject({ available_micro: 0, reserved_micro: 25_000 });
    const calls = [item(0, 14_000, true), item(1, 30_000, false), item(2, 16_500, true), item(3, 12_000, true)];
    expect(await call("mentor_settle_message", { p_request: request, p_calls: calls })).toEqual({ ok: true, user_micro: 25_000, house_micro: 47_500, overrun: false });
    expect(wallet(user)).toMatchObject({ available_micro: 0, reserved_micro: 0, debt_micro: 0, lots_micro: 0 });
    const rows = ledger(request);
    expect(rows.filter((r) => r.cost !== null).map((r) => [r.i, r.kind, r.cost, r.source, r.in])).toEqual([
      [0, "settle", 14_000, "mentor_call", 100],
      [1, "house_cost", 30_000, "mentor_paid_house", 100],
      [2, "settle", 11_000, "mentor_call", 100],
      [2, "house_cost", 5_500, "mentor_over_cap", null],
      [3, "house_cost", 12_000, "mentor_over_cap", 100],
    ]);
    expect(sum(rows, "cost")).toBe(72_500);
    expect(sum(rows, "delta")).toBe(-25_000);
    expect(sum(rows, "hold")).toBe(0);
    const end = spend();
    expect({ month: end.month - start.month, split: end.split - start.split, rollup: end.rollup - start.rollup, overruns: end.overruns - start.overruns }).toEqual({ month: 72_500, split: 72_500, rollup: 72_500, overruns: 0 });
    // The same settle again (a lost reply): nothing new, the same receipt.
    expect(await call("mentor_settle_message", { p_request: request, p_calls: calls })).toMatchObject({ ok: true, duplicate: true, user_micro: 25_000, house_micro: 47_500 });
    expect(ledger(request)).toHaveLength(rows.length);
  });

  it("exactly 25,000 starts, 24,999 does not, and nothing is written for the refused one", async () => {
    const enough = learner(25_000);
    expect((await call("mentor_reserve_message", { p_user: enough, p_request: uuid(), p_call_index: 0, p_ceiling_micro: 141_280, p_cap_micro: CAP })).ok).toBe(true);
    const short = learner(24_999);
    const request = uuid();
    expect(await call("mentor_reserve_message", { p_user: short, p_request: request, p_call_index: 0, p_ceiling_micro: 1, p_cap_micro: CAP })).toMatchObject({ ok: false, reason: "insufficient", remaining_micro: 24_999 });
    expect(ledger(request)).toEqual([]);
  });

  it("two messages at the same moment with 25,000: one starts; with 50,000 both do, and neither leaves a debt", async () => {
    const reserve = (user: string, request: string) => call("mentor_reserve_message", { p_user: user, p_request: request, p_call_index: 0, p_ceiling_micro: 141_280, p_cap_micro: CAP });
    for (let i = 0; i < 5; i++) {
      const user = learner(25_000);
      const both = await Promise.all([reserve(user, uuid()), reserve(user, uuid())]);
      expect(both.filter((r) => r.ok === true)).toHaveLength(1);
      expect(both.find((r) => r.ok !== true)).toMatchObject({ reason: "insufficient" });
    }
    const user = learner(50_000);
    const [a, b] = [uuid(), uuid()];
    expect((await Promise.all([reserve(user, a), reserve(user, b)])).every((r) => r.ok === true)).toBe(true);
    await Promise.all([a, b].map((r) => call("mentor_settle_message", { p_request: r, p_calls: [item(0, 90_000, true)] })));
    expect(wallet(user)).toMatchObject({ available_micro: 0, reserved_micro: 0, debt_micro: 0 });
  });

  it("a later call needs the open message of the same learner", async () => {
    const user = learner(100_000);
    const other = learner(100_000);
    const request = uuid();
    const later = (u: string, i = 1) => call("mentor_reserve_message", { p_user: u, p_request: request, p_call_index: i, p_ceiling_micro: 10, p_cap_micro: CAP });
    expect(await later(user)).toMatchObject({ ok: false, reason: "invalid_args" });
    await call("mentor_reserve_message", { p_user: user, p_request: request, p_call_index: 0, p_ceiling_micro: 30_000, p_cap_micro: CAP });
    expect(await later(other)).toMatchObject({ ok: false, reason: "invalid_args" });
    expect(await later(user)).toEqual({ ok: true, remaining_micro: 75_000 });
    expect(await later(user)).toMatchObject({ ok: true, duplicate: true });
    expect(num(`SELECT full_ceiling_micro FROM public.ai_mentor_reservation WHERE request_id = '${request}';`)).toBe(30_010);
    expect(await call("mentor_release", { p_request: request, p_call_index: 0 })).toMatchObject({ ok: true });
    expect(await later(user, 2)).toMatchObject({ ok: false, duplicate: true, reason: "already_closed" });
    expect(wallet(user)).toMatchObject({ available_micro: 100_000, reserved_micro: 0 });
  });

  it("refusals and failures cost the learner nothing and carry their own mark", async () => {
    const user = learner(30_000);
    const request = uuid();
    for (const i of [0, 1]) await call("mentor_reserve_message", { p_user: user, p_request: request, p_call_index: i, p_ceiling_micro: 141_280, p_cap_micro: CAP });
    expect(await call("mentor_settle_message", { p_request: request, p_calls: [item(0, 41_000, false), item(1, 9_000, false)] })).toEqual({ ok: true, user_micro: 0, house_micro: 50_000, overrun: false });
    expect(wallet(user)).toMatchObject({ available_micro: 30_000, reserved_micro: 0, debt_micro: 0 });
    expect(ledger(request).filter((r) => r.kind === "house_cost").map((r) => r.source)).toEqual(["mentor_paid_house", "mentor_paid_house"]);
    expect(num(`SELECT count(*) FROM public.ai_usage_ledger WHERE user_id = '${user}' AND kind = 'house_cost' AND source = 'mentor_call';`)).toBe(0);
  });

  it("a crashed message: the sweep gives the hold back and books every ceiling in full", async () => {
    const user = learner(25_000);
    const request = uuid();
    const start = spend().month;
    for (const i of [0, 1]) await call("mentor_reserve_message", { p_user: user, p_request: request, p_call_index: i, p_ceiling_micro: 141_280, p_cap_micro: CAP });
    sql(`UPDATE public.ai_mentor_reservation SET created_at = now() - interval '16 minutes' WHERE request_id = '${request}';`);
    expect(await call("mentor_sweep_stale", { p_older_than: "15 minutes" })).toMatchObject({ ok: true, settled: 1 });
    expect(wallet(user)).toMatchObject({ available_micro: 25_000, reserved_micro: 0, debt_micro: 0 });
    expect(spend().month - start).toBe(282_560);
    expect(await call("mentor_settle_message", { p_request: request, p_calls: [item(0, 5, true)] })).toMatchObject({ ok: true, duplicate: true, user_micro: 0, house_micro: 282_560 });
  });

  it("L1: the Ops read of gift holders leaves a crashed paid message out and keeps today's crash and today's refusals", async () => {
    const user = learner(0);
    value(`SET ROLE service_role; SELECT public.mentor_grant_credits('${user}', 'gift_admin', 'admin_gift', 'gift_${user}', 200000)::text;`);
    // The only gift holder in this database.
    const houseMicro = () => num(`SELECT house_micro FROM (${COMP_LOT_SQL}) h;`);
    expect(houseMicro()).toBe(0);
    const paid = uuid();
    expect((await call("mentor_reserve_message", { p_user: user, p_request: paid, p_call_index: 0, p_ceiling_micro: 141_280, p_cap_micro: CAP })).ok).toBe(true);
    sql(`UPDATE public.ai_mentor_reservation SET created_at = now() - interval '16 minutes' WHERE request_id = '${paid}';`);
    await call("mentor_sweep_stale", { p_older_than: "15 minutes" });
    // The two rows of the finding: the hold under today's mark, the rest under the paid one.
    expect(ledger(paid).filter((r) => r.kind === "house_cost").map((r) => [r.cost, r.source])).toEqual([[116_280, "mentor_paid_house"], [25_000, "mentor_call"]]);
    expect(value(`SELECT source_id FROM public.ai_usage_ledger WHERE request_id = '${paid}' AND source = 'mentor_paid_house';`)).toBe(`${paid}:swept`);
    expect(houseMicro()).toBe(0);
    const old = uuid();
    await call("mentor_reserve", { p_user: user, p_request: old, p_call_index: 0, p_ceiling_micro: 7_000 });
    sql(`UPDATE public.ai_mentor_reservation SET created_at = now() - interval '16 minutes' WHERE request_id = '${old}';`);
    await call("mentor_sweep_stale", { p_older_than: "15 minutes" });
    expect(houseMicro()).toBe(7_000);
  });

  it("a refund while the answer is written never leaves a debt from this message", async () => {
    const user = learner(25_000);
    const request = uuid();
    await call("mentor_reserve_message", { p_user: user, p_request: request, p_call_index: 0, p_ceiling_micro: 141_280, p_cap_micro: CAP });
    value(`SET ROLE service_role; SELECT public.mentor_clawback('whop_payment', 'pay_${user}', 'refund')::text;`);
    expect(await call("mentor_settle_message", { p_request: request, p_calls: [item(0, 18_000, true)] })).toEqual({ ok: true, user_micro: 0, house_micro: 18_000, overrun: false });
    expect(wallet(user)).toMatchObject({ available_micro: 0, reserved_micro: 0, debt_micro: 0 });
  });

  it("bad input writes nothing", async () => {
    const user = learner(25_000);
    const request = uuid();
    await call("mentor_reserve_message", { p_user: user, p_request: request, p_call_index: 0, p_ceiling_micro: 141_280, p_cap_micro: CAP });
    for (const p_calls of [[], {}, [item(0, -1, true)], [item(0, 5, true), item(0, 5, true)], [item(16, 5, true)], [{ call_index: 0, actual_micro: 5 }], [{ call_index: 0, bill_user: true }]]) {
      expect(await call("mentor_settle_message", { p_request: request, p_calls }), JSON.stringify(p_calls)).toMatchObject({ ok: false, reason: "invalid_args" });
    }
    expect(await call("mentor_settle_message", { p_request: uuid(), p_calls: [item(0, 5, true)] })).toMatchObject({ ok: false, reason: "not_found" });
    expect(ledger(request).map((r) => r.kind)).toEqual(["reserve"]);
  });

  it("the real turn loop on the real SQL: tool round, cut off, retry, answer", async () => {
    const user = learner(40_000);
    const request = uuid();
    const dear = (cacheWrite: number, output: number) => usage(500, output, { cache_creation_input_tokens: cacheWrite });
    const steps: Step[] = [
      { text: "", toolUses: [{ id: "t", name: "get_dates" }], usage: dear(8_000, 300) },
      { text: "Die Anmeldung läuft online. Danach", stopReason: "max_tokens", usage: dear(100, 1_500) },
      { text: "Online über das Portal.", usage: dear(100, 600) },
    ];
    const env = makeDeps(steps, { cfg: { modelDefault: MODEL_IDS.SONNET_5_6, messageCapMicro: CAP } });
    env.deps.meter = createMessageMeter(pg, user, CAP);
    env.deps.wallet = { ...env.deps.wallet, balance: async () => { const b = wallet(user); return { availableMicro: b.available_micro, lotsMicro: b.lots_micro, reservedMicro: b.reserved_micro, debtMicro: b.debt_micro, nextExpiry: null, everGranted: true, lots: [] }; } } satisfies Wallet;
    const events = await collect(createRunMentorTurn({ alert: () => {} })(env.deps, turnInput({ userId: user, requestId: request })));
    // 24,000 (tool round) + 7,250 (answer) are the learner's, 16,250 (cut off) the house's.
    expect(events.at(-1)).toMatchObject({ type: "final", result: "answer", charged: true, credits_used: 5, credits_left: 3, messages_left_estimate: 0 });
    expect(wallet(user)).toMatchObject({ available_micro: 15_000, reserved_micro: 0, debt_micro: 0 });
    expect(sum(ledger(request), "cost")).toBe(24_000 + 16_250 + 7_250);
  });

  it("the way back: refuses while a message is open, gives up on a held table, then restores the schema; the changeset applies again", async () => {
    const functions = () => value(`SELECT count(*) FROM pg_proc WHERE proname IN ('mentor_reserve_message', 'mentor_settle_message', 'mentor_swept_message_rest');`);
    const columns = () => value(`SELECT count(*) FROM information_schema.columns WHERE table_name = 'ai_mentor_reservation' AND column_name = 'full_ceiling_micro';`);
    sql(`UPDATE public.ai_mentor_reservation SET created_at = now() - interval '16 minutes' WHERE status = 'open';`);
    await call("mentor_sweep_stale", { p_older_than: "15 minutes" });
    const user = learner(25_000);
    const request = uuid();
    await call("mentor_reserve_message", { p_user: user, p_request: request, p_call_index: 0, p_ceiling_micro: 141_280, p_cap_micro: CAP });
    expect(sql(read(DOWN), true).stderr).toMatch(/open paid-model messages/);
    expect(functions()).toBe("3");
    await call("mentor_release", { p_request: request, p_call_index: 0 });
    // L4: a long read holds the table. The way back gives up after 3 seconds and changes nothing.
    const reader = spawn(join(pgBin, "psql"), psqlArgs(), { env: pgEnv, stdio: ["pipe", "pipe", "pipe"] });
    const closed = new Promise((done) => reader.once("close", done));
    try {
      const holding = new Promise<void>((done, fail) => { reader.stdout.on("data", (d: Buffer) => { if (String(d).includes("holding")) done(); }); reader.once("error", fail); });
      reader.stdin.write("BEGIN; SELECT 'holding', count(*) FROM public.ai_mentor_reservation;\n");
      await holding;
      const started = Date.now();
      const blocked = sql(read(DOWN), true);
      const waited = Date.now() - started;
      expect(blocked.status).not.toBe(0);
      expect(blocked.stderr).toMatch(/lock timeout/);
      expect(waited).toBeGreaterThan(2_500);
      expect(waited).toBeLessThan(10_000);
      expect(functions()).toBe("3");
      expect(columns()).toBe("1");
      expect(value(`SELECT count(*) FROM pg_trigger WHERE tgname = 'mentor_swept_message_rest';`)).toBe("1");
    } finally {
      reader.stdin.end("ROLLBACK;\n");
      await closed;
    }
    sql(read(DOWN));
    sql(read(DOWN));
    expect(functions()).toBe("0");
    expect(columns()).toBe("0");
    expect(fingerprint()).toBe(before);
    expect(await call("mentor_reserve", { p_user: user, p_request: uuid(), p_call_index: 0, p_ceiling_micro: 100 })).toMatchObject({ ok: true });
    sql(read(UP));
  });
});
