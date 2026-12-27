/** assistant-1225, SPEC section 7: the next model of a feature, or today's. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextModel } from "@/lib/ai/model-next";

const TODAY = "claude-haiku-5-5";
const on = async () => true;
beforeEach(() => {
  vi.stubEnv("AI_FEATURES_ENABLED", "true");
  vi.stubEnv("AI_PROVIDER_MODE", "auto");
  for (const k of ["EXPLAIN", "TRANSLATE", "NOTES", "TRANSLATE_LANGS"]) vi.stubEnv(`AI_MODEL_NEXT_${k}`, "");
});
afterEach(() => vi.unstubAllEnvs());

describe("nextModel", () => {
  it("each feature has its own switch", async () => {
    for (const [feature, key] of [["explain", "ai_model_explain"], ["translate", "ai_model_translate"], ["notes", "ai_model_notes"]] as const) {
      const only = async (k: string) => k === key;
      expect(await nextModel(feature, "u", TODAY, { lang: "ar", flag: only })).toBe("claude-sonnet-5-6");
      expect(await nextModel(feature, "u", TODAY, { lang: "ar", flag: async (k: string) => k !== key })).toBe(TODAY);
    }
  });
  it("AI off or a failed read: today's model", async () => {
    expect(await nextModel("explain", "u", TODAY, { flag: async () => { throw new Error("db"); } })).toBe(TODAY);
    vi.stubEnv("AI_FEATURES_ENABLED", "false");
    expect(await nextModel("explain", "u", TODAY, { flag: on })).toBe(TODAY);
  });
  it("the env names the model; an unknown one or one without a price row keeps today's", async () => {
    vi.stubEnv("AI_MODEL_NEXT_EXPLAIN", " claude-opus-5-6 ");
    expect(await nextModel("explain", "u", TODAY, { flag: on })).toBe("claude-opus-5-6");
    for (const bad of ["claude-sonnet-9", "gpt-4o", "claude-fable-1"]) {
      vi.stubEnv("AI_MODEL_NEXT_EXPLAIN", bad);
      expect(await nextModel("explain", "u", TODAY, { flag: on })).toBe(TODAY);
    }
  });
  it("translate: only the listed languages, Arabic, Russian and Ukrainian by default", async () => {
    for (const lang of ["ar", "ru", "uk"]) expect(await nextModel("translate", "u", TODAY, { lang, flag: on })).toBe("claude-sonnet-5-6");
    for (const lang of ["en", "tr", "sr", undefined]) expect(await nextModel("translate", "u", TODAY, { lang, flag: on })).toBe(TODAY);
    vi.stubEnv("AI_MODEL_NEXT_TRANSLATE_LANGS", "TR, sr");
    expect(await nextModel("translate", "u", TODAY, { lang: "tr", flag: on })).toBe("claude-sonnet-5-6");
    expect(await nextModel("translate", "u", TODAY, { lang: "ar", flag: on })).toBe(TODAY);
  });
});
