/** a-lock-dedupe-1119: /api/whop/checkout/status releases an abandoned return on read, never writes. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeCall, type FakeResult } from "../helpers/fake-supabase";

const h = vi.hoisted(() => ({ handler: (() => ({})) as (c: unknown) => unknown, calls: [] as unknown[] }));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
vi.mock("@/lib/auth-guard", () => ({ requireUser: async () => ({ userId: "u1" }) }));
vi.mock("@/lib/supabase", () => ({
  getServiceClient: () => {
    const { sb, calls } = createFakeSupabase((c) => h.handler(c) as FakeResult | undefined);
    h.calls.push(calls);
    return sb;
  },
}));

import { GET } from "@/app/api/whop/checkout/status/route";

const now = Date.now();
const ago = (min: number) => new Date(now - min * 60_000).toISOString();
let ledger: Array<Record<string, unknown>>;
let returned: boolean;
let returnReadFails: boolean;
let scoped: Array<Record<string, unknown>>;
let scopedFails: boolean;

function handler(c: FakeCall): FakeResult | undefined {
  if (c.table === "payment_events" && c.op === "select") {
    if (c.filters.some((f) => f.column === "metadata->>checkout_config_id" || f.column === "checkout_session_id")) {
      if (scopedFails) return { error: { message: "timeout" } };
      return { data: c.filters.some((f) => f.column === "metadata->>checkout_config_id") ? scoped : [] };
    }
    return { data: ledger };
  }
  if (c.table === "user_events" && c.op === "select") return returnReadFails ? { error: { message: "timeout" } } : { data: returned ? [{ id: 1 }] : [] };
  return {};
}
const call = async () => (await GET(new NextRequest("https://medpruf.com/api/whop/checkout/status"))).json();
const redirectRow = (min: number) => ({ event: "checkout_redirected", created_at: ago(min), tier: "flex_month", checkout_session_id: "ch_1", reason: null, metadata: {} });

beforeEach(() => { ledger = []; scoped = []; scopedFails = false; returned = true; returnReadFails = false; h.calls.length = 0; h.handler = handler as (c: unknown) => unknown; });

describe("status route, abandoned return", () => {
  it("under the settle window: pending", async () => {
    ledger = [redirectRow(5)];
    expect((await call()).pending).not.toBeNull();
  });
  it("after the settle window, returned, no payment signal: no pending, so /pricing buttons are free", async () => {
    ledger = [redirectRow(11)];
    const body = await call();
    expect(body.pending).toBeNull();
    expect(h.calls.flat().filter((c) => (c as FakeCall).op !== "select")).toHaveLength(0);
  });
  it("a-lock-rebase-1208: did not come back: released too (no checkout_return needed)", async () => {
    ledger = [redirectRow(60)]; returned = false;
    expect((await call()).pending).toBeNull();
  });
  it("a payment.pending webhook after the redirect: still pending (pending capture)", async () => {
    ledger = [redirectRow(60), { event: "webhook_received", created_at: ago(55), tier: null, reason: null, metadata: { whop_event: "payment.pending" } }];
    expect((await call()).pending).not.toBeNull();
  });
  it("a-lock-rebase-1208: the return is no longer read at all", async () => {
    ledger = [redirectRow(60)]; returnReadFails = true;
    expect((await call()).pending).toBeNull();
    expect(h.calls.flat().filter((c) => (c as FakeCall).table === "user_events")).toHaveLength(0);
  });
  it("a card_declined release row still answers pending null as before", async () => {
    ledger = [redirectRow(60), { event: "checkout_failed", created_at: ago(58), tier: "flex_month", reason: "card_declined", metadata: {} }];
    expect((await call()).pending).toBeNull();
  });
  it("a payment of the checkout seen only by its ch_ id (user null) keeps the lock", async () => {
    ledger = [redirectRow(60)];
    scoped = [{ event: "webhook_received", created_at: ago(55), metadata: { whop_event: "payment.succeeded", checkout_config_id: "ch_1" } }];
    expect((await call()).pending).not.toBeNull();
  });
  it("an unreadable checkout-scoped read keeps the lock", async () => {
    ledger = [redirectRow(60)]; scopedFails = true;
    expect((await call()).pending).not.toBeNull();
  });
});
