/**
 * POST /api/mentor/chat handler (W2-CORE), framework-free so tests drive it
 * with fakes. route.ts only builds the real dependencies.
 *
 * Errors before the stream starts are JSON MentorErrorBody with the
 * contract.ts HTTP status. After that the body is Server-Sent Events, one
 * frame per MentorSseEvent:  `data: <json>\n\n`  (`type` discriminates:
 * delta | final | error). `delta` carries validated text only.
 *
 * A client disconnect never aborts the upstream call: the turn runs in a
 * background task (Next `after`) that keeps settling the ledger and writes
 * the conversation history after the `final` event.
 */

import type { CallClaudeFn, Clock, HousePolicy, Meter, MentorDeps, MentorTurnInput, RunMentorTurn } from "@/lib/mentor/seam";
import type { RpcClient } from "@/lib/ai/limits";
import { creditsExactFromMicro, messageBarMicro, messagesLeft, type MentorConfig } from "@/lib/mentor/config";
import type { MentorChatRequest, MentorFinalEvent, MentorLang, MentorSseEvent } from "@/lib/mentor/contract";
import type { ConversationStore } from "@/lib/mentor/conversation";
import { effectiveAnswerLang } from "@/lib/mentor/answer-language";
import { crisisBlocksFor, crisisReply } from "@/lib/mentor/crisis-reply";
import { fixedBlocks, fixedLine, whoReply, withAnswerFixes } from "@/lib/ai-help/mentor-fixes";
import {
  MENTOR_MAX_BODY_BYTES,
  checkMentorAdmission,
  checkMentorBreaker,
  mentorError,
  parseChatRequest,
  takeMentorAttempt,
  type FlagFn,
  type MentorHttpError,
  type MentorServices,
} from "@/lib/mentor/guard";
import type { MentorRequestStore } from "@/lib/mentor/requests";
import { checkRateLimit, rateKey } from "@/lib/rate-limit";
import { makeTurnRow, type MentorTurnRow } from "@/lib/mentor/outcomes";
import { configForMessage } from "@/lib/mentor/paid-model";
import { admitTurn } from "@/lib/mentor/turn";
import { TICKET_HOUSE_GRANT_TIERS, houseGrantsAllowed, ticketOnlyHouseGrants, type MentorScopeReads } from "@/lib/mentor/access";
import type { SpendMeter } from "@/lib/ai/workspace-spend";
import type { FreeCreditConfig } from "@/lib/mentor/credits/free-credits";
import { houseCapApplies, houseCapConsidered, houseCapDecision } from "@/lib/mentor/credits/house-cap";

/**
 * a-mentor-reliability R4: "unavailable" is the auth guard's 503 (the user
 * lookup hit a database timeout), never a sign-out. Handlers answer it with a
 * retryable 503 instead of 401, so the client keeps the mentor and retries.
 */
export type MentorAuthFailureReason = "unauthenticated" | "unavailable";
export type MentorAuth =
  | {
      ok: true;
      userId: string;
      paidAccess: boolean;
      /**
       * a-seed-seats: does this account's Pro come only from a seed seat (no
       * payment)? Asked lazily, only at the 95 % stop while seats are on.
       */
      seatFunded?: () => Promise<boolean>;
      /**
       * a-chat-credits: does this account's Pro come only from a trial or a seat (nothing paid)? Asked
       * lazily, only while MENTOR_PAID_MODEL_ENABLED is on. Missing: today's model.
       */
      trialOnly?: () => Promise<boolean>;
    }
  | { ok: false; reason: MentorAuthFailureReason };

/** Maps the auth guard's error response status to the mentor failure reason. */
export function mentorAuthFailure(status: number): { ok: false; reason: MentorAuthFailureReason } {
  return { ok: false, reason: status === 503 ? "unavailable" : "unauthenticated" };
}

/** Seconds a client waits before retrying after the auth lookup was unavailable. */
export const MENTOR_AUTH_RETRY_SECONDS = 15;

export function authFailureError(reason: MentorAuthFailureReason): MentorHttpError {
  return reason === "unavailable" ? mentorError("upstream_error", { retry_after_seconds: MENTOR_AUTH_RETRY_SECONDS }) : mentorError("unauthenticated");
}

