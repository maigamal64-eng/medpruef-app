/**
 * Kassa dry replays for renew-early (a-kassa-renew-early-1122, N2 night of Mon 23 Nov).
 *
 * Same harness as replay.test.ts (throwaway PostgreSQL built from the production migration set, flip stage plus
 * 20270104090000, supabase-js for real, signed bodies through POST /api/webhooks/whop, Whop GETs from fixtures,
 * every other outbound call blocked), with WHOP_EXTENSIONS_ENABLED=true. There are no recorded early-renewal
 * payloads (the flag has been off), so each case is SYNTHESIZED from the real fixture bodies: same shapes,
 * adapted ids, plan, membership and metadata. Opt-in: npm run test:replay:whop. Report: KASSA_REPLAY_REPORT.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { LocalCluster } from "./local-pg";
import { PgRest, lit } from "./pgrest";
import { whopSignedHeaders } from "../../unit/helpers/whop-signed";
import { DAY, FLIP_ENV, KEEP_ENV, PGREST_HOST } from "./world";

const enabled = process.env.KASSA_REPLAY === "1";
const REPO = resolve(__dirname, "../../..");
const FIX = join(__dirname, "fixtures");
const HOUR = 3_600_000;

const sent = vi.hoisted(() => ({ sentry: [] as Array<{ level: string; message: string }>, mail: [] as Array<{ to: unknown; subject: unknown }> }));
vi.mock("@sentry/nextjs", () => ({
  captureMessage: (message: string, level = "info") => { sent.sentry.push({ level: String(level), message: String(message) }); },
  captureException: (err: unknown) => { sent.sentry.push({ level: "exception", message: err instanceof Error ? err.message : String(err) }); },
  withScope: (fn: (s: unknown) => void) => fn({ setTag() {}, setExtra() {}, setLevel() {} }),
  addBreadcrumb: () => {},
}));
vi.mock("@/lib/email/zoho", () => ({
  sendZohoEmail: async (args: { to?: unknown; subject?: unknown }) => {
    sent.mail.push({ to: args?.to, subject: args?.subject });
    return { ok: true, messageId: "replay-not-sent" };
  },
}));

type Json = Record<string, unknown>;
const real = (name: string): Json => JSON.parse(readFileSync(join(FIX, "real", `${name}.json`), "utf8"));
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const idOf = (o: unknown) => (o as { id: string }).id;
const meta = (p: Json) => (p.metadata ?? {}) as Json;
const emailOf = (p: Json) => (p.user as { email: string }).email;
const iso = (t: number) => new Date(t).toISOString();
const ms = (v: string | null | undefined) => (v ? Date.parse(v) : NaN);
/** Month arithmetic as the SQL does it; only used on days 1 to 28, where it equals calendar months. */
const addMonths = (t: number, n: number) => { const d = new Date(t); d.setUTCMonth(d.getUTCMonth() + n); return d.getTime(); };
/** A future 15th at 12:00 UTC, at least `minDays` ahead (month arithmetic stays exact on it). */
const next15th = (minDays: number) => {
  const d = new Date(Date.now() + minDays * DAY);
  d.setUTCHours(12, 0, 0, 0);
  if (d.getUTCDate() > 15) d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(15);
  return d.getTime();
};

let cluster: LocalCluster;
let pg: PgRest;
let POST: (req: NextRequest) => Promise<Response>;
let template = "";
let dbCounter = 0;
let savedEnv: NodeJS.ProcessEnv = { ...process.env };
const outbound: Array<{ method: string; url: string; status: number; body?: unknown }> = [];
const whopObjects = new Map<string, Json>();
const results: Array<Json> = [];
let cancelStub = false;

function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = input instanceof Request ? input : new Request(input, init);
  const url = new URL(req.url);
  if (url.host === PGREST_HOST) return pg.handle(req);
  const method = req.method.toUpperCase();
  const where = `${url.host}${url.pathname.replace(/\/bot[^/]+\//, "/bot<masked>/")}`;
  if (url.host === "api.whop.com" && method === "GET") {
    const m = /^\/api\/v1\/(payments|memberships)\/([A-Za-z0-9_]+)$/.exec(url.pathname);
    const obj = m ? whopObjects.get(m[2]) : undefined;
    const status = obj ? 200 : 404;
    outbound.push({ method, url: where, status });
    return Promise.resolve(new Response(JSON.stringify(obj ?? { error: { message: "not found in replay fixtures" } }), { status, headers: { "content-type": "application/json", "api-version-date": "2025-01-01" } }));
  }
  // The one Whop write the switch makes: POST /v1/memberships/<id>/cancel {cancellation_mode: at_period_end}.
  // Stubbed as Whop answers (the membership, now cancel_at_period_end true) and recorded; nothing leaves.
  const cancel = method === "POST" && url.host === "api.whop.com" ? /^\/api\/v1\/memberships\/(mem_[A-Za-z0-9]+)\/cancel$/.exec(url.pathname) : null;
  if (cancel && cancelStub) {
    return req.text().then((text) => {
      const obj = whopObjects.get(cancel[1]);
      outbound.push({ method, url: where, status: obj ? 200 : 404, body: { json: text, idempotency_key: req.headers.get("idempotency-key"), api_version_date: req.headers.get("api-version-date"), has_authorization: Boolean(req.headers.get("authorization")) } });
      if (!obj) return new Response(JSON.stringify({ error: { message: "not found in replay fixtures" } }), { status: 404 });
      const updated = { ...obj, cancel_at_period_end: true, cancelation_status: "pending" };
      whopObjects.set(cancel[1], updated);
      return new Response(JSON.stringify(updated), { status: 200, headers: { "content-type": "application/json" } });
    });
  }
  outbound.push({ method, url: where, status: 503 });
  return Promise.resolve(new Response(JSON.stringify({ error: "replay: outbound blocked" }), { status: 503 }));
}

