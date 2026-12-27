/** assistant-1225, SPEC section 2: the client hook's pure parts (first render off, ten minute cache). */
import { describe, expect, it } from "vitest";
import { AI_HELP_OFF, AI_HELP_TTL_MS, aiHelpCacheKey, parseAiHelpBody, readAiHelpCache, writeAiHelpCache } from "@/lib/ai-help/useAiHelp";

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
const ON = { card: true, start: false, way: "chat" } as const;

describe("ai help switch cache", () => {
  it("key, ttl and the off value", () => {
    expect(aiHelpCacheKey("u1")).toBe("medpruef:ai-help:u1");
    expect(AI_HELP_TTL_MS).toBe(10 * 60_000);
    expect(AI_HELP_OFF).toEqual({ card: false, start: false, way: "none" });
  });
  it("a fresh value comes back, a stale or foreign one does not", () => {
    const s = mem();
    writeAiHelpCache("u1", ON, 1_000, s);
    expect(readAiHelpCache("u1", 1_000 + AI_HELP_TTL_MS - 1, s)).toEqual(ON);
    expect(readAiHelpCache("u1", 1_000 + AI_HELP_TTL_MS, s)).toBeNull();
    expect(readAiHelpCache("u2", 1_001, s)).toBeNull();
  });
  it("review 1, finding 7: an expired value is the first value while asking again, so the row does not jump", () => {
    const s = mem();
    writeAiHelpCache("u1", ON, 1_000, s);
    expect(readAiHelpCache("u1", 1_000 + 5 * AI_HELP_TTL_MS, s, true)).toEqual(ON);
    expect(readAiHelpCache("u2", 1_001, s, true)).toBeNull();
  });
  it("garbage or blocked storage reads as no cache", () => {
    const s = mem();
    for (const bad of ["{no", "null", "[]", JSON.stringify({ at: 1 }), JSON.stringify({ card: "yes", start: false, way: "chat", at: 1 }), JSON.stringify({ ...ON, way: "x", at: 1 })]) {
      s.setItem(aiHelpCacheKey("u1"), bad);
      expect(readAiHelpCache("u1", 5, s), bad).toBeNull();
    }
    const blocked = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); } };
    expect(readAiHelpCache("u1", 5, blocked)).toBeNull();
    expect(() => writeAiHelpCache("u1", ON, 5, blocked)).not.toThrow();
  });
  it("only literal booleans and a known way count", () => {
    expect(parseAiHelpBody({ card: true, start: true, way: "credits" })).toEqual({ card: true, start: true, way: "credits" });
    expect(parseAiHelpBody({ card: "true", start: 1, way: "chat" })).toEqual({ card: false, start: false, way: "chat" });
    expect(parseAiHelpBody({ card: true, start: false, way: "free" })).toEqual({ card: true, start: false, way: "none" });
    for (const body of [null, "x", [], undefined]) expect(parseAiHelpBody(body)).toEqual(AI_HELP_OFF);
  });
});
