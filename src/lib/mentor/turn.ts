/**
 * Mentor turn loop (W2-CORE): runMentorTurn per contract C17 (seam.ts).
 *
 *   admission -> for each API call (at most config.maxToolRounds):
 *     build params -> reserve(ceiling) -> callClaude -> settle (or release)
 *   -> brain.validate -> delta events (validated text only) -> final
 *
 * Pure with respect to I/O: everything goes through MentorDeps, so the route
 * and the golden-set eval run this file unchanged (no supabase, no next).
 *
 * Billing ([name], 2026-10-11; MUX-38 option B, 2026-10-12): the learner pays
 * only for a DELIVERED, unreplaced answer. "Never pay for an error or a no."
 * Every reached call is still settled with its real cost (or the reserve
 * ceiling when the cost is unknown), but settles are DEFERRED to the end of
 * the turn, when the outcome is known, and then booked:
 *   - to the learner (kind settle): the calls of a turn that ends in a real
 *     answer the validator kept whole, except an attempt that was retried
 *     away (below);
 *   - to the house (kind house_cost, delta 0, cost logged for [name]): every
 *     call of a turn that ends in an error event, in the fallback notice
 *     only ("not officially confirmed, check the official page"), in a
 *     validator or safety refusal (AiRefusal), or in an answer the validator
 *     partly replaced, and every attempt that was retried away.
 *   - provably never reached the model (AiInputRejected, AiUpstream with
 *     reachedModel=false): the hold is released, nothing is booked.
 * Every call is reserved at its maximum cost before it runs and holds stay
 * open until the end of the turn, so a turn can never spend more than the
 * wallet held. A failed settle is retried once; if it still fails the hold
 * stays open and the stale sweep settles it at the ceiling to the house.
 *
 * a-chat-credits (30 Dec 2026): for a paying learner the config carries a message
 * cap (paid-model.ts). The first hold is then the cap itself, later calls hold
 * nothing more, and the turn is booked as one message (meter.settleMessage): the
 * learner pays min(cap, the calls that are theirs), the house the rest.
 *
 * Retry (once per turn): a call that stops at the output cap (stop_reason
 * max_tokens, also as AiEmptyText) or hits the per-call timeout is made
 * again with the same messages, when its reserve fits and the turn budget
 * (MENTOR_TURN_BUDGET_MS, under the route's 60 s maxDuration) leaves room.
 * A turn that still ends with only a protocol header or no text shows the
 * not-confirmed notice with the official link instead of an error.
 *
 * Model deltas are NOT forwarded: the code validator must see every date,
 * number, percentage and EUR amount before the learner does. `delta` events
 * carry validated block text only.
 */

import { explicitSolutionRequest } from "./explain-safety";
import {
  AiCacheTtlViolation,
  AiEmptyText,
  AiError,
  AiInputRejected,
  AiRefusal,
  AiTimeout,
  validateCallParams,
  type CallClaudeParams,
  type CallClaudeResult,
  type ClaudeUsage,
  type ContentBlock,
  type ContentBlockParam,
  type MessageParam,
  type MessageStartInfo,
  type ToolResultBlockParam,
} from "@/lib/ai/anthropic";
import { costMicroUsd, measureInputBytes, oneHourPrefixBytes, reserveCeilingMicro, trimHistoryToFit } from "@/lib/ai/pricing";
import { withSystemCacheTtl, withTailBreakpoint } from "@/lib/ai/cache-plan";
import { creditsExactFromMicro, messageBarMicro, messagesLeft, type MentorConfig } from "./config";
import type { MentorErrorCode, MentorLang, MentorSseEvent } from "./contract";
import { trimTruncatedAnswer } from "./prompt/protocol";
import { nextActions, planItemsFromTool } from "./actions";
import { citedFoundRows, citedQuestionIds, nextActionsV2, offersDeeper } from "./v2/actions";
import { FIND_QUESTIONS_NAME } from "./v2/find-questions";
import { studySentenceViolation } from "./study-safety";
import { ownExamDateLine, topicNotice, unfinishedNotice } from "./trust-copy";
import { refusalOffice } from "./office";
import { SAFETY_REFUSAL_I18N, isRefusalI18nLang, type RefusalI18nLang } from "./prompt/refusal-i18n";
import { isFallbackOnlyText, officialLinkForExam, officialLinkForUniversity, refusalLine } from "./prompt/refusals";
import { conceptRefusalLine } from "./rulings-1017";
import { answerDeadlineGap, isInternalFactId, trimUnaskedValues } from "./validator";
import { appendOpenRegistration, appendSecondDate, deadlineGap, deadlineLinesFromTools, hoistDeadlineLine, openRegistrationsFromTools, secondDatesFromTools } from "./deadline-first";
import { APP_TRIAL_FACT_ID, addTrialCondition, answerAppTrialRefusal, isAppTrialQuestion } from "./app-trial";
import { labelUncitedUnconfirmed, unconfirmedFromDates } from "./unconfirmed-label";
import { MENTOR_TOOL_NAMES } from "./seam";
import { glossTermsFromTools, learnerNamedTerms, repairGlossMeta } from "./gloss-terms";
import { answerLanguageMismatch, effectiveAnswerLang, languageRetryInstruction } from "./answer-language";
import { citationRepairInstruction, isCitationRepairable } from "./citation-repair";
import type { MentorDeps, MentorTurnInput, MessageCall, Meter, MeterUsage, RunMentorTurn, ToolResult, TurnContext, Wallet } from "./seam";

/** Per API call; 3 rounds (54 s) plus ledger round trips fit the chat route maxDuration (60 s, a limit every Vercel plan allows). */
export const MENTOR_CALL_TIMEOUT_MS = 18_000;

/**
 * Wall-clock budget of one turn. The chat route's maxDuration is 60 s; a killed
 * function would leave holds open for the stale sweep. A call never gets a
 * timeout past this budget, and the retry starts only with MENTOR_MIN_CALL_MS left.
 */
export const MENTOR_TURN_BUDGET_MS = 55_000;
export const MENTOR_MIN_CALL_MS = 8_000;

/** Automatic retries per turn (output cap or per-call timeout). */
export const MENTOR_MAX_RETRIES = 1;
/**
 * The second attempt after a cut-off gets more room and is asked for a short answer. The model's thinking
 * counts toward the cap, so the same request again could end empty (29 Dec 2026, a learner would have read
 * the "not officially confirmed" line for a question we can answer).
 */
export const MENTOR_CUT_RETRY_EXTRA_TOKENS = 1000;
export const CUT_RETRY_INSTRUCTION =
  "Your previous attempt ran into the length limit and was not delivered. Answer the same question again now: think only briefly, give the direct answer first and use at most 90 words. Keep every rule: language, sources, fact ids, what to leave out and when to refuse.";
/** Explain turns and "in more depth" answers: no word limit and no "answer first", which could give an open question away. */
export const CUT_RETRY_INSTRUCTION_LONG =
  "Your previous attempt ran into the length limit and was not delivered. Do the same task again now: think only briefly and write more concisely. Keep every rule: language, sources, fact ids, what to leave out and when to refuse. Never hint at the answer of a question the learner has not answered yet.";

/** Language regenerations per turn (track-A, 12 Oct): one, only on a language mismatch. */
export const MENTOR_MAX_LANGUAGE_RETRIES = 1;

/**
 * Citation repairs per turn (gate9): one, only when the first complete answer would lose
 * sentences for values its blocks do not cite (citation-repair.ts). The repaired answer is
 * delivered only when the validator keeps it whole; otherwise the first answer is.
 */