function freshDb(label: string): void {
  dbCounter += 1;
  pg.database = cluster.clone(template, `r${dbCounter}_${label.replace(/[^a-z0-9]/gi, "_").toLowerCase()}`.slice(0, 60));
  sent.sentry.length = 0;
  sent.mail.length = 0;
  outbound.length = 0;
  pg.log.length = 0;
}

function seedUser(id: string, email: string, tier: string, tierExpires: number | null): void {
  pg.exec(`INSERT INTO public.users (id, email, role, tier, tier_expires_at, created_at, referrals_enabled)
    VALUES (${lit(id)}, ${lit(email)}, 'user', ${lit(tier)}, ${tierExpires ? lit(iso(tierExpires)) : "NULL"}, now() - interval '60 days', true)`);
}
function seedSub(r: { user: string; tier: string; pay: string; mem: string | null; provider?: string; method?: string; cents: number; start: number; end: number; months: number }): string {
  const rows = pg.returning<{ id: string }>(`INSERT INTO public.subscriptions (user_id, tier, status, payment_provider, payment_method, amount_cents, currency, provider_payment_id, whop_membership_id, started_at, expires_at, granted_payment_ids)
    VALUES (${lit(r.user)}, ${lit(r.tier)}, 'active', ${lit(r.provider ?? "whop")}, ${lit(r.method ?? "card")}, ${r.cents}, 'EUR', ${lit(r.pay)}, ${r.mem ? lit(r.mem) : "NULL"}, ${lit(iso(r.start))}, ${lit(iso(r.end))},
    ${lit(JSON.stringify([{ payment_id: r.pay, amount_cents: r.cents, added_months: r.months, granted_at: iso(r.start) }]))}::jsonb) RETURNING id`);
  return rows[0].id;
}

interface Sub { user_id: string; tier: string; status: string; provider_payment_id: string | null; whop_membership_id: string | null; amount_cents: number | null; started_at: string | null; expires_at: string | null; cancelled_at: string | null; payment_provider: string; granted_payment_ids: Array<Json> }
interface S {
  subs: Sub[];
  user: { tier: string; tier_expires_at: string | null };
  receipts: Array<{ payment_id: string; grant_mode: string }>;
  pevents: Array<{ event: string; payment_id: string | null }>;
  claims: Array<{ event_id: string; payload: Json | null }>;
  uevents: string[];
}
function state(userId: string): S {
  return {
    subs: pg.rows<Sub>(`SELECT user_id, tier, status, provider_payment_id, whop_membership_id, amount_cents, started_at, expires_at, cancelled_at, payment_provider, granted_payment_ids FROM public.subscriptions ORDER BY created_at, id`),
    user: pg.rows<{ tier: string; tier_expires_at: string | null }>(`SELECT tier, tier_expires_at FROM public.users WHERE id = ${lit(userId)}`)[0],
    receipts: pg.rows(`SELECT payment_id, grant_mode FROM public.whop_paid_grant_receipts ORDER BY payment_id`),
    pevents: pg.rows(`SELECT event, payment_id FROM public.payment_events ORDER BY id`),
    claims: pg.rows(`SELECT event_id, payload FROM public.processed_webhook_events WHERE provider = 'whop' ORDER BY processed_at`),
    uevents: pg.rows<{ event_type: string }>(`SELECT event_type FROM public.user_events ORDER BY id`).map((r) => r.event_type),
  };
}
const subOf = (s: S, mem: string) => s.subs.find((x) => x.whop_membership_id === mem);

function envelope(type: string, data: Json) {
  const msgId = `msg_RP${crypto.randomBytes(9).toString("hex")}`;
  return { msgId, body: JSON.stringify({ id: msgId, api_version: "v1", api_version_date: null, timestamp: new Date().toISOString(), data, type }) };
}
async function deliver(type: string, data: Json): Promise<{ status: number; json: Json; again: () => Promise<{ status: number; json: Json }> }> {
  const e = envelope(type, data);
  const post = async () => {
    const res = await POST(new NextRequest("https://medpruf.com/api/webhooks/whop", { method: "POST", headers: whopSignedHeaders(e.body, { id: e.msgId }), body: e.body }));
    const text = await res.text();
    let json: Json = {};
    try { json = JSON.parse(text) as Json; } catch { json = { raw: text }; }
    return { status: res.status, json };
  };
  return { ...(await post()), again: post };
}
const sentryErrors = () => sent.sentry.filter((x) => x.level === "error" || x.level === "exception");

