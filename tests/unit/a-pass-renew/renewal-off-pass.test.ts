import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeCall, type FakeResult } from "../helpers/fake-supabase";

// a-pp-renew-build-1222, review finding M1: the Home card of a cancelled pass
// names Whop's paid end, like Settings, never our own end a spare day later.
const h = vi.hoisted(() => ({ pin: {} as Record<string, unknown>, data: {} as Record<string, unknown>, end: "" }));
vi.mock("@/lib/sentry-capture", () => ({ captureServerError: vi.fn() }));
vi.mock("@/lib/auth-guard", () => ({ requireUser: vi.fn(async () => ({ userId: "u1", role: "user", tier: "pro" })) }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => createFakeSupabase((c: FakeCall): FakeResult => {
  if (c.table === "subscriptions") return { data: [h.pin] };
  if (c.table === "user_events") return { data: [{ created_at: "2027-03-01T08:00:00Z", event_data: h.data }] };
  return { data: { role: "user", tier: "pro", tier_expires_at: h.end } };
}).sb }));
import { GET } from "@/app/api/renewal-off/route";

const OURS = "2027-03-30T10:00:00.000Z", PAID = "2027-03-28T10:00:00.000Z";
const card = async () => (await GET(new NextRequest("https://medpruf.com/api/renewal-off"))).json();
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2027-03-10T09:00:00Z"));
  vi.stubEnv("RENEWAL_OFF_CARD_ENABLED", "true");
  h.pin = { whop_membership_id: "mem_TESTpass", expires_at: OURS, tier: "sitting_pass" };
  h.data = { membership_id: "mem_TESTpass", cancel_at_period_end: true, period_end: PAID };
  h.end = OURS;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

describe("the renewal-off card of a Sitting Pass", () => {
  it("names the end of the paid period at Whop", async () => {
    expect(await card()).toMatchObject({ eligible: true, accessEnd: PAID });
  });
  it("stays hidden when Whop named no end, or once that end has passed", async () => {
    h.data = { ...h.data, period_end: null };
    expect(await card()).toEqual({ eligible: false });
    h.data = { ...h.data, period_end: PAID };
    vi.setSystemTime(new Date("2027-03-29T09:00:00Z"));
    expect(await card()).toEqual({ eligible: false });
  });
  it("keeps the account's end when other access outlasts the pass, and for every other plan", async () => {
    h.end = "2027-08-01T10:00:00.000Z";
    expect(await card()).toMatchObject({ accessEnd: h.end });
    h.end = OURS; h.pin = { ...h.pin, tier: "flex_month" };
    expect(await card()).toMatchObject({ accessEnd: OURS });
  });
});