export interface ChatHandlerDeps {
  config: MentorConfig;
  requests: MentorRequestStore;
  recordTurn(row: MentorTurnRow): Promise<void>;
  recordReview?(input: { requestId: string; userId: string; request: import("@/lib/mentor/contract").MentorChatRequest; final: MentorFinalEvent }): Promise<void>;
  authenticate(req: Request): Promise<MentorAuth>;
  flag: FlagFn;
  betaAllowed?(userId: string): Promise<boolean>;
  /** MENTOR_ACCESS_SCOPE reads (src/lib/mentor/access.ts); omitted = allowlist only. */
  scopeReads?(userId: string, paidAccess: boolean): MentorScopeReads;
  /** Free credit hooks (house-grant scope, house cap); omitted = allowlist-only house grants, no cap. */
  freeCredits?: Pick<FreeCreditConfig, "houseGrantsScope" | "houseCostCapMicro" | "houseCostCapTasteMicro" | "welcomeEnabled" | "campaignEnabled" | "experienceEnabled"> & Partial<Pick<FreeCreditConfig, "rewardLotsEnabled" | "seatsEnabled">>;
  /** House cost (micro-USD) of this account in the UTC month of `now`. Throws on DB error. */
  houseCostThisMonth?(userId: string, now: Date): Promise<number>;
  rpc: RpcClient;
  services(): MentorServices | null;
  /**
   * a-mentor-better-1106: the v2 turn context (learner snapshot, moment, depth). Called only while
   * config.v2Enabled is on; never throws (a failed read gives the moment without the snapshot).
   */
  v2Context?(userId: string, request: import("@/lib/mentor/contract").MentorChatRequest, now: Date): Promise<import("@/lib/mentor/v2/learner-context").MentorV2TurnContext>;
  /** messageCapMicro: set for a message under the paid rule (a-chat-credits), the message meter then. */
  meterFor(userId: string, messageCapMicro?: number): Meter;
  house: HousePolicy;
  conversations: ConversationStore;
  /** Free-access rule for non-paid callers (src/lib/free-access.ts). Throws on DB error. */
  canReadQuestion(userId: string, questionId: number): Promise<boolean>;
  /**
   * a-explain-button-1214 R3: the "Frage erklären" switch for this user (explain-button-flag.ts).
   * Omitted or false: explain_action "question" gets the same 400 as any unknown action.
   */
  explainButtonOn?(userId: string): Promise<boolean>;
  /** assistant-1225: the answer fixes switch for this user (`ai_answer_fixes`). Omitted, false or unreadable: today's answers. */
  answerFixesOn?(userId: string): Promise<boolean>;
  callClaude: CallClaudeFn;
  clock: Clock;
  newRequestId(): string;
  runTurn: RunMentorTurn;
  /** Keeps the task alive after the response is sent (Next `after`). */
  background(task: Promise<unknown>): void;
  alert(message: string, ctx: Record<string, string | number | boolean | null | undefined>): void;
  /**
   * Workspace spend meter (a-anthropic-features). At its soft stop only
   * paid callers continue. Omitted = no meter (tests, eval harness).
   */
  spendMeter?(): Promise<Pick<SpendMeter, "state">>;
}

/** Credit sources a learner paid for (directly, or through a paid Pro plan). */
const PAID_LOT_SOURCES: ReadonlySet<string> = new Set(["whop_payment", "pro_included", "unknown_included"]);

/** True when a live lot the learner paid for holds credit. */
export function hasPaidMentorFunding(lots: ReadonlyArray<{ source: string; remainingMicro: number; startsAt: string; expiresAt: string }>, nowMs: number): boolean {
  return lots.some((l) => PAID_LOT_SOURCES.has(l.source) && l.remainingMicro > 0 && Date.parse(l.startsAt) <= nowMs && Date.parse(l.expiresAt) > nowMs);
}

export const SSE_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "content-type": "text/event-stream; charset=utf-8",
  "cache-control": "no-cache, no-store, no-transform",
  "x-accel-buffering": "no",
});