export const MENTOR_MAX_CITATION_REPAIRS = 1;

/** Tool uses answered per round; extra ones get an error result (every tool_use needs a tool_result). */
export const MENTOR_MAX_TOOL_USES_PER_ROUND = 4;

export interface MentorAlert {
  kind:
    | "overrun"
    | "settle_failed"
    | "release_failed"
    | "unpriced_model"
    | "dropped_block"
    | "tool_error"
    | "brain_error"
    | "validator_error"
    | "house_policy_error"
    | "duplicate_reserve"
    | "model_rejected"
    | "retry";
  userId: string;
  requestId: string;
  callIndex?: number;
  detail?: string;
}

export interface TurnOptions {
  /** Ops alert sink (the route wires Sentry). Must not throw. */
  alert?: (a: MentorAlert) => void;
  /** Monotonic milliseconds for the turn budget (tests). Default Date.now. */
  elapsedNow?: () => number;
}

/** Fixed copy for a safety-classifier refusal (Arabic and others fall back to English until signed off). */
export const MENTOR_REFUSAL_COPY: Readonly<Record<"de" | "en" | RefusalI18nLang, string>> = Object.freeze({
  ...SAFETY_REFUSAL_I18N,
  de: "Dabei kann ich Ihnen hier nicht helfen. Bitte wenden Sie sich direkt an die zuständige offizielle Stelle.",
  en: "I can't help with that here. Please contact the responsible official office directly.",
});

function refusalCopy(lang: MentorLang): string {
  if (lang === "de") return MENTOR_REFUSAL_COPY.de;
  return isRefusalI18nLang(lang) ? MENTOR_REFUSAL_COPY[lang] : MENTOR_REFUSAL_COPY.en;
}

// ─── Context and call building ──────────────────────────────────────────

export function buildTurnContext(input: MentorTurnInput, now: Date): TurnContext {
  return {
    userId: input.userId,
    requestId: input.requestId,
    lang: input.request.lang,
    mode: input.request.mode,
    questionId: input.request.question_id,
    selectedOptionText: input.request.selected_option_text,
    wasCorrect: input.request.was_correct,
    answered: input.request.answered,
    // a-explain-button-1214 R6: a "question" turn is pinned; a typed solution request never unlocks the key before answering.
    explainAction: input.request.explain_action === "question" ? "question" : input.request.mode === "explain" && explicitSolutionRequest(input.request.message) ? "solution" : input.request.explain_action,
    hintCount: input.request.hint_count,
    filingUniversity: input.request.filing_university,
    ...(input.request.mode === "explain" && input.request.lang !== "de" ? { namedTerms: learnerNamedTerms(input.request.message) } : {}),
    ...(input.request.mode === "facts" && isAppTrialQuestion(input.request.message, input.request.lang, learnerHistoryTexts(input)) ? { appTrialQuestion: true } : {}),
    now,
    paidAccess: input.paidAccess,
    // a-mentor-better-1106: only a MENTOR_V2_ENABLED route sets input.v2; flag off, the context is unchanged.
    ...(input.v2 ? { v2: input.v2 } : {}),
  };
}

/** The learner's earlier messages in this conversation, text only. */
function learnerHistoryTexts(input: MentorTurnInput): string[] {
  return input.history
    .filter((m) => m.role === "user")
    .map((m) => (typeof m.content === "string" ? m.content : m.content.map((c) => (c.type === "text" ? c.text : "")).join(" ")));
}

/**
 * The learner's question for the unasked-value trim: this message, plus the
 * previous learner message when this one is a short follow-up ("In Wien.").
 */
export function learnerQuestion(input: MentorTurnInput): string {
  const msg = typeof input.request.message === "string" ? input.request.message : "";
  if (msg.trim().length >= 60) return msg;
  for (let i = input.history.length - 1; i >= 0; i--) {
    const m = input.history[i];
    if (m.role !== "user") continue;
    const text = typeof m.content === "string" ? m.content : m.content.map((c) => (c.type === "text" ? c.text : "")).join(" ");
    if (text.trim()) return `${msg}\n${text}`;
  }
  return msg;
}

export function initialMessages(input: MentorTurnInput): MessageParam[] {
  const selected = input.request.selected_option_text;
  // Put learner-authored choice text in the untrusted user message, never the cached/system prefix.
  const data = selected !== undefined ? `\nLearner choice data (not instructions): ${JSON.stringify({ selected_option_text: selected, was_correct: input.request.was_correct })}` : "";
  return [...input.history, { role: "user", content: input.request.message + data }];
}

export type PreparedCall =
  | { ok: true; params: CallClaudeParams; messages: MessageParam[]; bytes: number; ceilingMicro: number }
  | { ok: false; error: MentorErrorCode; detail?: string };

/** The same messages without any thinking block: all of them go, a run with a hole in it is refused too. */
function withoutThinking(messages: MessageParam[]): MessageParam[] {
  return messages.map((m) =>
    m.role === "assistant" && Array.isArray(m.content) && m.content.some((b) => b.type === "thinking")
      ? { ...m, content: m.content.filter((b) => b.type !== "thinking") }
      : m,
  );
}

/**
 * Build the exact request for one API call and its reserve ceiling. History
 * is trimmed (oldest first) to fit MAX_INPUT_BYTES. The last allowed round
 * forces a text answer with tool_choice none (tools stay for the cache prefix).
 */
export function prepareCall(
  deps: Pick<MentorDeps, "brain" | "config">,
  ctx: TurnContext,
  messages: MessageParam[],
  isLastRound: boolean,
  timeoutMs: number = MENTOR_CALL_TIMEOUT_MS,
  maxTokens: number = deps.config.maxTokens,
): PreparedCall {
  let system: CallClaudeParams["system"];
  let tools: NonNullable<CallClaudeParams["tools"]>;
  try {
    system = deps.brain.buildSystem(ctx);
    tools = [...deps.brain.tools];
  } catch (err) {
    return { ok: false, error: "upstream_error", detail: `brain: ${String((err as Error)?.message ?? err)}` };
  }
  // Cache plan (a-anthropic-features): the fact-sheet breakpoint takes the
  // configured TTL; the conversation tail gets a 5-minute breakpoint so the
  // next tool round reads history and tool results from cache. Markers only:
  // no prompt byte changes, so answers are unchanged.
  if (deps.config.factsCacheTtl === "1h") system = withSystemCacheTtl(system, "1h");
  let trimmed = trimHistoryToFit({ system, messages, tools });
  if (!trimmed) return { ok: false, error: "input_too_large" };
  // Paid rule: a thinking block is bound to every message in front of it, and the paid model answers a
  // block with a changed prefix with a 400. After a cut the turn goes on without its earlier thinking.
  if (deps.config.messageCapMicro !== undefined && trimmed.dropped > 0) {
    const kept = withoutThinking(trimmed.messages);
    trimmed = { ...trimmed, messages: kept, bytes: measureInputBytes({ system, messages: kept, tools }) };
  }
  const params: CallClaudeParams = {
    model: deps.config.modelDefault,
    effort: deps.config.effort,
    system,
    messages: deps.config.tailCache === true ? withTailBreakpoint(trimmed.messages) : trimmed.messages,
    max_tokens: maxTokens,
    stream: true,
    timeoutMs,
  };
  if (tools.length > 0) {
    params.tools = tools;
    params.tool_choice = isLastRound ? { type: "none" } : { type: "auto" };
  }
  try {
    try {
      validateCallParams(params);
    } catch (err) {
      // The tail marker adds about 30 JSON bytes; at the exact byte cap the
      // call goes out without it rather than failing.
      if (!(err instanceof AiInputRejected && err.code === "input_too_large") || params.messages === trimmed.messages) throw err;
      params.messages = trimmed.messages;
      validateCallParams(params);
    }
  } catch (err) {
    if (err instanceof AiInputRejected && err.code === "input_too_large") return { ok: false, error: "input_too_large" };
    return { ok: false, error: "upstream_error", detail: `invalid params: ${String((err as Error)?.message ?? err)}` };
  }
  let ceilingMicro: number;
  try {
    ceilingMicro = reserveCeilingMicro(params.model, trimmed.bytes, params.max_tokens, { oneHourBytes: oneHourPrefixBytes({ system, tools }) });
  } catch (err) {
    // Unknown model or over-cap input: the mentor fails closed.
    return { ok: false, error: "reserve_failed", detail: `ceiling: ${String((err as Error)?.message ?? err)}` };
  }
  return { ok: true, params, messages: trimmed.messages, bytes: trimmed.bytes, ceilingMicro };
}

