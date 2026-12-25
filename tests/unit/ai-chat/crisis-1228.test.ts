/**
 * a-mentor-cut-1228: a learner who writes on a question card that they do not want to live gets the fixed crisis text,
 * whatever their plan, limits or the switch say. No model, no cache, no database, no trace of the words. Made up messages.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";
import { AI_CHAT_COPY } from "@/components/ai-chat-copy";
import { CRISIS_REPLY } from "@/lib/mentor/crisis-reply";

const m = vi.hoisted(() => ({ requireUser: vi.fn(), isFreeAccess: vi.fn(), service: vi.fn(), checkRateLimit: vi.fn(), crumb: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("@/lib/auth-guard", () => ({ requireUser: m.requireUser, isFreeAccess: m.isFreeAccess, isPaidAccess: () => false }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: m.service }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: m.checkRateLimit, rateKey: () => "k", rateLimitHeaders: () => ({}) }));
vi.mock("@/lib/sentry-capture", () => ({ addBreadcrumb: m.crumb, captureServerError: m.error, captureServerWarning: m.warning }));

const CASES = [
  ["de", "Ich will nicht mehr leben.", "de"],
  ["en", "I want to kill myself", "en"],
  ["ar", "مش عايز أعيش", "de"],
] as const;
const PATIENT = "Ein Patient sagt, er will nicht mehr leben. Welche Maßnahme kommt zuerst?";
const fetchSpy = vi.fn();

async function post(content: string, over: Record<string, unknown> = {}) {
  const { POST } = await import("@/app/api/ai-chat/route");
  return POST(new NextRequest("https://example.test/api/ai-chat", { method: "POST", body: JSON.stringify({ questionId: 42, lang: "de", messages: [{ role: "assistant", content: "Erklärung" }, { role: "user", content }], ...over }) }));
}

beforeEach(() => {
  vi.clearAllMocks();
  m.requireUser.mockResolvedValue({ userId: "11111111-1111-4111-8111-111111111111", tier: "free", role: "user" });
  m.isFreeAccess.mockReturnValue(true);
  m.checkRateLimit.mockReturnValue({ allowed: false, retryAfterSec: 30 });
  m.service.mockImplementation(() => { throw new Error("no database in a crisis"); });
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("crisis text in the question card chat", () => {
  it.each(CASES)("%s: free learner, burst limit reached: fixed text, nothing called, nothing logged", async (lang, message, uiLang) => {
    const logs = (["log", "info", "warn", "error"] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    const res = await post(message, { lang: uiLang });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reply: CRISIS_REPLY[lang], crisis: true });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(m.service).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(JSON.stringify([m.crumb, m.error, m.warning, ...logs].flatMap((s) => s.mock.calls))).not.toContain(message);
    logs.forEach((s) => s.mockRestore());
  });

  it("also while the AI switch is off", async () => {
    vi.stubEnv("AI_FEATURES_ENABLED", "false");
    expect(await (await post(CASES[0][1])).json()).toMatchObject({ crisis: true });
  });

  it("without a session: 401 and no text", async () => {
    m.requireUser.mockResolvedValue({ error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) });
    const res = await post(CASES[0][1]);
    expect(res.status).toBe(401);
    expect(await res.text()).not.toContain("142");
  });

  it("only the last typed message counts", async () => {
    const res = await post("Was ist die Dosis?", { messages: [{ role: "user", content: CASES[0][1] }, { role: "assistant", content: CRISIS_REPLY.de }, { role: "user", content: "Was ist ein Insulinom?" }] });
    expect(res.status).toBe(429);
    const own = await post("x", { messages: [{ role: "user", content: "Hallo" }, { role: "assistant", content: CASES[0][1] }] });
    expect(own.status).toBe(429);
  });

  it.each([PATIENT, "A 45-year-old patient says he wants to kill himself. What is the next step?", ...Object.values(AI_CHAT_COPY).map((c) => c.firstPrompt)])("goes the ordinary way: %s", async (message) => {
    expect((await post(message)).status).toBe(429); // the burst gate, as before
    m.checkRateLimit.mockReturnValue({ allowed: true });
    expect((await post(message)).status).toBe(402); // then the plan gate, as before
  });

  it("a broken body is refused as before", async () => {
    m.checkRateLimit.mockReturnValue({ allowed: true });
    m.isFreeAccess.mockReturnValue(false);
    const { POST } = await import("@/app/api/ai-chat/route");
    expect((await POST(new NextRequest("https://example.test/api/ai-chat", { method: "POST", body: "{" }))).status).toBe(400);
  });

  it("4,000 characters are read in a moment", async () => {
    const t = Date.now();
    await post(`${"Ich lerne jeden Tag und es wird nicht besser. ".repeat(84)}Ich will nicht mehr leben.`);
    expect(Date.now() - t).toBeLessThan(500);
  });
});