export function sseFrame(ev: MentorSseEvent): string {
  return `data: ${JSON.stringify(ev)}\n\n`;
}

export function errorResponse(e: MentorHttpError): Response {
  const headers: Record<string, string> = { "content-type": "application/json", "cache-control": "no-store" };
  if (e.body.retry_after_seconds) headers["retry-after"] = String(e.body.retry_after_seconds);
  return new Response(JSON.stringify(e.body), { status: e.status, headers });
}

async function readBody(req: Request): Promise<{ ok: true; value: unknown } | { ok: false; error: MentorHttpError }> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MENTOR_MAX_BODY_BYTES) return { ok: false, error: mentorError("input_too_large") };
  let text: string;
  try {
    text = await req.text();
  } catch {
    return { ok: false, error: mentorError("invalid_input") };
  }
  if (new TextEncoder().encode(text).length > MENTOR_MAX_BODY_BYTES) return { ok: false, error: mentorError("input_too_large") };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, error: mentorError("invalid_input") };
  }
}

/** True when credit is left and every funding lot is the free taste. */
export function onlyFreeTasteFunds(lots: ReadonlyArray<{ source: string; remainingMicro: number; startsAt: string; expiresAt: string }>, nowMs: number): boolean {
  const live = lots.filter((l) => l.remainingMicro > 0 && Date.parse(l.startsAt) <= nowMs && Date.parse(l.expiresAt) > nowMs);
  return live.length > 0 && live.every((l) => l.source === "free_taste");
}

