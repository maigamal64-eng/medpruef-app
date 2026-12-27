/**
 * a-first-path-1201: /api/auth writes users.first_landing_path once for a new
 * account (email, bot deep link, Mini App), never for a sign-in, and makes no
 * database call while FIRST_LANDING_PATH_ENABLED is off. signup_source is
 * written by its own UPDATE and is never affected.
 */
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeSupabase, type FakeCall, type FakeHandler } from "../helpers/fake-supabase";

const mocks = vi.hoisted(() => ({ db: vi.fn(), capture: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: mocks.db }));
vi.mock("@/lib/reddit-capi", () => ({ sendRedditConversion: vi.fn() }));
vi.mock("@/lib/session", () => ({ signSession: () => "synthetic-session", verifySession: () => null }));
vi.mock("@/lib/sentry-capture", () => ({ captureServerError: mocks.capture, addBreadcrumb: vi.fn() }));

import { POST as auth } from "@/app/api/auth/route";
import { resetSignupSourceWarnings, writeFirstLandingPath } from "@/lib/signup-source/server";

const BOT = "unit-test-bot-token";
const UID = "00000000-0000-4000-8000-0000000000f3";
let ip = 0;

function post(body: unknown) {
  ip += 1;
  return auth(new NextRequest("https://medpruf.com/api/auth", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", "x-forwarded-for": `198.51.100.${ip % 250}`, "user-agent": "Mozilla/5.0 Safari" },
  }));
}

function initData(): string {
  const data: Record<string, string> = { user: JSON.stringify({ id: 4343, first_name: "T", language_code: "de" }), auth_date: String(Math.floor(Date.now() / 1000) - 5) };
  const check = Object.entries(data).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join("\n");
  const key = crypto.createHmac("sha256", "WebAppData").update(BOT).digest();
  return new URLSearchParams({ ...data, hash: crypto.createHmac("sha256", key).update(check).digest("hex") }).toString();
}

function database(handler: FakeHandler) {
  const fake = createFakeSupabase(handler);
  mocks.db.mockReturnValue(fake.sb);
  return fake;
}
const isUpdateWith = (col: string) => (c: FakeCall) =>
  c.table === "users" && c.op === "update" && col in ((c.payload as object) ?? {});
const pathWrites = (calls: FakeCall[]) => calls.filter(isUpdateWith("first_landing_path"));
const sourceWrites = (calls: FakeCall[]) => calls.filter(isUpdateWith("signup_source"));

function emailDb(existing: Record<string, unknown> | null = null, pathError = false) {
  return database((call) => {
    if (call.table === "users" && call.op === "select") return { data: existing };
    if (call.table === "users" && call.op === "insert") return { data: { id: UID, email: "learner@example.invalid", role: "user", tier: "free" } };
    if (pathError && isUpdateWith("first_landing_path")(call)) return { error: { code: "42703", message: "column does not exist" } };
    if (call.table === "user_events" && call.op === "select") return { data: [] };
    return { data: {} };
  });
}

function telegramDb(existing = false, pathError = false) {
  return database((call) => {
    if (call.table === "telegram_login_tokens" && call.op === "update") return { data: { token: "t", telegram_id: 4343, first_name: "T", expires_at: new Date(Date.now() + 60_000).toISOString(), used_at: new Date().toISOString() } };
    if (call.table === "users" && call.op === "select") return { data: existing ? { id: UID } : null };
    if (call.table === "users" && call.op === "upsert") return { data: { id: UID, telegram_id: 4343, role: "user", tier: "free", created_at: null } };
    if (pathError && isUpdateWith("first_landing_path")(call)) return { error: { code: "42703", message: "column does not exist" } };
    if (call.table === "user_events" && call.op === "select") return { data: [] };
    return { data: {} };
  });
}

const PATH = "/blog/stichprobentest-offizielle-fragen-uebungsmaterial";
const register = (extra: Record<string, unknown> = {}) =>
  post({ emailRegister: { email: "learner@example.invalid", password: "[secret]", firstName: "L" }, ...extra });
const bot = (extra: Record<string, unknown> = {}) => post({ tokenExchange: "[secret]", ...extra });
const mini = (extra: Record<string, unknown> = {}) => post({ initData: initData(), ...extra });

const paths: Array<[string, (e?: Record<string, unknown>) => Promise<Response>, (existing?: boolean, err?: boolean) => ReturnType<typeof emailDb>]> = [
  ["email register", register, (_x, err) => emailDb(null, err)],
  ["tokenExchange", bot, (x, err) => telegramDb(x, err)],
  ["initData", mini, (x, err) => telegramDb(x, err)],
];

beforeEach(() => {
  vi.clearAllMocks();
  resetSignupSourceWarnings();
  vi.stubEnv("TELEGRAM_BOT_TOKEN", BOT);
});
afterEach(() => vi.unstubAllEnvs());