// ── synthesized bodies ──
// One-time learner (mem_A): the real bank-transfer one-time payment (plan_ot8b..., billing_reason one_time; its real membership body has renewal fields null).
const oneTimePay = () => real("payment-refunded-bank-transfer");
const ONE_USER = () => meta(oneTimePay()).medpruef_user_id as string;
// Renewing learner (mem_C): the real monthly payment and membership.
const monthlyPay = () => real("payment-grant-monthly");
const monthlyMem = () => real("membership-grant-monthly");
const RENEW_USER = () => meta(monthlyPay()).medpruef_user_id as string;
/** A new 3-month payment on a new membership, synthesized from the real payment-grant-3mo body. */
function newPayment(userId: string, payId: string, memId: string): Json {
  const base = real("payment-grant-3mo");
  return { ...base, id: payId, membership: { ...(base.membership as Json), id: memId }, metadata: { ...meta(base), medpruef_user_id: userId } };
}
/** refund.created for a payment, synthesized from the real refund body (payment block adapted). */
function refundOf(payId: string, memId: string, userId: string, planId: string, tier: string, rfId: string): Json {
  const r = clone(real("refund"));
  const p = r.payment as Json;
  return { ...r, id: rfId, payment: { ...p, id: payId, membership: { ...(p.membership as Json), id: memId }, metadata: { tier, medpruef_user_id: userId }, plan: { id: planId, metadata: { tier } } } };
}
const deactivated = (mem: Json, memId: string, userId: string): Json => ({ ...clone(mem), id: memId, status: "completed", metadata: { ...meta(mem), medpruef_user_id: userId } });

function record(name: string, fixture: string, expected: string, observed: unknown, pass: boolean, extra: Json = {}) {
  results.push({ name, synthesized_from: fixture, expected, observed, pass, ...extra });
}
const trim = (s: S) => ({
  subs: s.subs.map((x) => ({ tier: x.tier, status: x.status, provider: x.payment_provider, pin: x.whop_membership_id, started_at: x.started_at, expires_at: x.expires_at, payments: x.granted_payment_ids.map((g) => `${g.payment_id}:${g.added_months}`) })),
  user: s.user, receipts: s.receipts, payment_events: s.pevents.map((e) => e.event), user_events: s.uevents, sentry: [...sent.sentry],
});