export async function handleMentorChat(req: Request, d: ChatHandlerDeps): Promise<Response> {
  // 1. auth
  const auth = await d.authenticate(req);
  if (!auth.ok) return errorResponse(authFailureError(auth.reason));
  const { userId, paidAccess } = auth;

  const body = await readBody(req);
  const parsed = body.ok ? parseChatRequest(body.value) : body;
  // This route is the web transport. A Telegram adapter has not passed its release gates.
  const telegram = parsed.ok && (parsed.request.channel === "telegram" || parsed.request.entry === "telegram");
  // a-crisis-reply-1225: a person who does not want to live gets the checked numbers at once, before any switch,
  // question access, credits, limits or a failed read can stand in the way.
  if (parsed.ok && !telegram) {
    const asked = { ...parsed.request, lang: effectiveAnswerLang(parsed.request.message, parsed.request.lang) };
    const crisis = crisisReply(asked.message, asked.lang);
    if (crisis) return crisisResponse(d, auth, asked, crisis);
  }

  // 2 + 3. switches (AI master, mentor master, DB flag, admission)
  const admission = await checkMentorAdmission(d.config, userId, d.flag, d.betaAllowed, d.scopeReads?.(userId, paidAccess));
  if (admission.error) return errorResponse(admission.error);

  // 4. input
  if (!parsed.ok) return errorResponse(parsed.error);
  if (parsed.request.explain_action === "question") {
    let on = false;
    try { on = d.explainButtonOn ? await d.explainButtonOn(userId) : false; } catch { on = false; }
    if (!on) return errorResponse(mentorError("invalid_input"));
  }
  // a-ai-fix-1106 ([name], 6 Nov): the Mentor answers in the language the learner writes in. Applied
  // before the claim so a retry of the same message resolves to the same language.
  const lang = effectiveAnswerLang(parsed.request.message, parsed.request.lang);
  let request = lang === parsed.request.lang ? parsed.request : { ...parsed.request, lang };
  if (telegram) return errorResponse(mentorError("invalid_input"));
  // assistant-1225 M3: also when long German terms outweigh the Arabic letters. Never before the answer.
  if (request.lang !== "ar" && request.answered !== false && effectiveAnswerLang(request.message, request.lang, { ignoreTerms: true }) === "ar") {
    try { if (await d.answerFixesOn?.(userId)) request = { ...request, lang: "ar" }; } catch { /* today's language */ }
  }
  if (request.question_id !== undefined && !paidAccess) {
    try {
      if (!(await d.canReadQuestion(userId, request.question_id))) return errorResponse(mentorError("invalid_input", { reason: "question_access" }));
    } catch {
      return errorResponse(mentorError("reserve_failed"));
    }
  }

  const fixesOn = async () => { try { return (await d.answerFixesOn?.(userId)) === true; } catch { return false; /* today's answers */ } };
  // assistant-1225: "are you a person" and nothing else, as the first message. No model call, nothing reserved, nothing
  // charged, so no other limit counts it: it has its own, asked before anything is written.
  const who = request.conversation_id ? null : whoReply(request.message);
  const whoOn = who !== null && (await fixesOn());
  if (whoOn) {
    const gate = checkRateLimit({ key: rateKey("mentor-who", userId), limit: 5, windowMs: 60_000 });
    if (!gate.allowed) return errorResponse(mentorError("rate_limited", { limit: "minute", credits_deducted: false, retry_after_seconds: gate.retryAfterSec }));
  }

  const now = d.clock.now();
  let requestId: string;
  try {
    const claim = await d.requests.claim(userId, request, d.newRequestId());
    if (!claim.claimed) {
      if (claim.result.status === "complete" && claim.result.final) return new Response(sseFrame(claim.result.final), { headers: { ...SSE_HEADERS } });
      if (claim.result.status === "in_progress") return new Response(sseFrame({ type: "in_progress", client_request_id: request.client_request_id }), { headers: { ...SSE_HEADERS } });
      return errorResponse(mentorError(claim.result.error ?? "upstream_error"));
    }
    requestId = claim.requestId;
  } catch {
    return errorResponse(mentorError("reserve_failed"));
  }
  // a-chat-credits: model and message cap of this message, decided here once; everything below reads `config`.
  const config = await messageConfig(d, auth);
  const startedMs = Date.now();
  const recordedSettles = new Set<number>();
  const stats = { calls: 0, retries: 0, chargedMicro: 0, houseMicro: 0, coldCache: false };
  const record = async (final: MentorFinalEvent | null, error?: import("@/lib/mentor/contract").MentorErrorCode) => {
    try {
      await d.recordTurn(makeTurnRow({ requestId, userId, request, startedAt: now, final, error, latencyMs: Date.now() - startedMs, ...stats }));
    } catch {
      d.alert("mentor outcome write failed", { route: "/api/mentor/chat", userId, requestId });
    }
  };
  const finish = async (final: MentorFinalEvent | import("@/lib/mentor/contract").MentorErrorCode) => {
    try { await d.requests.finish(userId, requestId, final); }
    catch { d.alert("mentor result write failed", { route: "/api/mentor/chat", userId, requestId }); }
  };
  const blocked = async (e: MentorHttpError) => {
    await record(null, e.body.error);
    await finish(e.body.error);
    return errorResponse(e);
  };

  const fixes = who ? whoOn : await fixesOn();
  const reply = whoOn ? who : null;
  if (reply) {
    const { conversationId } = await d.conversations.resolve(userId, undefined);
    let availableMicro = 0;
    try { availableMicro = (await d.services()?.wallet.balance(userId))?.availableMicro ?? 0; } catch { /* the balance is asked again by the page */ }
    const final: MentorFinalEvent = {
      type: "final", request_id: requestId, result: "answer", charged: false, credits_used: 0, conversation_id: conversationId,
      answer_blocks: [{ text: reply.text, fact_ids: [] }], citations: [], retries: 0,
      credits_left: creditsExactFromMicro(availableMicro), messages_left_estimate: messagesLeft(config, availableMicro, null),
    };
    const saved = await d.conversations.append({ conversationId, userId, requestId, lang: reply.lang, mode: request.mode, userText: request.message, assistantText: reply.text, factIds: [] }).catch(() => false);
    if (!saved) d.alert("mentor history write failed", { route: "/api/mentor/chat", userId, requestId });
    await record(final);
    await finish(final);
    return new Response(sseFrame(final), { headers: { ...SSE_HEADERS } });
  }

  // 6. global breaker
  const resting = await checkMentorBreaker(d.rpc, d.config, now);
  if (resting) return blocked(resting);

  // 7. wallet, history, admission
  const services = d.services();
  if (!services) {
    d.alert("mentor services not wired (resolveMentorServices returned null)", { route: "/api/mentor/chat", userId });
    return blocked(mentorError("reserve_failed"));
  }
  // House-funded grants (included, trial, tastes, gifts): allowlisted accounts,
  // and scope-admitted ones while MENTOR_HOUSE_GRANTS_SCOPE=signed_in.
  try {
    if (houseGrantsAllowed(d.freeCredits?.houseGrantsScope, admission.via)) await services.wallet.ensureIncludedGrants(userId, now);
    // a-pricing-v2: a scope-admitted Guarantee Ticket holder still gets the ticket's included credits.
    else if (ticketOnlyHouseGrants(d.freeCredits?.houseGrantsScope, admission.via)) await services.wallet.ensureIncludedGrants(userId, now, { onlyTiers: TICKET_HOUSE_GRANT_TIERS });
  } catch (err) {
    d.alert(`ensureIncludedGrants failed: ${String((err as Error)?.message ?? err)}`, { route: "/api/mentor/chat", userId });
    return blocked(mentorError("reserve_failed"));
  }
  // 6b. workspace spend meter: at 95 % of the Anthropic workspace limit only
  // paid callers continue: paidAccess (isPaidAccess, the app-wide definition,
  // which includes the card trial and granted Pro) or a live lot the learner
  // paid for (whop_payment, pro_included, unknown_included). Everyone else
  // (free taste, beta grant, gifts, a trial taste without Pro) rests like the breaker.
  // a-seed-seats: while seats are on, a Pro caller whose access comes only from
  // a seed seat (no payment) and who holds no paid lot rests the same way.
  // Decided by the access source, never by lot kinds: real payers never stop.
  const seatFunded = auth.seatFunded;
  if (d.spendMeter && (!paidAccess || (d.freeCredits?.seatsEnabled === true && seatFunded !== undefined))) {
    let state: string = "unknown";
    try {
      state = (await d.spendMeter()).state;
    } catch {
      state = "unknown";
    }
    if (state === "soft_stop") {
      let paidLot = false;
      try {
        paidLot = hasPaidMentorFunding((await services.wallet.balance(userId)).lots, now.getTime());
      } catch {
        return blocked(mentorError("reserve_failed"));
      }
      if (!paidLot) {
        if (!paidAccess) return blocked(mentorError("global_cap"));
        // An unreadable answer continues, as for every other paid caller.
        if (seatFunded && (await seatFunded().catch(() => false))) return blocked(mentorError("global_cap"));
      }
    }
  }
  // The free taste funds facts mode only ([name] pick MUX-20 A). Any other
  // credit lot lifts the restriction.
  if (request.mode !== "facts") {
    try {
      if (onlyFreeTasteFunds((await services.wallet.balance(userId)).lots, now.getTime())) {
        return blocked(mentorError("credits_required", { reason: "facts_only" }));
      }
    } catch {
      return blocked(mentorError("reserve_failed"));
    }
  }
  let conversation: Awaited<ReturnType<ConversationStore["resolve"]>>;
  try {
    conversation = await d.conversations.resolve(userId, request.conversation_id);
  } catch {
    return blocked(mentorError("reserve_failed"));
  }

  // Second net of a-crisis-reply-1225: the model understood words our list does not know and named the crisis
  // line. The learner then gets the fixed text, put in on the way out, after every check that could cut it.
  const crisisNet: { blocks: MentorFinalEvent["answer_blocks"] | null } = { blocks: null };
  const brain = fixes ? withAnswerFixes(services.brain) : services.brain;
  const deps: MentorDeps = {
    meter: (() => {
      const meter = d.meterFor(userId, config.messageCapMicro);
      const book = meter.settleMessage;
      return {
        ...meter,
        async reserve(...args: Parameters<Meter["reserve"]>) {
          const r = await meter.reserve(...args);
          if (r.ok && !r.duplicate) stats.calls++;
          return r;
        },
        async settle(...args: Parameters<Meter["settle"]>) {
          const r = await meter.settle(...args);
          if (r.ok && r.billedTo && !recordedSettles.has(args[1])) {
            recordedSettles.add(args[1]);
            if (r.billedTo === "user") stats.chargedMicro += r.chargedMicro ?? 0;
            else stats.houseMicro += r.chargedMicro ?? 0;
            if ((args[3].cache_read_input_tokens ?? 0) === 0) stats.coldCache = true;
          }
          return r;
        },
        ...(book ? { async settleMessage(...args: Parameters<typeof book>) {
          const r = await book(...args);
          if (r.ok) {
            // The whole message in one booking: a repeated reply names the same split, so it is set, not added.
            stats.chargedMicro = r.userMicro ?? 0;
            stats.houseMicro = r.houseMicro ?? 0;
            if (args[1].some((c) => (c.usage.cache_read_input_tokens ?? 0) === 0)) stats.coldCache = true;
          }
          return r;
        } } : {}),
      };
    })(),
    brain: {
      tools: brain.tools,
      buildSystem: (ctx) => brain.buildSystem(ctx),
      runTool: (name, toolInput, ctx) => brain.runTool(name, toolInput, ctx),
      validate: (answer, facts, retrievedIds) => {
        crisisNet.blocks ??= crisisBlocksFor(request.message, answer, request.lang);
        const checked = brain.validate(answer, facts, retrievedIds);
        // replaced: the house pays for this turn. No rejected value: no second model call either.
        return crisisNet.blocks ? { blocks: crisisNet.blocks, citations: [], replaced: true, rejected: [] } : checked;
      },
      ...(brain.resolveFact ? { resolveFact: (id: string) => brain.resolveFact!(id) } : {}),
    },
    facts: services.facts,
    callClaude: d.callClaude,
    clock: d.clock,
    wallet: services.wallet,
    house: d.house,
    config,
  };
  // a-mentor-better-1106: flag off, no read happens and the input is today's. The context is built before
  // admission on purpose: the first credit hold is reused only when the turn's first ceiling equals the
  // admission ceiling (reserve cache below), so the prompt must be final here.
  let v2: MentorTurnInput["v2"];
  if (d.config.v2Enabled === true) {
    const base: NonNullable<MentorTurnInput["v2"]> = { learner: null, moment: "open", depth: request.depth === "deep" ? "deep" : "short" };
    try {
      v2 = d.v2Context ? await d.v2Context(userId, request, now) : base;
    } catch {
      v2 = base;
    }
  }
  const input: MentorTurnInput = {
    requestId,
    userId,
    conversationId: conversation.conversationId,
    request,
    history: conversation.history,
    paidAccess,
    ...(v2 ? { v2 } : {}),
  };

  const admit = await admitTurn(deps, input);
  if (!admit.ok) {
    // MUX-23: the 402 names the same bar /usage shows, with the balance it was compared to.
    const numbers = admit.error === "credits_exhausted" && admit.admitMinMicro !== undefined && admit.availableMicro !== undefined
      ? { admit_min_credits: creditsExactFromMicro(admit.admitMinMicro), credits_left: creditsExactFromMicro(admit.availableMicro) }
      : {};
    return blocked(mentorError(admit.error, numbers));
  }

  // Only admitted, successfully reserved messages enter the rate counters.
  // Cache the first reserve for the loop; its internal admission already passed.
  const firstReserve = await deps.meter.reserve(requestId, 0, admit.ceilingMicro);
  if (!firstReserve.ok || firstReserve.duplicate) {
    if (firstReserve.reason !== "insufficient") return blocked(mentorError("reserve_failed"));
    // A balance that moved between admission and reserve: the same bar (MUX-23). Under the paid rule the
    // balance is the one the hold met (a second message at the same moment), so the text never says "5 needed, you have 5".
    const left = config.messageCapMicro !== undefined ? firstReserve.remainingMicro ?? admit.availableMicro : admit.availableMicro;
    return blocked(mentorError("credits_exhausted", { admit_min_credits: creditsExactFromMicro(messageBarMicro(config, admit.ceilingMicro)), credits_left: creditsExactFromMicro(left) }));
  }
  // G0 (d): a scope-admitted account over its monthly house cost gets a smaller daily limit.
  let rateConfig = d.config;
  // With every free credit hook off nothing extra is read (a deploy changes nothing).
  if (d.freeCredits && d.houseCostThisMonth && admission.via === "scope" && houseCapConsidered(d.freeCredits)) {
    try {
      const lots = (await services.wallet.balance(userId)).lots;
      if (houseCapApplies(admission.via, d.freeCredits, lots, now.getTime())) {
        const cap = houseCapDecision({ lots, nowMs: now.getTime(), houseCostMicro: await d.houseCostThisMonth(userId, now), ratePerDay: d.config.ratePerDay, fc: d.freeCredits });
        if (cap.state === "blocked") {
          // Free-only account over its monthly house cost: no new message until the next UTC month.
          await deps.meter.release(requestId, 0);
          const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
          return blocked(mentorError("rate_limited", { limit: "month", credits_deducted: false, retry_after_seconds: Math.max(1, Math.ceil((next - now.getTime()) / 1000)) }));
        }
        if (cap.state === "halved") rateConfig = { ...d.config, ratePerDay: cap.ratePerDay };
      }
    } catch {
      await deps.meter.release(requestId, 0);
      return blocked(mentorError("reserve_failed"));
    }
  }
  const limited = await takeMentorAttempt(d.rpc, rateConfig, userId, now, requestId);
  if (limited) {
    await deps.meter.release(requestId, 0);
    return blocked(limited);
  }
  const realReserve = deps.meter.reserve.bind(deps.meter);
  let initialHold = true;
  deps.meter.reserve = async (id, index, ceiling) => {
    if (initialHold && id === requestId && index === 0 && ceiling === admit.ceilingMicro) {
      initialHold = false;
      return firstReserve;
    }
    return realReserve(id, index, ceiling);
  };
  input.admitted = true;

  // 8. stream
  const encoder = new TextEncoder();
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  let open = true;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel() {
      open = false; // client went away; the turn keeps running and settling
    },
  });
  const emit = (ev: MentorSseEvent): void => {
    if (!open || !controller) return;
    try {
      controller.enqueue(encoder.encode(sseFrame(ev)));
    } catch {
      open = false;
    }
  };

  const heartbeat = setInterval(() => emit({ type: "heartbeat" }), 10_000);
  const task = (async () => {
    let final: MentorFinalEvent | null = null;
    let error: import("@/lib/mentor/contract").MentorErrorCode | undefined;
    try {
      for await (const raw of d.runTurn(deps, input)) {
        const ev = !fixes ? raw : raw.type === "delta" ? { ...raw, text: fixedLine(raw.text, request.lang) } : raw.type === "final" ? { ...raw, answer_blocks: fixedBlocks(raw.answer_blocks, request.lang) } : raw;
        if (ev.type === "final") final = { ...ev, request_id: requestId, ...(request.question_id ? { question_id: request.question_id } : {}) };
        else if (ev.type === "error") { error = ev.error; stats.retries = ev.retries ?? 0; }
        else if (!(crisisNet.blocks && ev.type === "delta")) emit(ev);
      }
    } catch (err) {
      d.alert(`mentor turn threw: ${String((err as Error)?.message ?? err)}`, { route: "/api/mentor/chat", userId, requestId: input.requestId });
      error = "upstream_error";
    }
    if (crisisNet.blocks) {
      final = {
        type: "final", request_id: requestId, result: "answer", conversation_id: input.conversationId, answer_blocks: crisisNet.blocks, citations: [], retries: final?.retries ?? 0,
        charged: final?.charged ?? stats.chargedMicro > 0, ...(final?.credits_used !== undefined ? { credits_used: final.credits_used } : {}),
        credits_left: final?.credits_left ?? 0, messages_left_estimate: final?.messages_left_estimate ?? 0,
      };
      error = undefined;
    }
    if (final && final.result !== "notice") {
      const factIds = [...new Set(final.answer_blocks.flatMap((b) => b.fact_ids))];
      const saved = await d.conversations.append({
        conversationId: input.conversationId,
        userId,
        requestId: input.requestId,
        lang: request.lang,
        mode: request.mode,
        userText: request.message,
        assistantText: final.answer_blocks.map((b) => b.text).join("\n\n"),
        factIds,
        refused: final.refused,
      }).catch(() => false);
      if (!saved) d.alert("mentor history write failed", { route: "/api/mentor/chat", userId, requestId: input.requestId });
    }
    if (final && d.recordReview) await d.recordReview({ requestId, userId, request, final }).catch(() => d.alert("mentor review snapshot write failed", { requestId }));
    if (initialHold) await deps.meter.release(requestId, 0);
    clearInterval(heartbeat);
    stats.retries = final?.retries ?? stats.retries;
    await record(final, error);
    await finish(final ?? error ?? "upstream_error");
    // turn.ts books a turn without a final to the house. Say so only when no
    // settle of this request was booked to the learner (a throw after the
    // final flush could follow a learner debit).
    emit(final ?? { type: "error", error: error ?? "upstream_error", ...(stats.chargedMicro === 0 ? { credits_deducted: false as const } : {}) });
    if (open && controller) {
      try { (controller as ReadableStreamDefaultController<Uint8Array>).close(); } catch { /* closed */ }
    }
  })();
  d.background(task);

  return new Response(stream, { status: 200, headers: { ...SSE_HEADERS } });
}

