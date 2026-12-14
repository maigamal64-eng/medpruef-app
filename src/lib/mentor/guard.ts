/**
 * Mentor guard (W2-CORE): the gates every mentor request passes, in order.
 *
 *   1. auth                                   401 unauthenticated
 *   2. AI_FEATURES_ENABLED                     503 ai_disabled
 *   3. MENTOR_ENABLED, DB flag, admission  403 mentor_disabled
 *      (allowlist, or MENTOR_ACCESS_SCOPE; src/lib/mentor/access.ts)
 *   4. input (chat only)                       400 invalid_input / 413 input_too_large
 *   5. attempt rate limit (chat only)          429 rate_limited / 503 reserve_failed
 *   6. global spend breaker                    503 global_cap / 503 reserve_failed
 *   7. wallet: included grants, balance, admission (handler + turn.ts)
 *
 * Every DB-backed gate fails CLOSED. No flag turns metering off. Admission
 * is frozen as config.ts canAdmitMessage and checked through turn.ts
 * admitTurn so the HTTP 402 and the turn loop use the same ceiling.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { checkLaneSpend, type RpcClient } from "@/lib/ai/limits";
import { type MentorConfig, MENTOR_DB_FLAG_KEY } from "./config";
import {
  MENTOR_ERROR_STATUS,
  MENTOR_ENTRIES,
  MENTOR_CHANNELS,
  MENTOR_LANGS,
  MENTOR_MESSAGE_MAX_CHARS,
  MENTOR_MODES,
  type MentorChatRequest,
  type MentorErrorBody,
  type MentorErrorCode,
} from "./contract";
import { rpcAttemptTake, rpcReservedAttempt } from "./ledger";
import type { Brain, FactsLoader, Wallet } from "./seam";
import { getMentorFactsLoader } from "./facts-loader";
import { createMentorBrain, type MentorBrain } from "./prompt/brain";
import { createWallet } from "./credits/wallet";
import { envAllowlisted } from "./beta";
import { decideMentorAdmission, type MentorAdmissionVia, type MentorScopeReads } from "./access";

/** Where the UI sends a learner without credits (W2-UI owns the page). */
export const MENTOR_PACKAGES_URL = "/mentor/packages";

/** Raw request bodies above this are refused before JSON parsing. */
export const MENTOR_MAX_BODY_BYTES = 16_384;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ─── Errors ─────────────────────────────────────────────────────────────

export interface MentorHttpError {
  status: number;
  body: MentorErrorBody;
}

export function mentorError(code: MentorErrorCode, extra: Omit<MentorErrorBody, "error"> = {}): MentorHttpError {
  const body: MentorErrorBody = { error: code, ...extra };
  if ((code === "credits_required" || code === "credits_exhausted") && !body.packages_url) body.packages_url = MENTOR_PACKAGES_URL;
  return { status: MENTOR_ERROR_STATUS[code], body };
}

// ─── Gate 2 + 3: feature switches ───────────────────────────────────────

export type FlagFn = (key: string, userId: string) => Promise<boolean>;

/**
 * AI master, mentor master, DB flag (60 s cache), then the shared admission
 * rule (src/lib/mentor/access.ts: allowlist, or MENTOR_ACCESS_SCOPE). Fails
 * closed on any read error. `via` tells the handler whether house-funded
 * grants may run (allowlist only).
 */
export async function checkMentorAdmission(
  config: MentorConfig,
  userId: string,
  flag: FlagFn,
  betaAllowed?: (userId: string) => Promise<boolean>,
  reads?: MentorScopeReads,
): Promise<{ error: MentorHttpError; via: null } | { error: null; via: MentorAdmissionVia }> {
  const deny = (e: MentorHttpError) => ({ error: e, via: null } as const);
  if (!config.aiFeaturesEnabled) return deny(mentorError("ai_disabled"));
  if (!config.enabled) return deny(mentorError("mentor_disabled"));
  let on = false;
  try {
    on = await flag(MENTOR_DB_FLAG_KEY, userId);
  } catch {
    on = false;
  }
  if (!on) return deny(mentorError("mentor_disabled"));
  try {
    const via = await decideMentorAdmission({
      scope: config.accessScope ?? "beta",
      packagesEnabled: config.packagesEnabled,
      userId,
      allowlisted: async (id) => betaAllowed ? betaAllowed(id) : envAllowlisted(config.betaUserIds, id),
      reads,
    });
    return via ? { error: null, via } : deny(mentorError("mentor_disabled"));
  } catch { return deny(mentorError("mentor_disabled")); }
}