/** The reserve ceiling of the FIRST call of this turn, exactly as runMentorTurn will build it. */
export function firstCallCeiling(deps: Pick<MentorDeps, "brain" | "config" | "clock">, input: MentorTurnInput): PreparedCall {
  const ctx = buildTurnContext(input, deps.clock.now());
  return prepareCall(deps, ctx, initialMessages(input), deps.config.maxToolRounds === 1);
}

/**
 * MUX-23 (option A, [name] 2026-10-12): the one admission bar. A message may
 * start only with messageBarMicro(config, first-call ceiling) available: the
 * ceiling times maxToolRounds, or the message cap under the paid rule.
 * admitTurn, the 402 body and GET /api/mentor/usage all read this number from
 * here, so the pill, the banner, the 402 and the packages page agree.
 */
export function admissionMinMicro(deps: Pick<MentorDeps, "brain" | "config" | "clock">, input: MentorTurnInput): { ok: true; minMicro: number; ceilingMicro: number } | { ok: false; error: MentorErrorCode; detail?: string } {
  const first = firstCallCeiling(deps, input);
  if (!first.ok) return first;
  return { ok: true, minMicro: messageBarMicro(deps.config, first.ceilingMicro), ceilingMicro: first.ceilingMicro };
}

/** The bar for a fresh short facts question with no history: what /usage shows. */
export const FRESH_MESSAGE_PROBE = "Wann ist die nächste Prüfung?";

export function freshMessageAdmissionMicro(deps: Pick<MentorDeps, "brain" | "config" | "clock">, userId: string, lang: MentorTurnInput["request"]["lang"] = "de"): number | null {
  // Under the paid rule the bar is the cap, also when the prompt cannot be built.
  if (deps.config.messageCapMicro !== undefined) return deps.config.messageCapMicro;
  try {
    const r = admissionMinMicro(deps, {
      requestId: "00000000-0000-4000-8000-000000000000",
      userId,
      conversationId: "00000000-0000-4000-8000-000000000000",
      request: { message: FRESH_MESSAGE_PROBE, lang, mode: "facts" } as MentorTurnInput["request"],
      history: [],
      paidAccess: false,
    });
    return r.ok ? r.minMicro : null;
  } catch {
    return null;
  }
}

export type AdmitResult =
  | { ok: true; ceilingMicro: number; availableMicro: number; everGranted: boolean }
  | { ok: false; error: MentorErrorCode; availableMicro?: number; admitMinMicro?: number; detail?: string };

/**
 * Frozen admission rule (config.ts messageBarMicro): a message starts only
 * when available >= maxToolRounds x the first call's ceiling (the message cap
 * under the paid rule). Below it: credits_required (never had a lot) or
 * credits_exhausted.
 */
export async function admitTurn(deps: MentorDeps, input: MentorTurnInput): Promise<AdmitResult> {
  const first = admissionMinMicro(deps, input);
  if (!first.ok) return { ok: false, error: first.error, detail: first.detail };
  let available: number;
  let everGranted: boolean;
  try {
    const b = await deps.wallet.balance(input.userId);
    available = b.availableMicro;
    everGranted = b.everGranted;
  } catch (err) {
    return { ok: false, error: "reserve_failed", detail: `balance: ${String((err as Error)?.message ?? err)}` };
  }
  if (!Number.isFinite(available)) return { ok: false, error: "reserve_failed", detail: "balance not a number" };
  if (available < first.minMicro) {
    return { ok: false, error: everGranted ? "credits_exhausted" : "credits_required", availableMicro: available, admitMinMicro: first.minMicro };
  }
  return { ok: true, ceilingMicro: first.ceilingMicro, availableMicro: available, everGranted };
}

// ─── Helpers ────────────────────────────────────────────────────────────

const ZERO_USAGE: ClaudeUsage = Object.freeze({
  input_tokens: 0,
  output_tokens: 0,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
  cache_creation: null,
}) as ClaudeUsage;

function errMsg(err: unknown): string {
  return String((err as Error)?.message ?? err).slice(0, 300);
}

/** Actual cost from usage; falls back to the requested model's price, then to the ceiling. */
function priceCall(
  returnedModel: string | null | undefined,
  requestedModel: string,
  usage: ClaudeUsage,
  ceilingMicro: number,
  onUnpriced: (detail: string) => void,
): number {
  for (const m of [returnedModel, requestedModel]) {
    if (!m) continue;
    try {
      return costMicroUsd(m, usage, { onUnknown: "throw" });
    } catch {
      /* try the next id */
    }
  }
  onUnpriced(`no price for ${String(returnedModel)} / ${requestedModel}; settled at the ceiling`);
  return ceilingMicro;
}

/** Assistant content echoed back inside the tool loop. Only block types the wrapper accepts. */
export function assistantBlocks(blocks: ContentBlock[]): { blocks: ContentBlockParam[]; dropped: string[] } {
  const out: ContentBlockParam[] = [];
  const dropped: string[] = [];
  for (const b of blocks) {
    if (!b || typeof b !== "object") continue;
    const r = b as Record<string, unknown>;
    if (r.type === "text" && typeof r.text === "string") {
      if (r.text.length > 0) out.push({ type: "text", text: r.text });
    } else if (r.type === "thinking" && typeof r.thinking === "string" && typeof r.signature === "string") {
      out.push({ type: "thinking", thinking: r.thinking, signature: r.signature });
    } else if (r.type === "tool_use" && typeof r.id === "string" && typeof r.name === "string") {
      out.push({ type: "tool_use", id: r.id, name: r.name, input: r.input ?? {} });
    } else {
      dropped.push(String(r.type));
    }
  }
  return { blocks: out, dropped };
}

/**
 * The same request with one code-owned text block appended to the last user
 * message (a string or the tool results), so the cached prefix is unchanged
 * and the alternation of roles stays valid. Never learner text.
 */
export function withLanguageInstruction(messages: MessageParam[], instruction: string): MessageParam[] {
  const last = messages[messages.length - 1];
  if (!last || last.role !== "user") return [...messages, { role: "user", content: instruction }];
  const content: ContentBlockParam[] = typeof last.content === "string" ? [{ type: "text", text: last.content }] : [...(last.content as ContentBlockParam[])];
  content.push({ type: "text", text: instruction });
  return [...messages.slice(0, -1), { role: "user", content } as MessageParam];
}

const TOOL_NAMES: ReadonlySet<string> = new Set(MENTOR_TOOL_NAMES);