describe("flag off", () => {
  it.each(paths)("%s: no first_landing_path call", async (_n, run, db) => {
    vi.stubEnv("SIGNUP_SOURCE_ENABLED", "true");
    const fake = db();
    expect((await run({ landingPath: PATH })).status).toBe(200);
    expect(pathWrites(fake.calls)).toHaveLength(0);
    expect(sourceWrites(fake.calls)).toHaveLength(1);
  });
});

describe("flag on", () => {
  beforeEach(() => {
    vi.stubEnv("FIRST_LANDING_PATH_ENABLED", "true");
    vi.stubEnv("SIGNUP_SOURCE_ENABLED", "true");
  });

  it.each(paths)("%s: one guarded UPDATE, signup_source still separate", async (_n, run, db) => {
    const fake = db();
    expect((await run({ landingPath: PATH })).status).toBe(200);
    const w = pathWrites(fake.calls);
    expect(w).toHaveLength(1);
    expect(w[0].payload).toEqual({ first_landing_path: PATH });
    expect(w[0].filters).toEqual(expect.arrayContaining([
      { kind: "eq", column: "id", value: UID },
      { kind: "is", column: "first_landing_path", value: null },
    ]));
    expect(sourceWrites(fake.calls)).toHaveLength(1);
  });

  it.each(paths)("%s: the server re-sanitizes (query stripped)", async (_n, run, db) => {
    const fake = db();
    await run({ landingPath: `${PATH}?utm_source=x&email=a@b.c` });
    expect(pathWrites(fake.calls)[0].payload).toEqual({ first_landing_path: PATH });
  });

  it.each(paths)("%s: no path or an invalid one writes nothing", async (_n, run, db) => {
    for (const bad of [undefined, "/a/b/c/d", `/${"a".repeat(130)}`, { x: 1 }, "/admin", "https://x.y/z"]) {
      const fake = db();
      expect((await run(bad === undefined ? {} : { landingPath: bad })).status).toBe(200);
      expect(pathWrites(fake.calls)).toHaveLength(0);
    }
  });

  it("an existing account (sign-in) writes nothing", async () => {
    let fake = telegramDb(true);
    await bot({ landingPath: PATH });
    expect(pathWrites(fake.calls)).toHaveLength(0);
    fake = telegramDb(true);
    await mini({ landingPath: PATH });
    expect(pathWrites(fake.calls)).toHaveLength(0);
    fake = emailDb({ id: UID, email: "learner@example.invalid", password_hash: await bcrypt.hash("synthetic-pass-1", 4), role: "user", tier: "free" });
    expect((await post({ emailLogin: { email: "learner@example.invalid", password: "[secret]" }, landingPath: PATH })).status).toBe(200);
    expect(pathWrites(fake.calls)).toHaveLength(0);
  });

  it("42703 (column missing): signup still 200, one warning, signup_source unaffected", async () => {
    let fake = emailDb(null, true);
    expect((await register({ landingPath: PATH })).status).toBe(200);
    expect(sourceWrites(fake.calls)).toHaveLength(1);
    fake = emailDb(null, true);
    expect((await register({ landingPath: PATH })).status).toBe(200);
    const warnings = mocks.capture.mock.calls.filter((c) => (c[1] as { phase?: string })?.phase === "first_landing_path");
    expect(warnings).toHaveLength(1);
  });
});

describe("writeFirstLandingPath", () => {
  it("noop: empty user, null path, flag off, no database call", async () => {
    const fake = emailDb();
    const on = { FIRST_LANDING_PATH_ENABLED: "true" };
    expect(await writeFirstLandingPath(fake.sb, "", "/a", on)).toBe("noop");
    expect(await writeFirstLandingPath(fake.sb, UID, null, on)).toBe("noop");
    expect(await writeFirstLandingPath(fake.sb, UID, "/a", {})).toBe("noop");
    expect(await writeFirstLandingPath(fake.sb, UID, "/a", { FIRST_LANDING_PATH_ENABLED: "1" })).toBe("noop");
    expect(fake.calls).toHaveLength(0);
  });
  it("written, exists, failed", async () => {
    const on = { FIRST_LANDING_PATH_ENABLED: "true" };
    let fake = database(() => ({ data: [{ id: UID }] }));
    expect(await writeFirstLandingPath(fake.sb, UID, "/a", on)).toBe("written");
    fake = database(() => ({ data: [] }));
    expect(await writeFirstLandingPath(fake.sb, UID, "/a", on)).toBe("exists");
    fake = database(() => ({ error: { code: "42703", message: "x" } }));
    expect(await writeFirstLandingPath(fake.sb, UID, "/a", on)).toBe("failed");
    expect(await writeFirstLandingPath(fake.sb, UID, "/a", on)).toBe("failed");
    expect(mocks.capture.mock.calls.filter((c) => (c[1] as { phase?: string })?.phase === "first_landing_path")).toHaveLength(1);
  });
});