/** checkMentorAdmission without the admission kind (error or null). */
export async function checkMentorAccess(config: MentorConfig, userId: string, flag: FlagFn, betaAllowed?: (userId: string) => Promise<boolean>, reads?: MentorScopeReads): Promise<MentorHttpError | null> {
  return (await checkMentorAdmission(config, userId, flag, betaAllowed, reads)).error;
}

// ─── Gate 4: input ──────────────────────────────────────────────────────

export type ParsedChat = { ok: true; request: MentorChatRequest } | { ok: false; error: MentorHttpError };

/** Validates a chat body. The message is trimmed; nothing from it ever reaches the system prompt. */
export function parseChatRequest(raw: unknown): ParsedChat {
  const bad = (code: MentorErrorCode = "invalid_input"): ParsedChat => ({ ok: false, error: mentorError(code) });
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return bad();
  const b = raw as Record<string, unknown>;
  if (typeof b.message !== "string") return bad();
  const message = b.message.trim();
  if (message.length === 0) return bad();
  if (message.length > MENTOR_MESSAGE_MAX_CHARS) return bad("input_too_large");
  if (typeof b.lang !== "string" || !(MENTOR_LANGS as readonly string[]).includes(b.lang)) return bad();
  if (typeof b.mode !== "string" || !(MENTOR_MODES as readonly string[]).includes(b.mode)) return bad();
  if (typeof b.client_request_id !== "string" || !UUID_RE.test(b.client_request_id)) return bad();
  const request: MentorChatRequest = { client_request_id: b.client_request_id.toLowerCase(), message, lang: b.lang as MentorChatRequest["lang"], mode: b.mode as MentorChatRequest["mode"] };
  if (b.entry !== undefined && !(MENTOR_ENTRIES as readonly unknown[]).includes(b.entry)) return bad();
  if (b.channel !== undefined && !(MENTOR_CHANNELS as readonly unknown[]).includes(b.channel)) return bad();
  request.entry = (b.entry ?? "nav") as MentorChatRequest["entry"];
  request.channel = (b.channel ?? "web") as MentorChatRequest["channel"];
  if (b.conversation_id !== undefined && b.conversation_id !== null) {
    if (typeof b.conversation_id !== "string" || !UUID_RE.test(b.conversation_id)) return bad();
    request.conversation_id = b.conversation_id.toLowerCase();
  }
  if (b.question_id !== undefined && b.question_id !== null) {
    if (typeof b.question_id !== "number" || !Number.isSafeInteger(b.question_id) || b.question_id <= 0 || b.question_id > 2_147_483_647) {
      return bad();
    }
    request.question_id = b.question_id;
  }
  if (b.selected_option_text !== undefined) {
    if (typeof b.selected_option_text !== "string" || b.selected_option_text.length > 300 || !request.question_id) return bad();
    request.selected_option_text = b.selected_option_text.trim();
  }
  if (b.was_correct !== undefined) {
    if (typeof b.was_correct !== "boolean" || !request.question_id) return bad();
    request.was_correct = b.was_correct;
  }
  if (b.answered !== undefined) {
    if (typeof b.answered !== "boolean" || !request.question_id || request.mode !== "explain") return bad();
    request.answered = b.answered;
  }
  if (b.explain_action !== undefined) {
    if (!["hint", "solution", "question"].includes(String(b.explain_action)) || !request.question_id || request.mode !== "explain") return bad();
    // a-explain-button-1214: "question" is the pre-answer explain turn only (the chat handler also needs the flag),
    // with no chosen option and no outcome: the v2 moment would otherwise tell the model which option is right.
    if (b.explain_action === "question" && (request.answered !== false || request.selected_option_text !== undefined || request.was_correct !== undefined)) return bad();
    request.explain_action = b.explain_action as "hint" | "solution" | "question";
  }
  if (b.hint_count !== undefined) {
    if (![0, 1, 2].includes(b.hint_count as number) || !request.question_id || request.mode !== "explain") return bad();
    request.hint_count = b.hint_count as 0 | 1 | 2;
  }
  // Only explicit solution commands count as consent; a negated phrase or
  // incidental mention of an answer never switches an unanswered question.
  // A question turn stays a question turn (a-explain-button-1214 R6): the app shows the answer after choosing.
  if (request.mode === "explain" && request.question_id && request.answered === false && request.explain_action !== "question" && /^(?:(?:please|bitte)\s+)?(?:show(?:\s+me)?(?:\s+the)?\s+(?:answer|solution)|give(?:\s+me)?(?:\s+the)?\s+(?:answer|solution)|(?:lösung|antwort)\s+(?:zeigen|anzeigen)|zeig(?:e)?\s+(?:mir\s+)?(?:die\s+)?(?:lösung|antwort)|покажи(?:те)?\s+(?:ответ|решение)|покажи(?:ть)?\s+(?:відповідь|рішення)|(?:cevabı|çözümü)\s+göster)[.!?]?$/iu.test(request.message)) request.explain_action = "solution";
  if (request.explain_action === "hint" && (request.answered === true || request.hint_count === 2)) return bad();
  if (b.filing_university !== undefined) {
    if (!["wien", "graz", "innsbruck"].includes(String(b.filing_university))) return bad();
    request.filing_university = b.filing_university as MentorChatRequest["filing_university"];
  }
  // a-mentor-better-1106: the v2 deeper chip. Read by the turn only while MENTOR_V2_ENABLED is on; any other
  // value is ignored as before (flag off accepts and rejects exactly what it did).
  if (b.depth === "deep") {
    request.depth = "deep";
    if (Array.isArray(b.bank_ids) && b.bank_ids.length > 0 && b.bank_ids.length <= 3 && b.bank_ids.every((x) => typeof x === "number" && Number.isSafeInteger(x) && x > 0 && x <= 2_147_483_647)) request.bank_ids = [...new Set(b.bank_ids as number[])];
  }
  return { ok: true, request };
}

