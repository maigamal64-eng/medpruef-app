/**
 * assistant-1225 (SPEC section 2): the server-read switches of the assistant work, all off when absent.
 *
 * Each is a row in `flags` (admin flags page, 60 s cache, per learner with rollout_pct). The AI master
 * wins: AI_FEATURES_ENABLED not "true" or AI_PROVIDER_MODE "disabled" turns all of them off without a
 * read. Any failed read is off (fail closed = today's app).
 */
import { flag as readFlag } from "@/lib/admin/flags";
import { envFlag } from "@/lib/mentor/config";

export const AI_HELP_FLAGS = Object.freeze({
  /** The door, the panel and the personal answer on the answered card. */
  card: "ai_card_help",
  /** The mentor's own first screen. */
  start: "mentor_start_v3",
  /** The answer faults M1 to M5. */
  fixes: "ai_answer_fixes",
  modelExplain: "ai_model_explain",
  modelTranslate: "ai_model_translate",
  modelNotes: "ai_model_notes",
} as const);
export type AiHelpFlag = keyof typeof AI_HELP_FLAGS;

export type FlagRead = (key: string, userId: string) => Promise<boolean>;

export function aiMasterOn(env: Record<string, string | undefined> = process.env): boolean {
  return envFlag(env.AI_FEATURES_ENABLED) && env.AI_PROVIDER_MODE !== "disabled";
}

export async function aiHelpFlagOn(name: AiHelpFlag, userId: string, flag: FlagRead = (key, id) => readFlag(key, id, { throwOnError: true })): Promise<boolean> {
  if (!aiMasterOn()) return false;
  try {
    return await flag(AI_HELP_FLAGS[name], userId);
  } catch {
    return false;
  }
}