describe.skipIf(!enabled)("Kassa renew-early replays (synthesized from real Whop bodies; WHOP_EXTENSIONS_ENABLED=true)", () => {
  beforeAll(async () => {
    savedEnv = { ...process.env };
    for (const k of Object.keys(process.env)) if (!KEEP_ENV.test(k)) delete process.env[k];
    Object.assign(process.env, FLIP_ENV);
    vi.stubGlobal("fetch", fakeFetch);
    cluster = new LocalCluster(REPO, "55448");
    cluster.start();
    template = cluster.buildTemplate("flip");
    pg = new PgRest(cluster.info.pgBin, cluster.info.socketDir, cluster.info.port, template);
    ({ POST } = await import("@/app/api/webhooks/whop/route"));
  }, 600_000);

  afterAll(() => {
    vi.unstubAllGlobals();
    for (const k of Object.keys(process.env)) delete process.env[k];
    Object.assign(process.env, savedEnv);
    if (process.env.KASSA_REPLAY_RENEW_EARLY_REPORT) {
      writeFileSync(process.env.KASSA_REPLAY_RENEW_EARLY_REPORT, JSON.stringify({ ran_at: new Date().toISOString(), schema: { applied: cluster?.info?.applied.length ?? 0, applied_has_20270104: (cluster?.info?.applied ?? []).some((f) => f.includes("20270104090000")) }, results }, null, 1));
    }
    cluster?.stop();
  });

  const flagOn = () => { process.env.WHOP_EXTENSIONS_ENABLED = "true"; delete process.env.WHOP_SWITCH_CANCEL_ENABLED; cancelStub = false; };
  const switchOn = () => { process.env.WHOP_EXTENSIONS_ENABLED = "true"; process.env.WHOP_SWITCH_CANCEL_ENABLED = "true"; cancelStub = true; };
  const flagOff = () => { delete process.env.WHOP_EXTENSIONS_ENABLED; delete process.env.WHOP_SWITCH_CANCEL_ENABLED; cancelStub = false; };

  // One-time learner on mem_A (real bank-transfer one-time bodies) until T, then a new 3 month payment on mem_B.
  const MEM_A = () => idOf(oneTimePay().membership);
  const PAY_A = () => idOf(oneTimePay());
  const MEM_B = "mem_RPrenewEarlyB1";
  const PAY_B = "pay_RPrenewEarlyB1";
  async function earlyRenewalScenario(label: string) {
    freshDb(label);
    const T = next15th(12);
    const now = Date.now();
    const u = ONE_USER();
    seedUser(u, emailOf(oneTimePay()), "pro", T);
    seedSub({ user: u, tier: "first_month_19", pay: PAY_A(), mem: MEM_A(), cents: 1900, start: now - 20 * DAY, end: T, months: 1 });
    const before = state(u);
    const got = await deliver("payment.succeeded", newPayment(u, PAY_B, MEM_B));
    const after = state(u);
    return { T, now, u, before, got, after };
  }

  it("(a) one-time early renewal [synthesized from payment-refunded-bank-transfer + payment-grant-3mo]: own row pinned to mem_B from T; mem_A untouched; redelivery changes nothing", async () => {
    flagOn();
    const { T, u, before, got, after } = await earlyRenewalScenario("a_one_time");
    const A = subOf(after, MEM_A())!, B = subOf(after, MEM_B)!;
    const dup = await got.again();
    const after2 = state(u);
    const bEnd = addMonths(T, 3);
    const pass = got.status === 200 && after.subs.length === 2 && JSON.stringify(A) === JSON.stringify(subOf(before, MEM_A())) && A.status === "active"
      && B.status === "active" && B.tier === "first_3mo_27" && B.provider_payment_id === PAY_B && ms(B.started_at) === T && ms(B.expires_at) === bEnd
      && B.granted_payment_ids.length === 1 && B.granted_payment_ids[0].payment_id === PAY_B && B.granted_payment_ids[0].added_months === 3
      && after.user.tier === "pro" && ms(after.user.tier_expires_at) === bEnd
      && after.receipts.some((r) => r.payment_id === PAY_B && r.grant_mode === "inserted") && after.pevents.some((e) => e.event === "grant_succeeded" && e.payment_id === PAY_B)
      && sentryErrors().length === 0 && dup.json.duplicate === true && JSON.stringify(after2.subs) === JSON.stringify(after.subs) && JSON.stringify(after2.user) === JSON.stringify(after.user);
    record("(a) one-time early renewal", "payment-refunded-bank-transfer (mem_A) + payment-grant-3mo (mem_B)", "2 rows; mem_A unchanged; mem_B row pinned, starts T, ends T+3 months; tier_expires_at = mem_B end; receipt inserted; grant_succeeded; no Sentry error; redelivery duplicate", trim(after2), pass);
    expect(got.status).toBe(200);
    expect(after.subs).toHaveLength(2);
    expect(A).toEqual(subOf(before, MEM_A()));
    expect(B).toMatchObject({ tier: "first_3mo_27", status: "active", provider_payment_id: PAY_B });
    expect(ms(B.started_at)).toBe(T);
    expect(ms(B.expires_at)).toBe(bEnd);
    expect(B.granted_payment_ids).toHaveLength(1);
    expect(B.granted_payment_ids[0]).toMatchObject({ payment_id: PAY_B, added_months: 3 });
    expect(after.user.tier).toBe("pro");
    expect(ms(after.user.tier_expires_at)).toBe(bEnd);
    expect(after.receipts).toContainEqual({ payment_id: PAY_B, grant_mode: "inserted" });
    expect(after.pevents).toContainEqual({ event: "grant_succeeded", payment_id: PAY_B });
    expect(sentryErrors()).toEqual([]);
    expect(dup.json.duplicate).toBe(true);
    expect(after2.subs).toEqual(after.subs);
    expect(after2.user).toEqual(after.user);
  });

  it("(b1) refund of the NEW payment (mem_B) [synthesized from refund + (a)]: the stacked row is removed, access back to T, mem_A intact", async () => {
    flagOn();
    const { T, u, before } = await earlyRenewalScenario("b1_refund_new");
    const got = await deliver("refund.created", refundOf(PAY_B, MEM_B, u, "plan_redacted145e2752", "first_3mo_27", "rf_RPrenewEarlyB1"));
    const after = state(u);
    const A = subOf(after, MEM_A())!, B = subOf(after, MEM_B)!;
    const pass = got.status === 200 && B.status === "refunded" && JSON.stringify(A) === JSON.stringify(subOf(before, MEM_A())) && A.status === "active"
      && after.user.tier === "pro" && ms(after.user.tier_expires_at) === T && sentryErrors().length === 0;
    record("(b1) refund of the new payment", "refund + (a)", "mem_B row refunded; mem_A row byte-identical to before; users.tier_expires_at = T", trim(after), pass);
    expect(got.status).toBe(200);
    expect(B.status).toBe("refunded");
    expect(A).toEqual(subOf(before, MEM_A()));
    expect(after.user.tier).toBe("pro");
    expect(ms(after.user.tier_expires_at)).toBe(T);
    expect(sentryErrors()).toEqual([]);
  });

  it("(b2) refund of the OLDER payment (mem_A) [real refund body + (a)]: mem_A refunded, the mem_B row pulled forward to run from its own grant", async () => {
    flagOn();
    const { u, now } = await earlyRenewalScenario("b2_refund_old");
    const grantedAt = ms(subOf(state(u), MEM_B)!.granted_payment_ids[0].granted_at as string);
    const got = await deliver("refund.created", real("refund"));
    const after = state(u);
    const A = subOf(after, MEM_A())!, B = subOf(after, MEM_B)!;
    const pulledEnd = addMonths(grantedAt, 3);
    // addMonths differs from SQL month arithmetic only on days 29 to 31: exact otherwise.
    const tol = new Date(grantedAt).getUTCDate() > 28 ? 3 * DAY : 0;
    const near = (x: number, y: number) => Math.abs(x - y) <= tol;
    const pass = got.status === 200 && A.status === "refunded" && B.status === "active" && near(ms(B.expires_at), pulledEnd)
      && after.user.tier === "pro" && ms(after.user.tier_expires_at) === ms(B.expires_at) && sentryErrors().length === 0;
    record("(b2) refund of the older payment", "refund (real, mem_A) + (a)", "mem_A refunded; mem_B active, end about grant time + 3 months (pulled forward); tier_expires_at = mem_B end", trim(after), pass, { grant_time: iso(grantedAt), test_start: iso(now) });
    expect(got.status).toBe(200);
    expect(A.status).toBe("refunded");
    expect(B.status).toBe("active");
    expect(Math.abs(ms(B.expires_at) - pulledEnd)).toBeLessThanOrEqual(tol);
    expect(after.user.tier).toBe("pro");
    expect(ms(after.user.tier_expires_at)).toBe(ms(B.expires_at));
    expect(sentryErrors()).toEqual([]);
  });

  // (c) learner on a renewing plan mem_C that Whop cancelled at period end (row active to T) buys mem_D before T.
  const MEM_C = () => idOf(monthlyPay().membership);
  const PAY_C = () => idOf(monthlyPay());
  const MEM_D = "mem_RPrenewEarlyD1";
  const PAY_D = "pay_RPrenewEarlyD1";
  async function cancelledRenewalScenario(label: string) {
    freshDb(label);
    const T = next15th(12);
    const now = Date.now();
    const u = RENEW_USER();
    // Whop's membership as it reads after the learner cancelled: renewing plan, cancel_at_period_end true.
    const cancelled = { ...clone(monthlyMem()), cancel_at_period_end: true, canceled_at: iso(now - DAY), renewal_period_end: iso(T) };
    whopObjects.set(MEM_C(), cancelled);
    seedUser(u, emailOf(monthlyPay()), "pro", T);
    seedSub({ user: u, tier: "first_month_19", pay: PAY_C(), mem: MEM_C(), cents: 1900, start: now - 25 * DAY, end: T, months: 1 });
    const got = await deliver("payment.succeeded", newPayment(u, PAY_D, MEM_D));
    return { T, u, got, after: state(u) };
  }

  it("(c) cancelled-plan renewal [synthesized from payment-grant-monthly/membership-grant-monthly + payment-grant-3mo]: stacked mem_D from T; mem_C deactivation flips only mem_C; mem_D deactivation while it runs is KEPT", async () => {
    flagOn();
    const { T, u, got, after: s1 } = await cancelledRenewalScenario("c_cancelled_renewal");
    const D = subOf(s1, MEM_D)!;
    const dEnd = addMonths(T, 3);
    const step1 = got.status === 200 && s1.subs.length === 2 && ms(D.started_at) === T && ms(D.expires_at) === dEnd && D.status === "active" && ms(s1.user.tier_expires_at) === dEnd && subOf(s1, MEM_C())!.status === "active";
    const g2 = await deliver("membership.deactivated", deactivated(monthlyMem(), MEM_C(), u));
    const s2 = state(u);
    const step2 = g2.status === 200 && subOf(s2, MEM_C())!.status === "cancelled" && JSON.stringify(subOf(s2, MEM_D)) === JSON.stringify(subOf(s1, MEM_D)) && s2.user.tier === "pro" && ms(s2.user.tier_expires_at) === dEnd;
    const g3 = await deliver("membership.deactivated", deactivated(real("membership-grant-3mo"), MEM_D, u));
    const s3 = state(u);
    const D3 = subOf(s3, MEM_D)!;
    const step3 = g3.status === 200 && D3.status === "active" && ms(D3.expires_at) === dEnd && s3.user.tier === "pro" && ms(s3.user.tier_expires_at) === dEnd && sentryErrors().length === 0;
    record("(c) cancelled-plan renewal, then both deactivations", "payment-grant-monthly + membership-grant-monthly (cancel_at_period_end true) + payment-grant-3mo", "pay D: row pinned mem_D from T to T+3m, mem_C untouched; deactivated mem_C: only mem_C cancelled, mem_D and Pro stay; deactivated mem_D while stacked: row kept active to its expires_at, Pro to that end", { after_pay: trim(s1), after_C_deactivated: trim(s2), after_D_deactivated: trim(s3) }, step1 && step2 && step3);
    expect(step1).toBe(true);
    expect(step2).toBe(true);
    expect(step3).toBe(true);
    expect(sentryErrors()).toEqual([]);
  });

  it("(d1) refund of (c)'s new payment while mem_C still runs [synthesized from refund + (c)]: stacked row removed, access back to what mem_C gives", async () => {
    flagOn();
    const { T, u } = await cancelledRenewalScenario("d1_refund_cancelled_new");
    const before = state(u);
    const got = await deliver("refund.created", refundOf(PAY_D, MEM_D, u, "plan_redacted145e2752", "first_3mo_27", "rf_RPrenewEarlyD1"));
    const after = state(u);
    const pass = got.status === 200 && subOf(after, MEM_D)!.status === "refunded" && JSON.stringify(subOf(after, MEM_C())) === JSON.stringify(subOf(before, MEM_C())) && after.user.tier === "pro" && ms(after.user.tier_expires_at) === T && sentryErrors().length === 0;
    record("(d1) refund of (c)'s new payment, mem_C still running", "refund + (c)", "mem_D refunded; mem_C row unchanged; tier_expires_at = T", trim(after), pass);
    expect(got.status).toBe(200);
    expect(subOf(after, MEM_D)!.status).toBe("refunded");
    expect(subOf(after, MEM_C())).toEqual(subOf(before, MEM_C()));
    expect(after.user.tier).toBe("pro");
    expect(ms(after.user.tier_expires_at)).toBe(T);
  });

  it("(d2) refund of (c)'s new payment after mem_C already ended [synthesized from refund + (c)]: free", async () => {
    flagOn();
    const { u } = await cancelledRenewalScenario("d2_refund_after_c_ended");
    await deliver("membership.deactivated", deactivated(monthlyMem(), MEM_C(), u));
    const mid = state(u);
    const got = await deliver("refund.created", refundOf(PAY_D, MEM_D, u, "plan_redacted145e2752", "first_3mo_27", "rf_RPrenewEarlyD2"));
    const after = state(u);
    const pass = got.status === 200 && subOf(mid, MEM_C())!.status === "cancelled" && subOf(after, MEM_D)!.status === "refunded" && subOf(after, MEM_C())!.status === "cancelled" && after.user.tier === "free";
    record("(d2) refund of the new payment after mem_C ended", "refund + (c)", "mem_C cancelled, mem_D refunded; learner free", trim(after), pass);
    expect(got.status).toBe(200);
    expect(subOf(after, MEM_D)!.status).toBe("refunded");
    expect(after.user.tier).toBe("free");
  });

  // (e) comp/manual access and legacy shapes: a new membership's payment at the webhook.
  for (const flag of ["on", "off"] as const) {
    it(`(e) legacy guard, flag ${flag} [synthesized from payment-grant-3mo]: manual-only access is not stacked on; the payment starts now (today's rule)`, async () => {
      (flag === "on" ? flagOn : flagOff)();
      freshDb(`e_manual_${flag}`);
      const T = next15th(12);
      const now = Date.now();
      const u = ONE_USER();
      seedUser(u, emailOf(oneTimePay()), "pro", T);
      seedSub({ user: u, tier: "first_month_19", pay: "manual:comp-1", mem: null, provider: "manual", method: "manual", cents: 0, start: now - 5 * DAY, end: T, months: 1 });
      const got = await deliver("payment.succeeded", newPayment(u, PAY_B, MEM_B));
      const after = state(u);
      const manual = after.subs.find((x) => x.payment_provider === "manual")!;
      const B = subOf(after, MEM_B)!;
      const nowEnd = addMonths(now, 3);
      const pass = got.status === 200 && after.subs.length === 2 && manual.status === "active" && ms(manual.expires_at) === T
        && Math.abs(ms(B.started_at) - now) < HOUR && Math.abs(ms(B.expires_at) - nowEnd) < 2 * DAY && Math.abs(ms(after.user.tier_expires_at) - ms(B.expires_at)) < 1 && sentryErrors().length === 0;
      record(`(e) legacy guard, flag ${flag}`, "payment-grant-3mo", "manual row untouched; new mem_B row starts now (not at T), ends now+3 months; tier_expires_at = mem_B end; same with the flag off", trim(after), pass);
      expect(got.status).toBe(200);
      expect(manual.status).toBe("active");
      expect(ms(manual.expires_at)).toBe(T);
      expect(Math.abs(ms(B.started_at) - now)).toBeLessThan(HOUR);
      expect(Math.abs(ms(B.expires_at) - nowEnd)).toBeLessThan(2 * DAY);
      expect(ms(after.user.tier_expires_at)).toBe(ms(B.expires_at));
      expect(sentryErrors()).toEqual([]);
    });
  }

  it("(e2) legacy guard [synthesized from payment-grant-3mo]: an unpinned Whop row (no mem_ id) is extended in place, never stacked, flag on", async () => {
    flagOn();
    freshDb("e2_unpinned");
    const T = next15th(12);
    const now = Date.now();
    const u = ONE_USER();
    seedUser(u, emailOf(oneTimePay()), "pro", T);
    seedSub({ user: u, tier: "first_month_19", pay: PAY_A(), mem: null, cents: 1900, start: now - 20 * DAY, end: T, months: 1 });
    const got = await deliver("payment.succeeded", newPayment(u, PAY_B, MEM_B));
    const after = state(u);
    const row = after.subs[0];
    const pass = got.status === 200 && after.subs.length === 1 && row.provider_payment_id === PAY_B && row.whop_membership_id === MEM_B && ms(row.expires_at) === addMonths(T, 3) && ms(after.user.tier_expires_at) === ms(row.expires_at) && after.receipts[0]?.grant_mode === "extended";
    record("(e2) unpinned Whop row", "payment-grant-3mo", "one row extended by 3 months from T, takes the pin (today's rule)", trim(after), pass);
    expect(got.status).toBe(200);
    expect(after.subs).toHaveLength(1);
    expect(row.whop_membership_id).toBe(MEM_B);
    expect(ms(row.expires_at)).toBe(addMonths(T, 3));
    expect(after.receipts[0].grant_mode).toBe("extended");
  });

  it("(f) flag-off control [synthesized from (a)]: the same rows with WHOP_EXTENSIONS_ENABLED absent (the pinned function runs either way)", async () => {
    flagOn();
    const on = await earlyRenewalScenario("f_on");
    flagOff();
    const off = await earlyRenewalScenario("f_off");
    const shape = (s: S) => s.subs.map((x) => ({ tier: x.tier, status: x.status, pin: x.whop_membership_id, pay: x.provider_payment_id, payments: x.granted_payment_ids.map((g) => `${g.payment_id}:${g.added_months}`), started: x.whop_membership_id === MEM_B ? x.started_at : "seeded", expires: x.expires_at }));
    // T is the same 15th in both runs; the instants inside a run differ by milliseconds only.
    const same = JSON.stringify(shape(on.after)) === JSON.stringify(shape(off.after)) && JSON.stringify(on.after.user) === JSON.stringify(off.after.user)
      && JSON.stringify(on.after.receipts) === JSON.stringify(off.after.receipts);
    record("(f) flag-off control", "(a)", "identical rows, receipts and tier_expires_at with the flag on and off", { flag_on: trim(on.after), flag_off: trim(off.after) }, same);
    expect(off.got.status).toBe(200);
    expect(shape(off.after)).toEqual(shape(on.after));
    expect(off.after.user).toEqual(on.after.user);
    flagOn();
  });
  // ── Task 3 (N3): WHOP_SWITCH_CANCEL_ENABLED too. A switch from a renewing plan (mem_E) to a longer one (mem_F). ──
  const MEM_E = () => idOf(monthlyPay().membership);
  const PAY_F = "pay_RPswitchF1";
  const MEM_F = "mem_RPswitchF1";
  const cancelCalls = () => outbound.filter((o) => o.method === "POST" && /\/cancel$/.test(o.url));
  async function switchScenario(label: string) {
    freshDb(label);
    switchOn();
    const T = next15th(12);
    const now = Date.now();
    const u = RENEW_USER();
    // mem_E as Whop reads it: monthly plan, still renewing, next period end T.
    whopObjects.set(MEM_E(), { ...clone(monthlyMem()), cancel_at_period_end: false, renewal_period_start: iso(T - 30 * DAY), renewal_period_end: iso(T) });
    seedUser(u, emailOf(monthlyPay()), "pro", T);
    seedSub({ user: u, tier: "first_month_19", pay: PAY_C(), mem: MEM_E(), cents: 1900, start: now - 25 * DAY, end: T, months: 1 });
    const pay = { ...newPayment(u, PAY_F, MEM_F), metadata: { ...meta(newPayment(u, PAY_F, MEM_F)), switch_from_membership: MEM_E() } };
    const got = await deliver("payment.succeeded", pay);
    return { T, u, got, after: state(u) };
  }
  const switchClaim = () => pg.rows<{ event_id: string; payload: Json }>(`SELECT event_id, payload FROM public.processed_webhook_events WHERE provider = 'billing_action' AND event_id LIKE 'switch_cancel:%'`);

  it("(g) SWITCH [synthesized from payment-grant-3mo + membership-grant-monthly; Whop cancel stubbed]: grant, claim phase stopped, event row, exactly one cancel request, a redelivery sends no second", async () => {
    const { T, u, got, after } = await switchScenario("g_switch");
    const F = subOf(after, MEM_F)!, E = subOf(after, MEM_E())!;
    const claim = switchClaim();
    const calls = cancelCalls();
    const dup = await got.again();
    const after2 = state(u);
    const claim2 = switchClaim();
    const fEnd = addMonths(T, 3);
    const pass = got.status === 200 && after.subs.length === 2 && E.status === "active" && ms(E.expires_at) === T && F.status === "active" && ms(F.started_at) === T && ms(F.expires_at) === fEnd && ms(after.user.tier_expires_at) === fEnd
      && claim.length === 1 && claim[0].event_id === `switch_cancel:${MEM_E()}:${PAY_F}` && claim[0].payload.phase === "stopped"
      && after.uevents.includes("whop_switch_renewal_stopped") && calls.length === 1 && dup.status === 200 && dup.json.duplicate === true && cancelCalls().length === 1
      && claim2[0].payload.phase === "stopped" && JSON.stringify(after2.subs) === JSON.stringify(after.subs) && after2.uevents.filter((x) => x === "whop_switch_renewal_stopped").length === 1 && sentryErrors().length === 0;
    record("(g) switch: grant and stop", "payment-grant-3mo + membership-grant-monthly", "200; mem_F row from T to T+3m, mem_E row unchanged; claim switch_cancel:<mem_E>:<pay_F> phase stopped; user_events whop_switch_renewal_stopped; exactly one cancel POST (body cancellation_mode at_period_end, Idempotency-Key renew-switch:...); redelivery duplicate with no second cancel; no Sentry error", { ...trim(after2), claim: claim2[0], cancel_requests: calls.map((c) => ({ url: c.url, status: c.status, request: c.body })), cancel_requests_after_redelivery: cancelCalls().length }, pass);
    expect(got.status).toBe(200);
    expect(after.subs).toHaveLength(2);
    expect(ms(F.started_at)).toBe(T);
    expect(ms(F.expires_at)).toBe(fEnd);
    expect(ms(E.expires_at)).toBe(T);
    expect(ms(after.user.tier_expires_at)).toBe(fEnd);
    expect(claim).toHaveLength(1);
    expect(claim[0].payload.phase).toBe("stopped");
    expect(after.uevents).toContain("whop_switch_renewal_stopped");
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`api.whop.com/api/v1/memberships/${MEM_E()}/cancel`);
    expect(JSON.parse((calls[0].body as { json: string }).json)).toEqual({ cancellation_mode: "at_period_end" });
    expect((calls[0].body as { idempotency_key: string }).idempotency_key).toBe(`renew-switch:${MEM_E()}:${PAY_F}`);
    expect(dup.json.duplicate).toBe(true);
    expect(cancelCalls()).toHaveLength(1);
    expect(after2.subs).toEqual(after.subs);
    expect(sentryErrors()).toEqual([]);
  });

  it("(h) SWITCH then mem_E's membership.deactivated at period end [synthesized from (g)]: only mem_E's row flips, mem_F's row and Pro stay", async () => {
    const { u, after: s1 } = await switchScenario("h_switch_deactivated");
    const g = await deliver("membership.deactivated", deactivated(monthlyMem(), MEM_E(), u));
    const s2 = state(u);
    const F1 = subOf(s1, MEM_F)!;
    const pass = g.status === 200 && subOf(s2, MEM_E())!.status === "cancelled" && JSON.stringify(subOf(s2, MEM_F)) === JSON.stringify(F1) && s2.user.tier === "pro" && s2.user.tier_expires_at === s1.user.tier_expires_at && cancelCalls().length === 1 && sentryErrors().length === 0;
    record("(h) switch, old membership deactivated", "(g) + membership-grant-monthly", "mem_E cancelled; mem_F row unchanged; Pro to the mem_F end; still one cancel request in total", trim(s2), pass);
    expect(g.status).toBe(200);
    expect(subOf(s2, MEM_E())!.status).toBe("cancelled");
    expect(subOf(s2, MEM_F)).toEqual(F1);
    expect(s2.user).toEqual(s1.user);
    expect(cancelCalls()).toHaveLength(1);
  });

  it("(i1) SWITCH then a refund of the switch payment while mem_E still runs [synthesized from refund + (g)]: mem_F removed, Pro to T, the old renewal stays stopped (no cancel undone)", async () => {
    const { T, u, after: s1 } = await switchScenario("i1_switch_refund");
    const got = await deliver("refund.created", refundOf(PAY_F, MEM_F, u, "plan_redacted145e2752", "first_3mo_27", "rf_RPswitchF1"));
    const s2 = state(u);
    const pass = got.status === 200 && subOf(s2, MEM_F)!.status === "refunded" && JSON.stringify(subOf(s2, MEM_E())) === JSON.stringify(subOf(s1, MEM_E())) && s2.user.tier === "pro" && ms(s2.user.tier_expires_at) === T && cancelCalls().length === 1 && sentryErrors().length === 0;
    record("(i1) switch payment refunded, old plan still running", "refund + (g)", "mem_F refunded; mem_E row unchanged; tier_expires_at = T; no further Whop call (the stopped renewal is not restored; learner re-buys by hand)", trim(s2), pass);
    expect(got.status).toBe(200);
    expect(subOf(s2, MEM_F)!.status).toBe("refunded");
    expect(subOf(s2, MEM_E())).toEqual(subOf(s1, MEM_E()));
    expect(ms(s2.user.tier_expires_at)).toBe(T);
    expect(cancelCalls()).toHaveLength(1);
  });

  it("(i2) SWITCH, mem_E deactivated, then a refund of the switch payment [synthesized from refund + (h)]: learner is free", async () => {
    const { u } = await switchScenario("i2_switch_deact_refund");
    await deliver("membership.deactivated", deactivated(monthlyMem(), MEM_E(), u));
    const got = await deliver("refund.created", refundOf(PAY_F, MEM_F, u, "plan_redacted145e2752", "first_3mo_27", "rf_RPswitchF2"));
    const s = state(u);
    const pass = got.status === 200 && subOf(s, MEM_E())!.status === "cancelled" && subOf(s, MEM_F)!.status === "refunded" && s.user.tier === "free";
    record("(i2) switch payment refunded after the old plan ended", "refund + (h)", "mem_E cancelled, mem_F refunded; free", trim(s), pass);
    expect(subOf(s, MEM_F)!.status).toBe("refunded");
    expect(s.user.tier).toBe("free");
  });
});
