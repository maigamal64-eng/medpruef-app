/**
 * a-first-path-1201: the first landing path sanitizer, the browser helper and
 * the DB CHECK mirror. Node environment: window and storage are small fakes.
 */
import fs from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LANDING_PATH_RE, sanitizeLandingPath } from "@/lib/signup-source";
import { captureFirstLandingPath, signupSourceHints } from "@/lib/signup-source/client";

const KEY = "medpruef_first_landing_path";

type FakeStorage = { store: Map<string, string>; getItem(k: string): string | null; setItem(k: string, v: string): void };
let storage: FakeStorage;
let current = "/";

function makeStorage(): FakeStorage {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => void store.set(k, v),
  };
}

function visit(path: string) {
  current = path;
}

beforeEach(() => {
  storage = makeStorage();
  current = "/";
  vi.stubGlobal("window", {
    localStorage: storage,
    get location() { return { pathname: current.split(/[?#]/)[0] }; },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("sanitizeLandingPath", () => {
  it("strips query and hash", () => {
    expect(sanitizeLandingPath("/blog/x?utm_source=a&email=b")).toBe("/blog/x");
    expect(sanitizeLandingPath("/blog/x#frag")).toBe("/blog/x");
  });
  it("lowers case, removes the trailing slash, keeps the root", () => {
    expect(sanitizeLandingPath("/Blog/X/")).toBe("/blog/x");
    expect(sanitizeLandingPath("/")).toBe("/");
  });
  it("caps segments, segment length and total length", () => {
    expect(sanitizeLandingPath("/a/b/c")).toBe("/a/b/c");
    expect(sanitizeLandingPath("/a/b/c/d")).toBeNull();
    expect(sanitizeLandingPath(`/${"a".repeat(81)}`)).toBeNull();
    expect(sanitizeLandingPath(`/${"a".repeat(80)}`)).toBe(`/${"a".repeat(80)}`);
    expect(sanitizeLandingPath(`/${"a".repeat(60)}/${"b".repeat(60)}`)).toBeNull();
    expect(sanitizeLandingPath(`/${"a".repeat(130)}`)).toBeNull();
  });
  it("cuts code and token prefixes to the first segment", () => {
    for (const p of ["gratis", "go", "g", "ref", "invite", "login", "tg-welcome", "auth", "r", "history"]) {
      expect(sanitizeLandingPath(`/${p}/abc123`)).toBe(`/${p}`);
    }
    expect(sanitizeLandingPath("/gratis/abc123")).toBe("/gratis");
    expect(sanitizeLandingPath("/login?token=t")).toBe("/login");
    expect(sanitizeLandingPath("/login/%zz")).toBe("/login");
  });
  it("gives null for api, admin and anything odd", () => {
    expect(sanitizeLandingPath("/api/x")).toBeNull();
    expect(sanitizeLandingPath("/admin")).toBeNull();
    expect(sanitizeLandingPath("/admin/users")).toBeNull();
    expect(sanitizeLandingPath("/history/0f8fa3c2-1111-4222-8333-444455556666")).toBe("/history");
    expect(sanitizeLandingPath("https://medpruf.com/blog/x")).toBeNull();
    expect(sanitizeLandingPath("blog/x")).toBeNull();
    expect(sanitizeLandingPath("/blog/%E0%A4%A")).toBeNull();
    expect(sanitizeLandingPath("/blog/über")).toBeNull();
    expect(sanitizeLandingPath("/blog/a b")).toBeNull();
    expect(sanitizeLandingPath({})).toBeNull();
    expect(sanitizeLandingPath(null)).toBeNull();
    expect(sanitizeLandingPath(42)).toBeNull();
  });
  it("drops empty segments", () => {
    expect(sanitizeLandingPath("//blog//x")).toBe("/blog/x");
  });
});

describe("captureFirstLandingPath", () => {
  it("first landing kept, later pages ignored", () => {
    visit("/blog/x");
    captureFirstLandingPath();
    visit("/exam-formats/sip4a");
    captureFirstLandingPath();
    visit("/pricing");
    captureFirstLandingPath();
    expect(storage.getItem(KEY)).toBe("/blog/x");
    expect(signupSourceHints().landingPath).toBe("/blog/x");
  });
  it("stores the pathname without the query", () => {
    visit("/blog/x?utm_source=a&email=b#h");
    captureFirstLandingPath();
    expect(storage.getItem(KEY)).toBe("/blog/x");
  });
  it("stores nothing for a path that sanitizes to null", () => {
    visit("/admin");
    captureFirstLandingPath();
    expect(storage.getItem(KEY)).toBeNull();
  });
  it("storage blocked: no throw, no key, hints without landingPath", () => {
    storage.getItem = () => { throw new Error("blocked"); };
    storage.setItem = () => { throw new Error("blocked"); };
    visit("/blog/x");
    expect(() => captureFirstLandingPath()).not.toThrow();
    expect(signupSourceHints()).toEqual({});
  });
  it("a tampered stored value is re-sanitized away", () => {
    storage.setItem(KEY, "/blog/x?email=a@b.c");
    expect(signupSourceHints().landingPath).toBe("/blog/x");
    storage.setItem(KEY, "https://evil.example/x");
    expect("landingPath" in signupSourceHints()).toBe(false);
  });
  it("never changes the stored attribution or the other hints", () => {
    storage.setItem("medpruef_attribution", JSON.stringify({ utm_source: "a" }));
    storage.setItem("medpruef_first_ref_host", "google.com");
    const before = storage.getItem("medpruef_attribution");
    visit("/blog/x");
    captureFirstLandingPath();
    expect(storage.getItem("medpruef_attribution")).toBe(before);
    expect(signupSourceHints()).toEqual({ refHost: "google.com", landingPath: "/blog/x" });
  });
});

describe("migration CHECK mirrors LANDING_PATH_RE", () => {
  it("same regex source and same length cap", () => {
    const sql = fs.readFileSync("supabase/migrations/20270120090000_a_first_landing_path.sql", "utf8");
    const m = sql.match(/first_landing_path ~ '([^']+)'/);
    expect(m?.[1]).toBe(LANDING_PATH_RE.source.split("\\/").join("/"));
    expect(sql).toContain("length(first_landing_path) <= 120");
    const down = fs.readFileSync("scripts/sql/track-a/a-first-path/down.sql", "utf8");
    expect(down).toContain("DROP COLUMN IF EXISTS first_landing_path");
  });
});