// ─── Gate 5: attempt rate limit ─────────────────────────────────────────

/** Seconds until the next Europe/Vienna midnight (at least 1). */
export function secondsUntilViennaMidnight(now: Date): number {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Vienna", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  const fields = (date: Date) => {
    const parts = formatter.formatToParts(date);
    const get = (type: string) => Number(parts.find(part => part.type === type)?.value ?? "0");
    return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute"), second: get("second") };
  };
  const today = fields(now);
  const target = Date.UTC(today.year, today.month - 1, today.day + 1);
  let midnight = target;
  // Resolve that local calendar midnight in UTC, including a 23/25-hour DST day.
  for (let n = 0; n < 3; n++) {
    const local = fields(new Date(midnight));
    const localAsUtc = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
    midnight += target - localAsUtc;
  }
  return Math.max(1, Math.ceil((midnight - now.getTime()) / 1000));
}

/** Seconds until the next UTC minute (the SQL minute window is date_trunc('minute', now())). */
export function secondsUntilNextMinute(now: Date): number {
  return Math.max(1, 60 - now.getUTCSeconds());
}

/** One attempt per user message, counted before any model call (attempts, not successes). */
export async function takeMentorAttempt(client: RpcClient, config: MentorConfig, userId: string, now: Date, requestId?: string): Promise<MentorHttpError | null> {
  const r = requestId ? await rpcReservedAttempt(client, userId, requestId, config.ratePerMin, config.ratePerDay) : await rpcAttemptTake(client, userId, config.ratePerMin, config.ratePerDay);
  if (r.ok) return null;
  if (r.reason === "rate_limited_day") return mentorError("rate_limited", { limit: "day", credits_deducted: false, retry_after_seconds: secondsUntilViennaMidnight(now) });
  if (r.reason === "rate_limited_minute") return mentorError("rate_limited", { limit: "minute", credits_deducted: false, retry_after_seconds: secondsUntilNextMinute(now) });
  return mentorError("reserve_failed");
}