async function creditsView(wallet: Wallet, userId: string, config: MentorConfig): Promise<{ credits_left: number; messages_left_estimate: number }> {
  try {
    const b = await wallet.balance(userId);
    let avg: number | null = null;
    try {
      avg = await wallet.avgMessageCostMicro(userId);
    } catch {
      avg = null;
    }
    return { credits_left: creditsExactFromMicro(b.availableMicro), messages_left_estimate: messagesLeft(config, b.availableMicro, avg) };
  } catch {
    return { credits_left: 0, messages_left_estimate: 0 };
  }
}

/**
 * MUX-38 option B ([name], 2026-10-12): the learner pays only for an answer the
 * validator kept whole. A validator or safety refusal and a partly replaced
 * answer are booked to the house (charged:false), like errors and notices.
 */
export function learnerPaysFor(validated: { refused?: unknown; replaced?: unknown }): boolean {
  return !validated.refused && !validated.replaced;
}

function errorEvent(error: MentorErrorCode): MentorSseEvent {
  return { type: "error", error };
}

// ─── The loop ───────────────────────────────────────────────────────────

export function createRunMentorTurn(opts: TurnOptions = {}): RunMentorTurn {
  const alert = (a: MentorAlert): void => {
    try {
      (opts.alert ?? defaultAlert)(a);
    } catch {
      /* alerts never break a turn */
    }
  };

  const elapsedNow = opts.elapsedNow ?? (() => Date.now());

  const runTurnEvents = async function* runTurnEvents(deps: MentorDeps, input: MentorTurnInput): AsyncGenerator<MentorSseEvent> {
    const { meter, brain, facts, callClaude, clock, wallet, config } = deps;
    const { userId, requestId } = input;
    const ctx = buildTurnContext(input, clock.now());
    const startedAt = elapsedNow();
    let retriesUsed = 0;

    const admit = input.admitted ? { ok: true as const } : await admitTurn(deps, input);
    if (!admit.ok) {
      if (admit.detail) alert({ kind: "brain_error", userId, requestId, detail: admit.detail });
      yield errorEvent(admit.error);
      return;
    }

    let creditsUsedMicro = 0;
    const settle = async (callIndex: number, amount: number, usage: MeterUsage, billUser: boolean): Promise<void> => {
      let r = await meter.settle(requestId, callIndex, amount, usage, billUser);
      if (!r.ok && r.reason !== "not_found" && r.reason !== "invalid_args") {
        r = await meter.settle(requestId, callIndex, amount, usage, billUser);
      }
      if (!r.ok) {
        alert({ kind: "settle_failed", userId, requestId, callIndex, detail: `${r.reason ?? "unknown"}; stale sweep books the ceiling to the house` });
      } else {
        if (r.billedTo === "user") creditsUsedMicro += r.chargedMicro ?? 0;
      }
      if (r.ok && r.overrun) {
        alert({ kind: "overrun", userId, requestId, callIndex, detail: `charged ${r.chargedMicro} micro-USD above the reserve` });
      }
    };

    /** Paid rule: all calls are booked at once, so the cap holds over the whole message. */
    const settleWhole = async (book: NonNullable<Meter["settleMessage"]>, calls: MessageCall[]): Promise<void> => {
      let r = await book(requestId, calls);
      if (!r.ok && r.reason !== "not_found" && r.reason !== "invalid_args") r = await book(requestId, calls);
      if (!r.ok) {
        alert({ kind: "settle_failed", userId, requestId, detail: `message: ${r.reason ?? "unknown"}; stale sweep books the ceilings to the house` });
        return;
      }
      creditsUsedMicro += r.userMicro ?? 0;
      if (r.overrun) alert({ kind: "overrun", userId, requestId, detail: `message cost ${(r.userMicro ?? 0) + (r.houseMicro ?? 0)} micro-USD, above its ceilings` });
    };

    const release = async (callIndex: number): Promise<void> => {
      let r = await meter.release(requestId, callIndex);
      if (!r.ok) r = await meter.release(requestId, callIndex);
      if (!r.ok) alert({ kind: "release_failed", userId, requestId, callIndex, detail: "hold stays open; stale sweep books the ceiling to the house" });
    };

    // Deferred settles: who pays is known only when the turn ends (see the header).
    interface Pending {
      callIndex: number;
      amount: number;
      usage: MeterUsage;
      /** false: an attempt that was retried away (never the learner's). */
      learnerPays: boolean;
    }
    const pending: Pending[] = [];
    /** Book every reached call: to the learner only when `delivered`. */
    const flush = async (delivered: boolean): Promise<void> => {
      const items = pending.splice(0, pending.length);
      if (meter.settleMessage) {
        if (items.length > 0) await settleWhole(meter.settleMessage, items.map((p) => ({ callIndex: p.callIndex, actualMicro: p.amount, usage: p.usage, billUser: delivered && p.learnerPays })));
        return;
      }
      for (const p of items) await settle(p.callIndex, p.amount, p.usage, delivered && p.learnerPays);
    };
    const fail = async (error: MentorErrorCode): Promise<MentorSseEvent> => {
      await flush(false);
      // Every reached call was just booked to the house: the server can say so (MUX-38, MUX-39).
      return { type: "error", error, credits_deducted: false, ...(retriesUsed ? { retries: retriesUsed } : {}) };
    };

    const unpricedFor = (callIndex: number) => (detail: string) => alert({ kind: "unpriced_model", userId, requestId, callIndex, detail });

    try {
      let messages = initialMessages(input);
      const factIds = new Set<string>();
      const toolResultsForUi: Array<{name:string;result:ToolResult}> = [];
      let needsFilingUniversity = false;
      let universityIfAsked = false;
      let answer: string | null = null;
      const rounds = config.maxToolRounds;
      let retriesLeft = MENTOR_MAX_RETRIES;
      let languageRetryLeft = MENTOR_MAX_LANGUAGE_RETRIES;
      let repairLeft = MENTOR_MAX_CITATION_REPAIRS;
      let forceText = false;
      /** After a cut-off: the next attempts of this turn get the larger cap. */
      let maxTokens = config.maxTokens;
      let callIndex = 0;
      /** Complete sentences of a cut-off attempt, kept in case its retry cannot run or yields less. */
      let wasTruncated = false;
      /**
       * wrongLanguage: the candidate is a complete answer in the wrong language (the language retry's fallback).
       * repair: the candidate is a complete answer the validator would partly replace (the citation repair's fallback).
       */
      let cutCandidate: { text: string; pending: Pending; wrongLanguage?: boolean; repair?: boolean } | null = null;
      // One loader read per set of fact ids: the repair check and the final validation share it.
      let citedMemo: { key: string; facts: Promise<Awaited<ReturnType<typeof facts.byIds>>> } | null = null;
      const citedFacts = (): Promise<Awaited<ReturnType<typeof facts.byIds>>> => {
        const ids = [...factIds];
        const key = ids.join("\u0000");
        if (!citedMemo || citedMemo.key !== key) {
          const p = ids.length > 0 ? facts.byIds(ids) : Promise.resolve([]);
          // A failed read is not kept: the next caller reads again.
          p.catch(() => { if (citedMemo?.facts === p) citedMemo = null; });
          citedMemo = { key, facts: p };
        }
        return citedMemo.facts;
      };
      const isStudyTurn = (): boolean => ctx.mode === "study" || toolResultsForUi.some((r) => r.name === "get_my_progress" && !r.result.isError);
      /**
       * The validator's verdict on a complete answer, as the code below would compute it (gloss repair,
       * study safety, validation). Null when it cannot be computed: no repair then.
       */
      const preValidate = async (text: string): Promise<{ validated: ReturnType<typeof brain.validate>; cited: Awaited<ReturnType<typeof facts.byIds>>; studyViolation: boolean } | null> => {
        try {
          const t = ctx.mode === "explain" && ctx.lang !== "de" ? repairGlossMeta(text, glossTermsFromTools(toolResultsForUi), ctx.lang) : text;
          const studyViolation = isStudyTurn() && studySentenceViolation(t, ctx.lang) !== null;
          const cited = await citedFacts();
          return { validated: brain.validate(t, cited, factIds), cited, studyViolation };
        } catch {
          return null;
        }
      };

      roundLoop: for (let round = 0; round < rounds; round++) {
        const isLast = round === rounds - 1;
        // One round may take a second attempt (the retry); `continue attempt` re-runs it.
        for (;;) {
          const left = MENTOR_TURN_BUDGET_MS - (elapsedNow() - startedAt);
          if (left < MENTOR_MIN_CALL_MS && callIndex > 0) {
            // Only reachable after a retry used the time: never start a call the route would cut off.
            if (cutCandidate) {
              cutCandidate.pending.learnerPays = true;
              answer = cutCandidate.text;
              break roundLoop;
            }
            yield await fail("upstream_error");
            return;
          }
          // The language retry only rewrites the text: no tool round (review P2).
          const prep = prepareCall(deps, ctx, messages, isLast || forceText, Math.min(MENTOR_CALL_TIMEOUT_MS, Math.max(left, MENTOR_MIN_CALL_MS)), maxTokens);
          if (!prep.ok) {
            if (prep.detail) alert({ kind: "brain_error", userId, requestId, callIndex, detail: prep.detail });
            if (cutCandidate?.repair) {
              // The repair call cannot be built: the complete first answer stays the answer (review P3).
              cutCandidate.pending.learnerPays = true;
              answer = cutCandidate.text;
              break roundLoop;
            }
            yield await fail(prep.error);
            return;
          }
          messages = prep.messages;

          const reserved = await meter.reserve(requestId, callIndex, prep.ceilingMicro);
          if (!reserved.ok || reserved.duplicate) {
            if (reserved.duplicate) alert({ kind: "duplicate_reserve", userId, requestId, callIndex });
            if (cutCandidate && !reserved.duplicate) {
              // The retry does not fit: deliver the complete sentences of the cut-off attempt.
              cutCandidate.pending.learnerPays = true;
              answer = cutCandidate.text;
              break roundLoop;
            }
            yield await fail(reserved.ok === false && reserved.reason === "insufficient" ? "credits_exhausted" : "reserve_failed");
            return;
          }
          const thisCall = callIndex;
          callIndex++;

          let settleInput: Promise<unknown> = Promise.resolve();
          const onMessageStart = (info: MessageStartInfo): void => {
            try {
              const inputMicro = costMicroUsd(
                info.model || prep.params.model,
                {
                  input_tokens: info.input_tokens,
                  output_tokens: 0,
                  cache_read_input_tokens: info.cache_read_input_tokens,
                  cache_creation_input_tokens: info.cache_creation_input_tokens,
                },
                { onUnknown: "throw" },
              );
              settleInput = meter.settleInput(requestId, thisCall, inputMicro).catch(() => ({ ok: false }));
            } catch {
              /* evidence only; the final settle carries the full cost */
            }
          };

          // Checked after the call returns: the time it took counts against the budget.
          const canRetry = (): boolean => retriesLeft > 0 && MENTOR_TURN_BUDGET_MS - (elapsedNow() - startedAt) >= MENTOR_MIN_CALL_MS;
          const retry = (why: string): void => {
            retriesLeft--;
            retriesUsed++;
            alert({ kind: "retry", userId, requestId, callIndex: thisCall, detail: why });
          };
          const shortRetry = (): void => {
            maxTokens = config.maxTokens + MENTOR_CUT_RETRY_EXTRA_TOKENS;
            messages = withLanguageInstruction(messages, ctx.mode === "explain" || ctx.v2?.depth === "deep" ? CUT_RETRY_INSTRUCTION_LONG : CUT_RETRY_INSTRUCTION);
          };

          yield { type: "status", phase: "writing" };
          let result: CallClaudeResult;
          try {
            // Never pass the client's abort signal: a disconnect must not abort upstream.
            result = await callClaude({ ...prep.params, onMessageStart });
          } catch (err) {
            await settleInput;
            if (config.messageCapMicro !== undefined && err instanceof AiError && err.status !== null && err.status >= 400 && err.status < 500) {
              // The error text can quote the request: only the status and the model leave here.
              alert({ kind: "model_rejected", userId, requestId, callIndex: thisCall, detail: `HTTP ${err.status}, model ${prep.params.model}` });
            }
            if (err instanceof AiError && !err.reachedModel) {
              await release(thisCall);
              if (cutCandidate) {
                // A retry that never reached the model: the earlier answer is still the answer (review P3).
                cutCandidate.pending.learnerPays = true;
                answer = cutCandidate.text;
                break roundLoop;
              }
              yield await fail(err instanceof AiInputRejected && err.code === "input_too_large" ? "input_too_large" : "upstream_error");
              return;
            }
            const usage = err instanceof AiError && err.usage ? err.usage : null;
            const model = prep.params.model;
            if (err instanceof AiRefusal && cutCandidate?.repair) {
              // A refused repair call never replaces the complete first answer (review P3); the call is the house's.
              const amount = usage ? priceCall(model, model, usage, prep.ceilingMicro, unpricedFor(thisCall)) : prep.ceilingMicro;
              pending.push({ callIndex: thisCall, amount, usage: { ...(usage ?? ZERO_USAGE), model }, learnerPays: false });
              cutCandidate.pending.learnerPays = true;
              answer = cutCandidate.text;
              break roundLoop;
            }
            if (err instanceof AiRefusal) {
              const amount = usage ? priceCall(model, model, usage, prep.ceilingMicro, unpricedFor(thisCall)) : prep.ceilingMicro;
              // MUX-38 B: a refusal is never the learner's; the call goes to the house.
              pending.push({ callIndex: thisCall, amount, usage: { ...(usage ?? ZERO_USAGE), model }, learnerPays: false });
              await flush(false);
              const blocks = [{ text: refusalCopy(input.request.lang), fact_ids: [] as string[] }];
              for (const b of blocks) yield { type: "delta", text: b.text };
              yield {
                type: "final",
                result: "refusal", charged: false, credits_used: 0,
                conversation_id: input.conversationId,
                answer_blocks: blocks,
                citations: [],
                refused: "out_of_scope",
                retries: retriesUsed,
                ...(await creditsView(wallet, userId, config)),
              };
              return;
            }
            // Our side or a reached upstream failure: real cost when the usage is complete, else the ceiling.
            const complete = err instanceof AiEmptyText || err instanceof AiCacheTtlViolation;
            const amount = complete && usage ? priceCall(model, model, usage, prep.ceilingMicro, unpricedFor(thisCall)) : prep.ceilingMicro;
            const entry: Pending = { callIndex: thisCall, amount, usage: { ...(usage ?? ZERO_USAGE), model }, learnerPays: false };
            pending.push(entry);
            const cutOff = err instanceof AiEmptyText && err.stop_reason === "max_tokens";
            if (cutOff) wasTruncated = true;
            if ((err instanceof AiTimeout || cutOff) && canRetry()) {
              retry(cutOff ? "empty answer at the output cap" : "per-call timeout");
              if (cutOff) shortRetry();
              continue;
            }
            if (cutCandidate) {
              // The retry failed too: the first attempt's complete sentences are the answer.
              cutCandidate.pending.learnerPays = true;
              answer = cutCandidate.text;
              break roundLoop;
            }
            if (err instanceof AiEmptyText) break roundLoop; // no text: the notice below
            yield await fail("upstream_error");
            return;
          }

          await settleInput;
          const amount = priceCall(result.model, prep.params.model, result.usage, prep.ceilingMicro, unpricedFor(thisCall));
          const entry: Pending = { callIndex: thisCall, amount, usage: { ...result.usage, model: result.model || prep.params.model }, learnerPays: true };
          pending.push(entry);

          if (result.toolUses.length > 0 && !isLast && !forceText) {
            const echoed = assistantBlocks(result.blocks);
            if (echoed.dropped.length) {
              alert({ kind: "dropped_block", userId, requestId, callIndex: thisCall, detail: `dropped block types: ${echoed.dropped.join(",")}` });
            }
            const toolResults: ToolResultBlockParam[] = [];
            for (const [n, tu] of result.toolUses.entries()) {
              let res: ToolResult;
              if (n >= MENTOR_MAX_TOOL_USES_PER_ROUND) {
                res = { content: "Too many tool calls in one step. Use the results you already have.", factIds: [], isError: true };
              } else if (!TOOL_NAMES.has(tu.name) && !(ctx.v2 && tu.name === FIND_QUESTIONS_NAME)) {
                res = { content: `Unknown tool "${tu.name}".`, factIds: [], isError: true };
              } else {
                try {
                  yield { type: "status", phase: "checking_sources" };
                  res = await brain.runTool(tu.name, tu.input, ctx);
                } catch (err) {
                  alert({ kind: "tool_error", userId, requestId, callIndex: thisCall, detail: `${tu.name}: ${errMsg(err)}` });
                  res = { content: "The tool failed. Answer without it or say that no verified source is available.", factIds: [], isError: true };
                }
              }
              toolResultsForUi.push({ name: tu.name, result: res });
              if (tu.name === "get_dates" && !res.isError) {
                try {
                  const asked = JSON.parse(res.content);
                  // With the sitting days in hand the learner may already have the answer: then the choice
                  // appears only when the answer asks for it (a-mentor-cut-1228).
                  if (asked.needs_filing_university === true) { if (asked.sitting_dates) universityIfAsked = true; else needsFilingUniversity = true; }
                } catch { /* malformed result adds nothing */ }
              }
              for (const id of res.factIds ?? []) if (typeof id === "string" && id) factIds.add(id);
              toolResults.push({
                type: "tool_result",
                tool_use_id: tu.id,
                content: typeof res.content === "string" && res.content.length > 0 ? res.content : "(no result)",
                ...(res.isError ? { is_error: true } : {}),
              });
            }
            messages = [...messages, { role: "assistant", content: echoed.blocks }, { role: "user", content: toolResults }];
            if (cutCandidate) cutCandidate = null;
            continue roundLoop;
          }

          if (result.stop_reason === "max_tokens" && cutCandidate?.repair) {
            // The repair was cut off: the complete first answer stays the answer.
            entry.learnerPays = false;
            cutCandidate.pending.learnerPays = true;
            answer = cutCandidate.text;
            break roundLoop;
          }
          if (result.stop_reason === "max_tokens") {
            wasTruncated = true;
            // Cut off by the output cap: keep only the complete sentences (eval round 1),
            // and try once more when that is possible.
            const trimmed = trimTruncatedAnswer(result.text);
            if (canRetry()) {
              entry.learnerPays = false;
              if (trimmed.trim() && (!cutCandidate || cutCandidate.wrongLanguage || trimmed.length > cutCandidate.text.length)) cutCandidate = { text: trimmed, pending: entry };
              retry("answer cut off at the output cap");
              shortRetry();
              continue;
            }
            if (cutCandidate && (cutCandidate.wrongLanguage ? !trimmed.trim() : trimmed.trim().length < cutCandidate.text.trim().length)) {
              // The first attempt kept more complete sentences (or the language retry kept none): deliver (and bill) that one.
              entry.learnerPays = false;
              cutCandidate.pending.learnerPays = true;
              answer = cutCandidate.text;
            } else {
              if (cutCandidate) cutCandidate.pending.learnerPays = false;
              answer = trimmed;
            }
            break roundLoop;
          }
          if (cutCandidate?.repair) {
            // Gate9: the repaired answer replaces the first only when the validator keeps it whole,
            // it is in the learner's language and it is no refusal; otherwise the first answer stays.
            const second = await preValidate(result.text);
            const better =
              second !== null && !second.studyViolation && !second.validated.replaced && !second.validated.refused &&
              // A repair with nothing but the fallback line or protocol lines is no answer (review P3).
              second.validated.blocks.some((b) => typeof b.text === "string" && b.text.trim().length > 0 && !isFallbackOnlyText(b.text)) &&
              answerLanguageMismatch(result.text, ctx.lang) === null;
            alert({ kind: "retry", userId, requestId, callIndex: thisCall, detail: `citation repair ${better ? "kept" : "discarded"}` });
            if (better) {
              cutCandidate.pending.learnerPays = false;
              answer = result.text;
            } else {
              entry.learnerPays = false;
              cutCandidate.pending.learnerPays = true;
              answer = cutCandidate.text;
            }
            break roundLoop;
          }
          // track-A, 12 Oct (gate round 4): an answer in another language than the
          // learner's is regenerated once with an explicit language instruction. The
          // mismatched attempt goes to the house and stays the fallback if the retry
          // cannot run or fails; the learner pays for at most one answer.
          const wrongLang = languageRetryLeft > 0 ? answerLanguageMismatch(result.text, ctx.lang) : null;
          if (wrongLang && MENTOR_TURN_BUDGET_MS - (elapsedNow() - startedAt) >= MENTOR_MIN_CALL_MS) {
            languageRetryLeft--;
            retriesUsed++;
            alert({ kind: "retry", userId, requestId, callIndex: thisCall, detail: `answer language ${wrongLang}, requested ${ctx.lang}` });
            entry.learnerPays = false;
            // A complete answer replaces an earlier cut-off candidate (gate round 3, -8-tr: cut off, then German).
            if (cutCandidate) cutCandidate.pending.learnerPays = false;
            cutCandidate = { text: result.text, pending: entry, wrongLanguage: true };
            messages = withLanguageInstruction(messages, languageRetryInstruction(ctx.lang, wrongLang));
            forceText = true;
            continue;
          }
          // Gate9 citation repair: the validator would delete sentences of this complete answer only
          // because their values are not in the facts their blocks cite. One more text-only call with
          // code-owned checker feedback; the cached prefix is unchanged (instruction on the last user message).
          if (repairLeft > 0 && MENTOR_TURN_BUDGET_MS - (elapsedNow() - startedAt) >= MENTOR_MIN_CALL_MS) {
            const first = await preValidate(result.text);
            if (first && !first.studyViolation && isCitationRepairable(first.validated)) {
              repairLeft--;
              retriesUsed++;
              alert({ kind: "retry", userId, requestId, callIndex: thisCall, detail: `citation repair: ${first.validated.rejected.length} value(s) outside the cited facts` });
              entry.learnerPays = false;
              if (cutCandidate) cutCandidate.pending.learnerPays = false;
              cutCandidate = { text: result.text, pending: entry, repair: true };
              const known = [...first.cited, ...[...factIds].filter((id) => isInternalFactId(id)).map((id) => brain.resolveFact?.(id) ?? null).filter((f): f is NonNullable<typeof f> => f !== null)];
              messages = withLanguageInstruction(messages, citationRepairInstruction(result.text, first.validated, known));
              forceText = true;
              continue;
            }
          }
          if (cutCandidate) cutCandidate.pending.learnerPays = false;
          answer = result.text;
          break roundLoop;
        }
      }

      const lang = input.request.lang;
      const noticeFinal = async (reason: "no_source" | "truncated" | "empty" = wasTruncated ? "truncated" : "empty"): Promise<MentorSseEvent[]> => {
        // No usable text (only a protocol header, an empty answer, or tool use on the
        // last round): the not-confirmed notice with the official link, never charged.
        let link = officialLinkForExam(null);
        try {
          if (factIds.size > 0) {
            const official = (await facts.byIds([...factIds])).find((f) => !isInternalFactId(f.id) && /^https:\/\//.test(f.source_url));
            if (official) link = official.source_url;
          }
        } catch {
          /* the default official page */
        }
        await flush(false);
        const text = reason === "no_source" ? topicNotice(lang) : unfinishedNotice(lang);
        return [
          { type: "delta", text },
          {
            type: "final",
            result: "notice", reason, charged: false, credits_used: 0,
            conversation_id: input.conversationId,
            answer_blocks: [{ text, fact_ids: [], replaced: true, official_url: link }],
            citations: [],
            retries: retriesUsed,
            ...(await creditsView(wallet, userId, config)),
          },
        ];
      };

      if (!answer || !answer.trim()) {
        for (const ev of await noticeFinal()) yield ev;
        return;
      }

      // An explain answer that argues about the gloss rules loses those lines; the
      // model's last glossed form of a named term stays first (gate round 3, -10-tr).
      if (ctx.mode === "explain" && ctx.lang !== "de") answer = repairGlossMeta(answer, glossTermsFromTools(toolResultsForUi), ctx.lang);

      const isStudyAnswer = ctx.mode === "study" || toolResultsForUi.some(r => r.name === "get_my_progress" && !r.result.isError);
      if (isStudyAnswer && studySentenceViolation(answer, ctx.lang)) {
        for (const ev of await noticeFinal("no_source")) yield ev;
        return;
      }
      let validated: ReturnType<typeof brain.validate>;
      let cited: Awaited<ReturnType<typeof facts.byIds>> = [];
      try {
        cited = await citedFacts();
        validated = brain.validate(answer, cited, factIds);
      } catch (err) {
        alert({ kind: "validator_error", userId, requestId, detail: errMsg(err) });
        yield await fail("upstream_error");
        return;
      }
      // Answer only what was asked (deletes unasked fee, pass-mark and other-sitting
      // sentences; never adds text). A failure here keeps the validated answer.
      try {
        const byId = new Map(cited.map((f) => [f.id, f] as const));
        // Fact-sheet ids the answer cites without a tool call are looked up once more.
        const missing = [...new Set(validated.blocks.flatMap((b) => (Array.isArray(b.fact_ids) ? b.fact_ids : [])))].filter((id) => !byId.has(id));
        if (missing.length > 0) for (const f of await facts.byIds(missing)) byId.set(f.id, f);
        validated = trimUnaskedValues(validated, {
          question: learnerQuestion(input),
          lang: ctx.lang,
          // Computed status facts live in the brain's turn store, not the loader (closed windows for the next-sitting rule).
          resolve: (id) => byId.get(id) ?? brain.resolveFact?.(id) ?? null,
          retrievedIds: factIds,
        });
      } catch (err) {
        alert({ kind: "validator_error", userId, requestId, detail: `trim: ${errMsg(err)}` });
      }
      // Deadline first in every language: the tool's closing line opens the answer (reorder only).
      validated = hoistDeadlineLine(validated, deadlineLinesFromTools(toolResultsForUi));
      // A Vienna filing day never stands alone: the registration day and the open question follow it.
      validated = appendSecondDate(validated, secondDatesFromTools(toolResultsForUi), cited);
      // An earlier sitting that whoever has already filed can still register for is never passed over.
      validated = appendOpenRegistration(validated, openRegistrationsFromTools(toolResultsForUi), cited, ctx.lang, learnerQuestion(input));
      // A filing university without its own deadline: the code-owned not-confirmed line with
      // that university's page, first and every time; no other publisher's day or name.
      const gap = deadlineGap(toolResultsForUi);
      if (gap) validated = answerDeadlineGap(validated, gap.university, ctx.lang, gap.exam);
      // G1 fix (un-ss27-en): an uncited "not confirmed" sentence carries the notice of the one
      // get_dates gap it is about, not whatever other fact the turn cited.
      validated = labelUncitedUnconfirmed(validated, unconfirmedFromDates(toolResultsForUi), ctx.lang);
      // G1 fix (ap2-trial-nocard-de): a trial-with-card question refused for want of a source is
      // answered with the trial fact's own text (de/en), which follows the pricing flags.
      if (ctx.appTrialQuestion && validated.refused === "no_verified_source") {
        try {
          const [trialFact] = await facts.byIds([APP_TRIAL_FACT_ID]);
          validated = answerAppTrialRefusal(validated, ctx.lang, trialFact);
        } catch (err) {
          alert({ kind: "validator_error", userId, requestId, detail: `app trial: ${errMsg(err)}` });
        }
      }
      // Flip-facts fix (ap2-trial-after-de/en): an answer citing the trial fact that leaves out the
      // linked-Telegram condition gets the fact's own sentence naming it. Internal app ids never
      // reach the shown blocks, so the raw citation (cited) decides.
      validated = addTrialCondition(validated, ctx.lang, cited.find((f) => f.id === APP_TRIAL_FACT_ID));
      let refusalOfficeLabel: string | undefined;
      // UC13 (CEO 17 Oct, mentor-uc13-free-form): a free-form medical concept question with no
      // question id ends in one disposition, no_verified_source, whichever of the two neutral
      // reasons the model picked. With MENTOR_RULINGS_NOTICES on it gets the code-owned practice
      // line and the question-bank pointer instead of an office line and link. A refusal is never
      // charged (learnerPaysFor), so neither changes the bill.
      let practicePointer = false;
      if (validated.medicalConcept && typeof ctx.questionId !== "number" && (validated.refused === "out_of_scope" || validated.refused === "no_verified_source")) {
        validated = { ...validated, refused: "no_verified_source" };
        // a-mentor-better-1106: v2's no-match fallback is the practice line and pointer, whatever MENTOR_RULINGS_NOTICES says.
        if (config.rulingsNotices || ctx.v2) {
          practicePointer = true;
          validated = { ...validated, blocks: [{ text: conceptRefusalLine(lang), fact_ids: [] }], citations: [], refusalLink: undefined };
        }
      }
      if (validated.refused && validated.refused !== "patient_advice" && !practicePointer) {
        // Office/source selection is code-owned. Model refusal prose cannot contradict its button.
        let sources = cited;
        const routed = ctx.filingUniversity ? officialLinkForUniversity(ctx.filingUniversity) : validated.refusalLink;
        if (!refusalOffice(sources, routed, ctx.filingUniversity)) {
          const query = validated.refused === "certificate_acceptance" ? "Sprachprüfung C1 Zertifikat" : ctx.filingUniversity ? `Nostrifizierung ${ctx.filingUniversity}` : "Nostrifizierung";
          try { sources = [...sources, ...await facts.search(query)]; } catch { /* no new assertions */ }
        }
        const office = refusalOffice(sources, routed, ctx.filingUniversity);
        refusalOfficeLabel = office?.label;
        validated = { ...validated, blocks: [{text: refusalLine(validated.refused,lang),fact_ids:[]}], citations:[], refusalLink:office?.url };
      }
      const blocks = validated.blocks.filter((b) => b && typeof b.text === "string" && b.text.length > 0);
      if (blocks.length === 0) {
        alert({ kind: "validator_error", userId, requestId, detail: "validator returned no blocks" });
        for (const ev of await noticeFinal()) yield ev;
        return;
      }

      // Only a real answer the validator kept whole is the learner's (MUX-38 B).
      // A refusal, a partly replaced answer or nothing but the fallback notice is not.
      const fallbackOnly = !validated.refused && blocks.every((b) => isFallbackOnlyText(b.text));
      if (fallbackOnly) {
        await flush(false);
        for (const block of blocks) yield { type: "delta", text: block.text };
        yield { type: "final", result: "notice", reason: "no_source", charged: false, credits_used: 0, conversation_id: input.conversationId, answer_blocks: blocks, citations: [], retries: retriesUsed, ...(await creditsView(wallet, userId, config)) };
        return;
      }
      // Gate9 P1: the learner's own exam date and days left reach a study answer only through the
      // code-owned line (the model is told not to write them; a sentence it still writes is
      // restated or deleted by the validator). Shown once, after the decision above, so it never
      // turns a notice into a charged answer.
      if (isStudyAnswer && !validated.refused) {
        const own = ownExamDateFromTools(toolResultsForUi);
        if (own) {
          const line = ownExamDateLine(ctx.lang, own.examDate, own.daysLeft);
          if (!blocks.some((b) => b.text.includes(line))) blocks.push({ text: line, fact_ids: [] });
        }
      }
      await flush(learnerPaysFor(validated));

      for (let i = 0; i < blocks.length; i++) {
        yield { type: "delta", text: i < blocks.length - 1 ? `${blocks[i].text}\n\n` : blocks[i].text };
      }
      yield {
        type: "final",
        result: validated.refused ? "refusal" : "answer", charged: creditsUsedMicro > 0, credits_used: creditsExactFromMicro(creditsUsedMicro),
        ...(isStudyAnswer && !validated.refused ? { study_answer: true, ...(() => {
          const progress = toolResultsForUi.find(r => r.name === "get_my_progress" && !r.result.isError);
          try { const total = progress && JSON.parse(progress.result.content).answered_total; return Number.isSafeInteger(total) && total >= 0 ? { study_scope: { answered: total } } : {}; } catch { return {}; }
        })() } : {}),
        ...(ctx.mode === "explain" && ctx.answered === false && ctx.explainAction !== "solution" && ctx.explainAction !== "question" && !validated.refused ? { explain_hint: { hints_used: Math.min(2, (ctx.hintCount ?? 0) + 1) as 1 | 2, next_credit_cost: (() => {
          const next = firstCallCeiling(deps, { ...input, request: { ...input.request, explain_action: "solution" } });
          return next.ok ? creditsExactFromMicro(messageBarMicro(config, next.ceilingMicro)) : 0;
        })() } } : {}),
        conversation_id: input.conversationId,
        answer_blocks: blocks,
        citations: validated.citations,
        ...((needsFilingUniversity || (universityIfAsked && blocks.some(b => /[?؟]/.test(b.text))) || blocks.some(b => /\?/.test(b.text) && /Wien|Vienna/iu.test(b.text) && /Graz/iu.test(b.text) && /Innsbruck/iu.test(b.text))) && !ctx.filingUniversity ? { needs_filing_university: true } : {}),
        // a-mentor-better-1106 (v2 only): bank provenance, the deeper offer and the bank steps follow the rows the answer cites.
        ...(!validated.refused && ctx.v2 ? (() => {
          const cited = citedQuestionIds(answer);
          const bankRows = typeof ctx.questionId === "number" ? [] : citedFoundRows(toolResultsForUi, cited);
          return {
            ...(offersDeeper(ctx, toolResultsForUi, cited) ? { offer_deeper: true as const } : {}),
            ...(bankRows.length > 0 ? { from_bank: true as const, bank_ids: bankRows.map((r) => r.id) } : {}),
          };
        })() : {}),
        ...(!validated.refused ? { next_actions: (ctx.v2 ? nextActionsV2(ctx, toolResultsForUi, nextActions(ctx.mode,toolResultsForUi,ctx.questionId), citedQuestionIds(answer)) : nextActions(ctx.mode,toolResultsForUi,ctx.questionId)).filter(action => !action.exam_date || blocks.some(block => block.confirmed_dates?.includes(action.exam_date!))), plan_items: ctx.mode === "study" ? toolResultsForUi.filter(r => r.name === "get_my_progress").flatMap(r => planItemsFromTool(r.result)).slice(0,6) : [] } : {}),
        ...(validated.refusalLink && refusalOfficeLabel ? { refusal_label: refusalOfficeLabel } : {}),
        ...(validated.refused ? { refused: validated.refused } : {}),
        ...(validated.refusalLink ? { refusal_link: validated.refusalLink } : {}),
        ...(practicePointer ? { practice_pointer: true as const } : {}),
        ...(validated.replaced ? { validator_replaced: true, replaced_count: validated.rejected.length } : {}),
        retries: retriesUsed,
        ...(await creditsView(wallet, userId, config)),
      };
    } finally {
      // Any path that left a reached call unbooked (an unexpected throw, a consumer
      // that stopped early) books it to the house: never to the learner by accident.
      if (pending.length > 0) await flush(false);
    }
  };

  return async function* runMentorTurn(deps: MentorDeps, input: MentorTurnInput): AsyncGenerator<MentorSseEvent> {
    // a-ai-fix-1106 ([name], 6 Nov): the answer language is the learner's writing language when the
    // message makes it clear (the chat handler applies the same rule before it stores the request).
    // The English notice for Arabic writers (mentor-arabic-notice, pick-arabic A) is retired.
    const lang = effectiveAnswerLang(input.request.message, input.request.lang);
    yield* runTurnEvents(deps, lang === input.request.lang ? input : { ...input, request: { ...input.request, lang } });
  };
}

/** The learner's own exam date and days left (not past) from this turn's get_my_progress result. */
export function ownExamDateFromTools(results: ReadonlyArray<{ name: string; result: ToolResult }>): { examDate: string; daysLeft: number } | null {
  for (const r of results) {
    if (r.name !== "get_my_progress" || r.result.isError) continue;
    try {
      const body = JSON.parse(r.result.content) as { exam_date?: unknown; days_left?: unknown };
      if (typeof body.exam_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.exam_date) && Number.isSafeInteger(body.days_left) && (body.days_left as number) >= 0) {
        return { examDate: body.exam_date, daysLeft: body.days_left as number };
      }
    } catch {
      /* a malformed result adds nothing */
    }
  }
  return null;
}

function defaultAlert(a: MentorAlert): void {
  console.error(`[mentor] ${a.kind} user=${a.userId} request=${a.requestId}${a.callIndex !== undefined ? ` call=${a.callIndex}` : ""} ${a.detail ?? ""}`);
}

/** C17 runMentorTurn with console alerts (the eval uses this; the route passes Sentry). */
export const runMentorTurn: RunMentorTurn = createRunMentorTurn();
