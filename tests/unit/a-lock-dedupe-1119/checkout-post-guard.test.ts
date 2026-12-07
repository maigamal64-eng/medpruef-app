/** a-lock-dedupe-1119: POST /api/whop/checkout applies the same unpaid-redirect rule as the status route. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeCall, type FakeResult } from "../helpers/fake-supabase";

const h = vi.hoisted(() => ({ handler: (() => ({})) as (c: unknown) => unknown, create: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
vi.mock("@/lib/auth-guard", () => ({ requireUser: async () => ({ userId: "user-1" }), isPaidAccess: () => false }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ allowed: true }), rateKey: () => "k", rateLimitHeaders: () => ({}) }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => createFakeSupabase((c) => h.handler(c) as FakeResult).sb }));
vi.mock("@/lib/whop", async (orig) => ({ ...(await orig<typeof import("@/lib/whop")>()), tierToWhopPlan: () => "plan_fixture", createWhopCheckoutSession: h.create }));
vi.mock("@/lib/admin/flags", () => ({ flag: async () => true }));

import { POST } from "@/app/api/whop/checkout/route";

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
let ledger: Array<Record<string, unknown>>;
let returned: boolean;
let scoped: Array<Record<string, unknown>>;

function handler(c: FakeCall): FakeResult {
  if (c.table === "users" && c.columns === "tier,tier_expires_at,role") return { data: { tier: "free", role: "user", tier_expires_at: null } };
  if (c.table === "users") return { data: { email: "x@example.com", email_verified_at: null } };
  if (c.table === "user_events" && c.op === "select") return { data: returned ? [{ id: 1 }] : [] };
  if (c.table === "payment_events" && c.op === "select") {
    if (c.filters.some((f) => f.column === "metadata->>checkout_config_id")) return { data: scoped };
    if (c.filters.some((f) => f.column === "checkout_session_id")) return { data: [] };
    return { data: ledger };
  }
  return { data: [] };
}
const post = () => POST(new NextRequest("https://medpruf.com/api/whop/checkout", { method: "POST", body: JSON.stringify({ tier: "first_month_19" }) }));
const redirect = (min: number) => ({ event: "checkout_redirected", created_at: ago(min), tier: "flex_month", checkout_session_id: "ch_1", reason: null, metadata: {} });

beforeEach(() => {
  ledger = []; scoped = []; returned = true; h.create.mockReset();
  h.create.mockResolvedValue({ id: "ch_2", purchaseUrl: "https://whop.com/checkout/plan_fixture/?session=ch_2", planId: "plan_fixture" });
  h.handler = handler as (c: unknown) => unknown;
});

describe("POST guard", () => {
  it("5 minutes after a redirect: still pending (409)", async () => {
    ledger = [redirect(5)];
    expect((await post()).status).toBe(409);
  });
  it("20 minutes after, returned, no payment signal: the learner can start again, like the page shows", async () => {
    ledger = [redirect(20)];
    expect((await post()).status).toBe(200);
  });
  it("a-lock-rebase-1208: 20 minutes after and never came back: free too (no return needed)", async () => {
    ledger = [redirect(20)]; returned = false;
    expect((await post()).status).toBe(200);
  });
  it("20 minutes after with a payment of that checkout in flight: 409", async () => {
    ledger = [redirect(20)];
    scoped = [{ event: "webhook_received", created_at: ago(15), metadata: { whop_event: "payment.pending", checkout_config_id: "ch_1" } }];
    expect((await post()).status).toBe(409);
  });
});
