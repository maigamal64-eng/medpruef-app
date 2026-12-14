// a-explain-button-u2u4-1214, U2 (SPEC R10): the flag hook's pure parts. First render false, a ten
// minute session cache, a failed or odd read keeps false.
import { describe, expect, it } from "vitest";
import { EXPLAIN_BUTTON_TTL_MS, explainButtonCacheKey, parseExplainButtonBody, readExplainButtonCache, writeExplainButtonCache } from "@/components/mentor/useExplainButton";

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };

describe("explain button flag cache", () => {
  it("key and ttl", () => {
    expect(explainButtonCacheKey("u1")).toBe("medpruef:explain-button:u1");
    expect(EXPLAIN_BUTTON_TTL_MS).toBe(10 * 60_000);
  });
  it("a fresh cached value is returned, a stale or foreign one is not", () => {
    const s = mem();
    writeExplainButtonCache("u1", true, 1_000, s);
    expect(readExplainButtonCache("u1", 1_000 + EXPLAIN_BUTTON_TTL_MS - 1, s)).toBe(true);
    expect(readExplainButtonCache("u1", 1_000 + EXPLAIN_BUTTON_TTL_MS, s)).toBeNull();
    expect(readExplainButtonCache("u2", 1_001, s)).toBeNull();
  });
  it("garbage or blocked storage reads as no cache", () => {
    const s = mem(); s.setItem(explainButtonCacheKey("u1"), "{no");
    expect(readExplainButtonCache("u1", 5, s)).toBeNull();
    const blocked = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); } };
    expect(readExplainButtonCache("u1", 5, blocked)).toBeNull();
    expect(() => writeExplainButtonCache("u1", true, 5, blocked)).not.toThrow();
  });
  it("only a literal boolean true turns it on", () => {
    expect(parseExplainButtonBody({ on: true })).toBe(true);
    for (const body of [{ on: false }, { on: "true" }, { on: 1 }, {}, null, "x", []]) expect(parseExplainButtonBody(body)).toBe(false);
  });
});