// ─── Gate 6: global breaker ─────────────────────────────────────────────

/**
 * MUX-106 option A ([name], 2026-10-12): the mentor's own UTC-month spend
 * (ai_spend_month_split, mentor ledger consumption) against its share of
 * ai_spend_cap(floor, pct) with the C5 config numbers. Legacy AI spend has
 * its own share and can no longer rest the paid mentor; the two shares add up
 * to the old total ceiling. At or over the mentor cap the mentor rests (503
 * global_cap); a DB error is 503 reserve_failed. Before the a38 changeset the
 * shared total is checked, as before.
 */
export function mentorSpendCheck(client: RpcClient, config: MentorConfig, now: Date) {
  return checkLaneSpend(client, "mentor", { now, floorMicro: config.globalMonthlyCapFloorMicro, netPct: config.globalCapNetPct, mentorSharePct: config.mentorCapSharePct });
}

export async function checkMentorBreaker(client: RpcClient, config: MentorConfig, now: Date): Promise<MentorHttpError | null> {
  const r = await mentorSpendCheck(client, config, now);
  if (r.ok) return null;
  return r.reason === "global_cap" ? mentorError("global_cap") : mentorError("reserve_failed");
}

/** Read-only breaker state for the usage view: true (resting), false, or null when unknown. */
export async function mentorResting(client: RpcClient, config: MentorConfig, now: Date): Promise<boolean | null> {
  const r = await mentorSpendCheck(client, config, now);
  if (r.ok) return false;
  return r.reason === "global_cap" ? true : null;
}

/** Breaker state for the usage view, cached per instance (review M5). */
export type RestingFn = (client: RpcClient, config: MentorConfig, now: Date) => Promise<boolean | null>;

/**
 * mentorResting with a TTL cache: the usage view is polled on every page, and
 * each uncached call runs the month spend scans. Only a known answer (true or
 * false) is cached; an unknown (null, DB error) is retried on the next call.
 * The chat route never uses this: it checks the live breaker on every message.
 */
export function createRestingCache(ttlMs = 60_000, nowMs: () => number = () => Date.now()): RestingFn {
  let hit: { at: number; key: string; value: boolean } | null = null;
  return async (client, config, now) => {
    const key = `${config.globalMonthlyCapFloorMicro}:${config.globalCapNetPct}:${config.mentorCapSharePct}`;
    const t = nowMs();
    if (hit && hit.key === key && t - hit.at < ttlMs) return hit.value;
    const value = await mentorResting(client, config, now);
    if (value !== null) hit = { at: t, key, value };
    return value;
  };
}

// ─── Services from the other mentor lanes (R3 wiring point) ─────────────

export interface MentorServices {
  brain: Brain;
  facts: FactsLoader;
  wallet: Wallet;
}

/**
 * THE single wiring point for the services other lanes implement:
 *   Brain, FactsLoader  W2-BRAIN   (src/lib/mentor/prompt|tools|validator.ts, facts-loader.ts)
 *   Wallet              W2-CREDITS (src/lib/mentor/credits/wallet.ts)
 * Wired at R3 (int/R3-20261010). The brain is a per-process singleton: it
 * keeps a turn store that bridges runTool and validate within one turn, so
 * every request must reuse the same instance (W2-BRAIN note 5). The facts
 * loader is already a singleton. The wallet is stateless and bound to the
 * route's service client. Never a no-op wallet, never the in-memory test meter.
 */
let brainSingleton: MentorBrain | null = null;
/** a-mentor-better-1106: the v2 brain (find_questions, v2 prompt), its own singleton and turn store. */
let brainV2Singleton: MentorBrain | null = null;

export function resolveMentorServices(client: SupabaseClient, opts: { v2?: boolean } = {}): MentorServices | null {
  const facts = getMentorFactsLoader();
  if (opts.v2 === true) {
    if (!brainV2Singleton) brainV2Singleton = createMentorBrain({ facts, v2: true });
    return { brain: brainV2Singleton, facts, wallet: createWallet(client) };
  }
  if (!brainSingleton) brainSingleton = createMentorBrain({ facts });
  return { brain: brainSingleton, facts, wallet: createWallet(client) };
}
