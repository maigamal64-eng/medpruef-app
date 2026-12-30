import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { marketingRefusal, run } from "../../../scripts/mail/send-one";
import { memoryDb, type Row } from "./memory-db";

// a-optin-live-0102: the two hand tools that can write to learners. send-one
// carries a marketing text only to an account with a recorded opt-in; the 2026
// Telegram broadcast has no consent to read and never sends.
const dir = mkdtempSync(path.join(tmpdir(), "optin-scripts-"));
const text = path.join(dir, "note.txt");
writeFileSync(text, "Subject: Test\n\nBody of the note.\n");
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const USER: Row = { id: "00000000-0000-4000-8000-0000000000f6", email: "a@example.org", email_verified_at: "2026-12-01T00:00:00Z", email_status: "valid", marketing_opt_in: true };

describe("send-one, category marketing", () => {
  let err = "";
  beforeEach(() => {
    err = "";
    vi.spyOn(process.stderr, "write").mockImplementation((s) => { err += String(s); return true; });
    // No database and no network in this test: reaching either would throw.
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", ""); vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    vi.stubGlobal("fetch", () => { throw new Error("no network"); });
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it("a bare address is refused before anything is read", async () => {
    expect(await run(["--text", text, "--to-address", "a@example.org", "--category", "marketing"])).toBe(3);
    expect(err).toMatch(/refused/);
    expect(err).not.toContain("@");
  });
  it("needs a recorded opt-in on a proven address", async () => {
    const refusal = (u: Row, opts = {}) => marketingRefusal(memoryDb({ users: [u] }, opts).sb, USER.id as string);
    expect(await refusal(USER)).toBeNull();
    for (const over of [{ marketing_opt_in: false }, { email_verified_at: null }, { email_status: "unverified" }, { email_status: "bounced" }]) expect(await refusal({ ...USER, ...over })).toMatch(/no marketing opt-in/);
  });
  it("missing column or unreadable consent: refused", async () => {
    expect(await marketingRefusal(memoryDb({ users: [USER] }, { missingConsentColumns: true }).sb, USER.id as string)).toMatch(/no marketing opt-in/);
    expect(await marketingRefusal(memoryDb({ users: [USER] }, { failTable: "users" }).sb, USER.id as string)).toMatch(/unreadable/);
  });
});

describe("broadcast-telegram", () => {
  it("a real run stops before it reads a learner or calls Telegram", () => {
    const script = path.resolve("scripts/broadcast-telegram.mjs");
    // A network call of any kind would end the process with 99.
    const guard = path.join(dir, "no-network.mjs");
    writeFileSync(guard, "globalThis.fetch = () => { process.exit(99); };\n");
    const r = spawnSync(process.execPath, ["--import", guard, script], { encoding: "utf8", cwd: dir, env: { PATH: process.env.PATH ?? "", NODE_ENV: "test" } });
    expect(r.status).toBe(3);
    expect(r.stderr).toMatch(/no consent for Telegram/);
  });
});