/** a-chat-credits: the config of this one message. Never throws; an unreadable answer keeps today's model and rule. */
function messageConfig(d: ChatHandlerDeps, auth: Extract<MentorAuth, { ok: true }>): Promise<MentorConfig> {
  return configForMessage(d.config, auth, (err) => d.alert(`mentor paid rule not decided: ${String((err as Error)?.message ?? err)}`, { route: "/api/mentor/chat", userId: auth.userId }));
}

/** The fixed crisis reply. No model call, nothing reserved, nothing charged. A slow read is dropped, every write runs after the reply. */
async function crisisResponse(d: ChatHandlerDeps, auth: Extract<MentorAuth, { ok: true }>, request: MentorChatRequest, reply: { lang: MentorLang; text: string }): Promise<Response> {
  const { userId } = auth;
  const startedAt = d.clock.now();
  const newId = d.newRequestId();
  const soon = async <T,>(read: () => Promise<T> | undefined): Promise<T | null> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return (await Promise.race([read(), new Promise<null>((r) => { timer = setTimeout(() => r(null), 1_500); })])) ?? null; }
    catch { return null; } finally { clearTimeout(timer); }
  };
  const [claim, thread, balance, config] = await Promise.all([
    soon(() => d.requests.claim(userId, request, newId)),
    soon(() => d.conversations.resolve(userId, request.conversation_id)),
    soon(() => d.services()?.wallet.balance(userId)),
    soon(() => messageConfig(d, auth)),
  ]);
  const claimed = claim?.claimed === true;
  const requestId = claim?.claimed ? claim.requestId : newId;
  const conversationId = thread?.conversationId ?? request.conversation_id ?? requestId;
  const availableMicro = balance?.availableMicro ?? 0;
  const final: MentorFinalEvent = {
    type: "final", request_id: requestId, result: "answer", charged: false, credits_used: 0, conversation_id: conversationId,
    answer_blocks: [{ text: reply.text, fact_ids: [] }], citations: [], retries: 0,
    credits_left: creditsExactFromMicro(availableMicro), messages_left_estimate: messagesLeft(config ?? d.config, availableMicro, null),
  };
  if (claimed) {
    const alert = (what: string) => d.alert(what, { route: "/api/mentor/chat", userId, requestId });
    d.background(Promise.all([
      d.conversations.append({ conversationId, userId, requestId, lang: reply.lang, mode: request.mode, userText: request.message, assistantText: reply.text, factIds: [] }).then((ok) => { if (!ok) alert("mentor history write failed"); }).catch(() => alert("mentor history write failed")),
      d.recordTurn(makeTurnRow({ requestId, userId, request, startedAt, final, latencyMs: Date.now() - startedAt.getTime(), calls: 0, retries: 0, chargedMicro: 0, houseMicro: 0, coldCache: false })).catch(() => alert("mentor outcome write failed")),
      d.requests.finish(userId, requestId, final).catch(() => alert("mentor result write failed")),
    ]));
  }
  return new Response(sseFrame(final), { headers: { ...SSE_HEADERS } });
}
