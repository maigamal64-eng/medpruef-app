/** a-lock-dedupe-1119 rule 5: one held first-purchase mail per learner per Vienna day (dry run: send is a mock). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, eqVal, type FakeCall, type FakeResult } from "../helpers/fake-supabase";
import { dunningFirstKey } from "@/lib/decline-help-mail";

const h = vi.hoisted(() => ({ handler: (() => ({})) as (c: unknown) => unknown, send: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
vi.mock("@/lib/email/zoho", () => ({ sendZohoEmail: h.send }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => createFakeSupabase((c) => h.handler(c) as FakeResult | undefined).sb }));

import { GET } from "@/app/api/cron/dunning-held/route";

const USER = "5ff431be-2e41-4589-81ce-6da35e69ab94";
let claims: Map<string, Record<string, unknown>>;
let events: Array<{ event_type: string; event_data?: Record<string, unknown> }>;
let dayClaimWriteFails: boolean;

function held(id: string, extra: Record<string, unknown> = {}) {
  const now = Date.now();
  claims.set(`recover:${id}`, { claimed_at: new Date(now - 31 * 60_000).toISOString(), hold_until: new Date(now - 60_000).toISOString(), mail: "held", mail_attempts: 1, user_id: USER, held_kind: "dunning", user_tier: "free", first_purchase: true, recovery_url: null, decline_code: "insufficient_funds", ...extra });
}

function handler(c: FakeCall): FakeResult | undefined {
  if (c.table === "processed_webhook_events") {
    const id = eqVal(c, "event_id") as string | undefined;
    if (c.op === "select" && c.filters.some((f) => f.kind === "like")) {
      const now = Date.now();
      return { data: [...claims].filter(([k, v]) => k.startsWith("recover:") && v.mail === "held" && Date.parse(v.hold_until as string) <= now).map(([event_id, payload]) => ({ event_id, payload })) };
    }
    if (c.op === "select") return { data: id && claims.has(id) ? { payload: claims.get(id) } : null };
    if (c.op === "insert") {
      const row = c.payload as { event_id: string; payload: Record<string, unknown> };
      if (row.event_id.startsWith("dunning-first:") && dayClaimWriteFails) return { error: { code: "57014", message: "timeout" } };
      if (claims.has(row.event_id)) return { error: { code: "23505", message: "dup" } };
      claims.set(row.event_id, row.payload); return { data: null };
    }
    if (c.op === "delete") { if (id) claims.delete(id); return { data: null }; }
    if (c.op === "update") {
      const want = c.filters.find((f) => f.kind === "eq" && f.column === "payload->>mail")?.value;
      const cur = id ? claims.get(id) : undefined;
      if (!cur || (want !== undefined && cur.mail !== want)) return { data: [] };
      claims.set(id!, { ...(c.payload as { payload: Record<string, unknown> }).payload }); return { data: [{ event_id: id }] };
    }
  }
  if (c.table === "payment_events" && c.op === "select") return { data: [] };
  if (c.table === "users" && c.op === "select") return { data: { email: "learner@example.com", first_name: "Anna", language_code: "de", tier: "free" } };
  if (c.table === "mail_suppression" && c.op === "select") return { data: [] };
  if (c.table === "user_events" && c.op === "insert") { events.push(c.payload as { event_type: string }); return { data: null }; }
  return {};
}
const call = async () => (await GET(new NextRequest("https://medpruf.com/api/cron/dunning-held", { headers: { authorization: "Bearer s3cret" } }))).json();

beforeEach(() => {
  process.env.CRON_SECRET = "s3cret";
  claims = new Map(); events = []; dayClaimWriteFails = false;
  h.send.mockReset(); h.send.mockResolvedValue({ ok: true, messageId: "m" });
  h.handler = handler as (c: unknown) => unknown;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-19T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("dunningFirstKey", () => {
  it("is per learner and per Vienna calendar day (23:30 UTC is already the next day in Vienna in winter)", () => {
    expect(dunningFirstKey(USER, new Date("2026-11-19T12:00:00Z"))).toBe(`dunning-first:${USER}:2026-11-19`);
    expect(dunningFirstKey(USER, new Date("2026-11-19T22:59:00Z"))).toBe(`dunning-first:${USER}:2026-11-19`);
    expect(dunningFirstKey(USER, new Date("2026-11-19T23:00:00Z"))).toBe(`dunning-first:${USER}:2026-11-20`);
    expect(dunningFirstKey(USER, new Date("2026-07-19T22:00:00Z"))).toBe(`dunning-first:${USER}:2026-07-20`);
  });
});

describe("dunning-held: one first-purchase mail per learner per Vienna day", () => {
  it("three declines in one day send one mail; the others are recorded, not mailed", async () => {
    held("pay_1"); held("pay_2"); held("pay_3");
    const res = await call();
    expect(res).toMatchObject({ sent: 1, deduped: 2 });
    expect(h.send).toHaveBeenCalledTimes(1);
    const mailed = [...claims].filter(([k, v]) => k.startsWith("recover:") && v.mail === "sent");
    expect(mailed).toHaveLength(1);
    const deduped = [...claims].filter(([k, v]) => k.startsWith("recover:") && v.mail === "no_recipient");
    expect(deduped).toHaveLength(2);
    expect(deduped.every(([, v]) => v.mail_reason === "dunning_first_dedupe")).toBe(true);
    expect(events.filter((e) => e.event_type === "whop_dunning_email_skipped")).toHaveLength(2);
    expect(events.filter((e) => e.event_type === "whop_dunning_email")).toHaveLength(1);
  });
  it("a later decline in the same day, on a later cron run, is not mailed either", async () => {
    held("pay_1"); await call();
    held("pay_2"); const res = await call();
    expect(res).toMatchObject({ sent: 0, deduped: 1 });
    expect(h.send).toHaveBeenCalledTimes(1);
  });
  it("the next Vienna day sends one more (across a UTC day that has not turned yet)", async () => {
    held("pay_1"); await call();
    vi.setSystemTime(new Date("2026-11-19T23:30:00Z")); // 00:30 on 20 Nov in Vienna
    held("pay_2"); const res = await call();
    expect(res).toMatchObject({ sent: 1 });
    expect(h.send).toHaveBeenCalledTimes(2);
  });
  it("another learner the same day is not deduped", async () => {
    held("pay_1"); held("pay_2", { user_id: "48e1837d-0000-4000-8000-000000000002" });
    await call();
    expect(h.send).toHaveBeenCalledTimes(2);
  });
  it("a mail that certainly did not go out frees the day, so the next run can mail it", async () => {
    h.send.mockResolvedValueOnce({ ok: false, reason: "send_failed", status: 400 });
    held("pay_1");
    await call();
    expect([...claims.keys()].some((k) => k.startsWith("dunning-first:"))).toBe(false);
    held("pay_2"); claims.get("recover:pay_1")!.mail = "no_recipient";
    await call();
    expect(h.send).toHaveBeenCalledTimes(2);
  });
  it("an unreadable day claim puts the mail back as held (never lost, never doubled)", async () => {
    dayClaimWriteFails = true;
    held("pay_1");
    const res = await call();
    expect(res.failed).toBe(1);
    expect(h.send).not.toHaveBeenCalled();
    expect(claims.get("recover:pay_1")!.mail).toBe("held");
  });
  it("sends the first-purchase copy for a first_purchase hold and the renewal copy for an old hold without the flag", async () => {
    held("pay_1"); await call();
    expect((h.send.mock.calls[0][0] as { htmlBody: string }).htmlBody).toContain("utm_campaign=dunning_first");
    expect((h.send.mock.calls[0][0] as { htmlBody: string }).htmlBody).not.toMatch(/whop/i);
    h.send.mockClear(); claims.clear();
    vi.setSystemTime(new Date("2026-11-21T12:00:00Z"));
    held("pay_9", { first_purchase: undefined }); await call();
    expect((h.send.mock.calls[0][0] as { subject: string }).subject).toBe("Aktion erforderlich: Ihre MedPrüf-Zahlung");
  });
  it("a decline-help hold keeps its own rule and is not touched by the dunning key", async () => {
    held("pay_1", { held_kind: "decline_help", first_purchase: undefined });
    await call();
    expect([...claims.keys()].some((k) => k.startsWith("dunning-first:"))).toBe(false);
    expect([...claims.keys()].some((k) => k.startsWith("decline-help:"))).toBe(true);
  });
});
