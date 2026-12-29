import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TIERS } from "@/lib/content-truth";
import { expectFor, idempotencyKey, planSpecs, planValueProblems, sittingPass90dPlanSpec } from "../../../scripts/whop/create-v2-plans";

// a-pp-renew-build-1222, SPEC test 4 and main's cancellation ask. Whop is a
// stubbed fetch; no plan is created or read anywhere in this file.
const NEW = "plan_TESTpass90";
const OLD = "plan_TESTpassOnce";
const DAY = 86_400_000;
const NOW = Date.parse("2027-03-25T09:00:00Z");
const membership = (plan: string, extra: Record<string, unknown> = {}) => ({ id: "mem_TESTpass", plan: { id: plan }, status: "active", currency: "eur", formatted_renewal_price: "€59 / 90 days", renewal_period_end: "2027-03-28T10:00:00Z", ...extra });
const args = { membershipId: "mem_TESTpass", tier: "sitting_pass" };

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("WHOP_PLAN_SITTING_PASS", OLD);
  vi.stubEnv("WHOP_PLAN_SITTING_PASS_90D", NEW);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("renewal notice", () => {
  it("a pass on the new plan is due three days before the charge; the old one never", async () => {
    const { parseWhopBillingSnapshot } = await import("@/lib/whop-subscription-snapshot");
    const { renewalNoticeDue } = await import("@/lib/renewal-notice/rules");
    const snap = parseWhopBillingSnapshot(membership(NEW), args)!;
    expect(snap).toMatchObject({ billing_interval_days: 90, next_charge_amount_cents: 5900, billing_cadence: "auto_renews" });
    expect(renewalNoticeDue(snap, NOW)).toMatchObject({ due: true, chargeDay: "2027-03-28", daysAhead: 3 });
    expect(renewalNoticeDue(snap, NOW - 5 * DAY)).toEqual({ due: false, reason: "out_of_window" });
    expect(renewalNoticeDue(parseWhopBillingSnapshot(membership(OLD), args), NOW)).toEqual({ due: false, reason: "not_renewing" });
  });
  it("the sweep reads pass rows now", async () => {
    const { ONE_TIME_TIERS } = await import("@/lib/billing-cadence");
    expect([...ONE_TIME_TIERS]).toEqual(["guarantee_ticket"]);
  });
});

describe("what Settings says", () => {
  // Our row runs a day longer per payment than Whop's period: after the second payment it ends two days later.
  const card = (snapshot: unknown, over: Record<string, unknown> = {}) => ({
    ...(snapshot as object), tier: "sitting_pass", tier_human_name: "", tier_human_name_de: "", status: "active", access_active: true,
    expires_at: "2027-03-30T10:00:00Z", days_remaining: 5, payment_provider: "whop", ...over,
  }) as never;
  const say = async (raw: unknown, over: Record<string, unknown> = {}) => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(NOW);
    const { parseWhopBillingSnapshot } = await import("@/lib/whop-subscription-snapshot");
    const { billingAccountSentence } = await import("@/lib/billing-copy");
    const s = card(parseWhopBillingSnapshot(raw, { ...args, tier: String(over.tier ?? "sitting_pass") }), over);
    return [billingAccountSentence(s, "de"), billingAccountSentence(s, "en")];
  };
  it("renewing: Whop's charge day, amount and the 90 days", async () => {
    expect(await say(membership(NEW))).toEqual([
      "Verlängert sich am 28. März 2027 mit 59 €, danach alle 90 Tage.",
      "Renews on March 28, 2027 at 59 €, then every 90 days.",
    ]);
  });
  it("cancelled: the end of the paid period at Whop, the day access really ends", async () => {
    const cancelled = membership(NEW, { cancel_at_period_end: true });
    expect(await say(cancelled)).toEqual(["Gekündigt. Pro bleibt bis 28. März 2027 aktiv.", "Canceled. Pro remains active through March 28, 2027."]);
    // Never later than our own access end, and our date when Whop names none.
    expect((await say(cancelled, { expires_at: "2027-03-27T10:00:00Z" }))[0]).toContain("27. März 2027");
    expect((await say(membership(NEW, { cancel_at_period_end: true, renewal_period_end: null })))[0]).toContain("30. März 2027");
  });
  it("cancelled, but other access outlasts the pass: the account's own end", async () => {
    const cancelled = membership(NEW, { cancel_at_period_end: true });
    expect((await say(cancelled, { subscription_expires_at: "2027-03-30T10:00:00Z" }))[0]).toContain("28. März 2027");
    expect((await say(cancelled, { expires_at: "2027-08-01T10:00:00Z", subscription_expires_at: "2027-03-30T10:00:00Z" }))[0]).toContain("1. August 2027");
  });
  it("the receipt names the next charge only, never the spare day", () => {
    expect(readFileSync("src/app/checkout/success/page.tsx", "utf8")).toContain('!(snapshot.tier === "sitting_pass" && snapshot.billing_cadence === "auto_renews") && <p className="m-0">{t("checkout_access_until"');
  });
  it("every other cancelled plan keeps its sentence", async () => {
    vi.stubEnv("WHOP_PLAN_FLEX_MONTH", "plan_TESTflex");
    expect((await say(membership("plan_TESTflex", { cancel_at_period_end: true }), { tier: "flex_month" }))[0]).toContain("30. März 2027");
  });
  it("the old one-time buyer reads what they read before", async () => {
    expect((await say(membership(OLD, { status: "completed", formatted_renewal_price: null })))[0]).toBe("Einmalzahlung. Ihr Zugang endet am 30. März 2027 und verlängert sich nicht.");
  });
});

