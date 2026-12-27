/**
 * assistant-1225 (SPEC section 7): the next model of an AI feature, behind its own switch.
 *
 * nextModel answers today's model unless the feature's flag is on for the learner AND the named model
 * has a price row (src/lib/ai/pricing.ts), so a call can always be metered. The model comes from
 * AI_MODEL_NEXT_EXPLAIN, AI_MODEL_NEXT_TRANSLATE, AI_MODEL_NEXT_NOTES (default Claude Sonnet 5.6);
 * translate only for the languages in AI_MODEL_NEXT_TRANSLATE_LANGS (default ar,ru,uk).
 * Which model ran is in ai_call_log.model, as before. The mentor is not switched here: its credit
 * rules would block most learners (reports/medpruef-assistant-1225/MODELS.md).
 */
import { aiHelpFlagOn, type AiHelpFlag, type FlagRead } from "@/lib/ai-help/flags";
import { getModelSpec, MODEL_IDS } from "./pricing";

export type NextModelFeature = "explain" | "translate" | "notes";

const FEATURES: Readonly<Record<NextModelFeature, { flag: AiHelpFlag; env: string }>> = Object.freeze({
  explain: { flag: "modelExplain", env: "AI_MODEL_NEXT_EXPLAIN" },
  translate: { flag: "modelTranslate", env: "AI_MODEL_NEXT_TRANSLATE" },
  notes: { flag: "modelNotes", env: "AI_MODEL_NEXT_NOTES" },
});
export const NEXT_TRANSLATE_LANGS_DEFAULT = "ar,ru,uk";

function translateLangs(): ReadonlySet<string> {
  const raw = process.env.AI_MODEL_NEXT_TRANSLATE_LANGS?.trim() || NEXT_TRANSLATE_LANGS_DEFAULT;
  return new Set(raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
}

export async function nextModel(feature: NextModelFeature, userId: string, today: string, opts: { lang?: string; flag?: FlagRead } = {}): Promise<string> {
  const f = FEATURES[feature];
  if (feature === "translate" && !translateLangs().has(opts.lang ?? "")) return today;
  const model = process.env[f.env]?.trim() || MODEL_IDS.SONNET_5_6;
  if (getModelSpec(model) === null) return today;
  return (await aiHelpFlagOn(f.flag, userId, opts.flag)) ? model : today;
}
