/** GET /api/near-exam/line: switch off reads nothing; only the caller's own row; paid, failed and unknown give none; answers are no-store. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, eqVal, type FakeCall } from "../helpers/fake-supabase";

process.env.SESSION_SIGNING_SECRET ||= "near-exam-route-secret-0123456789abcdef0123456";
const A = "55555555-5555-4555-8555-555555555555";
const B = "66666666-6666-4666-8666-666666666666";
const h = vi.hoisted(() => ({ calls: [] as FakeCall[], rows: {} as Record<string, Record<string, unknown>>, failLine: false, subs: [] as unknown[], failSubs: false }));
vi.mock("@/lib/sentry-capture", () => ({ captureServerError: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  getServiceClient: () => createFakeSupabase((c) => {
    h.calls.push(c);
    if (c.table === "subscriptions") return h.failSubs ? { error: { message: "boom" } } : { data: h.subs };
    if (c.table !== "users") return { data: c.single ? null : [] };
    if (h.failLine && c.columns === "exam_date") return { error: { message: "boom" } };
    return { data: h.rows[String(eqVal(c, "id"))] ?? null };
  }).sb,
}));
const { signSession } = await import("@/lib/session");
const { GET } = await import("@/app/api/near-exam/line/route");

const user = (id: string, over: Record<string, unknown> = {}) => ({ id, role: "user", tier: "free", tier_expires_at: null, is_banned: false, session_invalidated_at: null, exam_date: null, ...over });
const req = (id: string | null, q = "gate=qbank_limit&bank=kmp_innsbruck&lang=de") =>
  new NextRequest(`https://medpruf.test/api/near-exam/line?${q}`, { headers: id ? { "x-session-token": signSession(id) } : {} });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-27T10:00:00Z"));
  vi.stubEnv("NEAR_EXAM_LINE_ENABLED", "true"); vi.stubEnv("NEXT_PUBLIC_PRICING_V2", "true");
  vi.stubEnv("WHOP_PLAN_SITTING_PASS_90D", "plan_test_90d"); vi.stubEnv("SITTING_PASS_SALE_STOPPED", "");
  h.calls = []; h.failLine = false; h.subs = []; h.failSubs = false; h.rows = { [A]: user(A, { exam_date: "2027-02-03" }), [B]: user(B) };
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("/api/near-exam/line", () => {
  it("switch off: none without a session check or a read", async () => {
    vi.stubEnv("NEAR_EXAM_LINE_ENABLED", "1");
    const res = await GET(req(A));
    expect(await res.json()).toEqual({ state: "none" });
    expect(h.calls).toHaveLength(0);
  });
  it("no session: 401", async () => { expect((await GET(req(null))).status).toBe(401); });
  it("free learner, 38 days: the pass line, no-store", async () => {
    const res = await GET(req(A));
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const body = await res.json();
    expect(body).toMatchObject({ state: "sitting", kind: "near_pass", days: "31-60" });
    expect(body.lines[1]).toContain("59 €");
  });
  it("each account sees only its own date, whatever the query says", async () => {
    expect((await (await GET(req(B, `gate=qbank_limit&bank=kmp_innsbruck&lang=de&user=${A}&userId=${A}`))).json()).state).toBe("ask");
    for (const c of h.calls.filter((x) => x.table === "users")) expect(eqVal(c, "id")).toBe(B);
  });
  it("a paid learner and an admin get none", async () => {
    h.rows[A] = user(A, { tier: "pro", tier_expires_at: "2027-12-31T00:00:00Z", exam_date: "2027-02-03" });
    expect(await (await GET(req(A))).json()).toEqual({ state: "none" });
    h.rows[A] = user(A, { role: "admin", exam_date: "2027-02-03" });
    expect(await (await GET(req(A))).json()).toEqual({ state: "none" });
  });
  it("a learner whose Pro has ended is free again", async () => {
    h.rows[A] = user(A, { tier: "pro", tier_expires_at: "2026-12-01T00:00:00Z", exam_date: "2027-02-03" });
    expect((await (await GET(req(A))).json()).state).toBe("sitting");
  });
  it("a failed read, an unknown gate: none", async () => {
    h.failLine = true;
    const res = await GET(req(A));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ state: "none" });
    h.failLine = false;
    expect(await (await GET(req(A, "gate=bookmarks&bank=kmp_innsbruck&lang=de"))).json()).toEqual({ state: "none" });
  });
  it("a far sitting: the lowest cost is claimed only for an account proven to have no old plans to book", async () => {
    const far = "gate=qbank_limit&bank=kmp_innsbruck&lang=de";
    h.rows[A] = user(A, { exam_date: "2027-05-04" });
    const text = async () => (await (await GET(req(A, far))).json()).lines.join(" ") as string;
    expect(await text()).toContain("Am günstigsten");
    expect(h.calls.some((c) => c.table === "subscriptions")).toBe(false);
    vi.stubEnv("RETURNING_PAYER_PRICES_ENABLED", "true");
    expect(await text()).toContain("Am günstigsten");
    h.subs = [{ status: "expired", amount_cents: 1900, granted_payment_ids: [] }];
    expect(await text()).not.toContain("günstigsten");
    h.subs = []; h.failSubs = true;
    expect(await text()).not.toContain("günstigsten");
    expect(await text()).toContain("Bis zu Ihrem Termin insgesamt");
    for (const c of h.calls.filter((x) => x.table === "subscriptions")) expect(eqVal(c, "user_id")).toBe(A);
  });
  it("the pass off sale: no pass line", async () => {
    vi.stubEnv("SITTING_PASS_SALE_STOPPED", "true");
    const body = await (await GET(req(A))).json();
    expect(body.kind).toBe("fit");
    expect(JSON.stringify(body)).not.toContain("Prüfungspass");
  });
});