describe("Whop plan script, mode --sitting-pass-90d", () => {
  const spec = sittingPass90dPlanSpec("biz_x", "prod_redacted1b973073");
  it("the body is exactly the approved plan", () => {
    expect(spec).toMatchObject({ tier: "sitting_pass", env: "WHOP_PLAN_SITTING_PASS_90D", priceCents: 5900 });
    expect(spec.body).toEqual({
      account_id: "biz_x", product_id: "prod_redacted1b973073", currency: "eur", unlimited_stock: true, visibility: "hidden", adaptive_pricing_enabled: false,
      title: "MedPrüf Prüfungspass", plan_type: "renewal", initial_price: 0, renewal_price: TIERS.sitting_pass.price_cents / 100, billing_period: 90,
      internal_notes: "a-pruefungspass-renew sitting_pass: 59 EUR every 90 days until cancelled",
    });
    expect(sittingPass90dPlanSpec("biz_x", "prod_redacted1b973073", "plans").body).toMatchObject({ company_id: "biz_x" });
    // Its idempotency key can never replay the old one-time create.
    expect(idempotencyKey("variants", spec)).not.toBe(idempotencyKey("variants", planSpecs("biz_x", "prod_redacted1b973073")[1]));
  });
  const good = { id: "plan_n", ...spec.body, initial_price_due: 59, trial_period_days: null };
  it("the read-back passes by value and fails on any field off", () => {
    const problems = (o: Record<string, unknown>) => planValueProblems({ ...good, ...o }, spec.priceCents, expectFor(spec));
    expect(problems({})).toEqual([]);
    for (const off of [{ plan_type: "one_time" }, { initial_price: 59 }, { renewal_price: 49 }, { billing_period: 30 }, { currency: "usd" }, { visibility: "visible" }, { adaptive_pricing_enabled: true }, { trial_period_days: 3 }, { initial_price_due: 118 }]) {
      expect(problems(off), JSON.stringify(off)).not.toEqual([]);
    }
  });

  const run = async (flags: string[], env: Record<string, string>, answer: (method: string) => unknown) => {
    const fetchSpy = vi.fn(async (_url: string, init?: { method?: string; body?: string }) => new Response(JSON.stringify(answer(init?.method ?? "GET")), { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    for (const [k, v] of Object.entries({ WHOP_API_KEY: "", WHOP_APP_API_KEY: "", WHOP_COMPANY_ID: "", WHOP_PRODUCT_ID: "", CREATE_V2_PLANS_ACTIVE: "", ...env })) vi.stubEnv(k, v);
    const out: string[] = [];
    const log = vi.spyOn(console, "log").mockImplementation((s) => { out.push(String(s)); });
    const err = vi.spyOn(console, "error").mockImplementation((s) => { out.push(String(s)); });
    const exit = vi.spyOn(process, "exit").mockImplementation(((c?: number) => { throw new Error(`exit ${c ?? 0}`); }) as never);
    const argv = process.argv;
    process.argv = ["node", "create-v2-plans", ...flags];
    let code = "returned";
    try { await (await import("../../../scripts/whop/create-v2-plans")).main(); } catch (e) { code = (e as Error).message; } finally { process.argv = argv; log.mockRestore(); err.mockRestore(); exit.mockRestore(); }
    return { code, out: out.join("\n"), calls: fetchSpy.mock.calls };
  };
  const live = { WHOP_API_KEY: "k", WHOP_COMPANY_ID: "biz_x", WHOP_PRODUCT_ID: "prod_redacted1b973073" };

  it("dry run is the default: prints the body and the env name, sends nothing", async () => {
    const r = await run(["--sitting-pass-90d"], live, () => ({}));
    expect(r.code).toBe("returned");
    expect(r.calls).toHaveLength(0);
    expect(r.out).toMatch(/DRY RUN/);
    expect(r.out).toContain("WHOP_PLAN_SITTING_PASS_90D");
    expect(r.out).toContain('"billing_period": 90');
    expect(r.out).not.toContain("flex_month");
  });
  it("--apply without its envs refuses, sends nothing", async () => {
    const r = await run(["--sitting-pass-90d", "--apply"], { WHOP_API_KEY: "k" }, () => ({}));
    expect([r.code, r.calls.length]).toEqual(["exit 1", 0]);
  });
  it("--apply creates this one plan and reads it back; a wrong read-back exits 1", async () => {
    const ok = await run(["--sitting-pass-90d", "--apply"], live, () => good);
    expect(ok.code).toBe("exit 0");
    expect(ok.calls.map((c) => c[1]?.method)).toEqual(["POST", "GET"]);
    expect(JSON.parse(ok.calls[0][1]!.body!)).toEqual(spec.body);
    vi.resetModules();
    const bad = await run(["--sitting-pass-90d", "--apply"], live, (m) => (m === "GET" ? { ...good, billing_period: 30 } : good));
    expect(bad.code).toBe("exit 1");
  });
  it("--check only reads, and fails without the env or on a value off", async () => {
    const ok = await run(["--sitting-pass-90d", "--check"], { ...live, WHOP_PLAN_SITTING_PASS_90D: "plan_n" }, () => good);
    expect([ok.code, ok.calls.map((c) => c[1]?.method)]).toEqual(["exit 0", ["GET"]]);
    vi.resetModules();
    expect((await run(["--sitting-pass-90d", "--check"], { ...live, WHOP_PLAN_SITTING_PASS_90D: "plan_n" }, () => ({ ...good, renewal_price: 49 }))).code).toBe("exit 1");
    vi.resetModules();
    const unset = await run(["--sitting-pass-90d", "--check"], { ...live, WHOP_PLAN_SITTING_PASS_90D: "" }, () => good);
    expect([unset.code, unset.calls.length]).toEqual(["exit 1", 0]);
  });
  it("refuses another Whop product", async () => {
    const r = await run(["--sitting-pass-90d", "--apply"], { ...live, WHOP_PRODUCT_ID: "prod_other" }, () => good);
    expect([r.code, r.calls.length]).toEqual(["exit 1", 0]);
  });
  it("never mixes with another mode", async () => {
    for (const other of [["--card-trial"], ["--only", "sitting_pass"], ["--disable-adaptive", "plan_x"]]) {
      vi.resetModules();
      const r = await run(["--sitting-pass-90d", "--apply", ...other], live, () => good);
      expect([r.code, r.calls.length], other.join(" ")).toEqual(["exit 1", 0]);
    }
  });
});
