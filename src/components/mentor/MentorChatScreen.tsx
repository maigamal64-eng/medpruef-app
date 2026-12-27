"use client";

/**
 * The Mentor chat screen (/mentor and /mentor/chat render this same screen).
 *
 * Talks to the server only through the injected MentorApi (client.ts), so it
 * runs unchanged against fixtures until the real routes ship. It never shows
 * money: credits and "about N messages" only. Every server error code and
 * every usage state has copy (see view-model.ts and i18n-mentor.ts).
 */

import Link from "next/link";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { ArrowLeft, Brain, Plus, X } from "lucide-react";
import { EmptyState } from "@/components/ui";
import { mentorT, type MentorKey } from "@/lib/i18n-mentor";
import type { MentorLang, MentorMode, MentorUsageResponse, MentorPackageOffer, MentorChatRequest, MentorSseEvent } from "@/lib/mentor/contract";
import { effectiveAnswerLang } from "@/lib/mentor/answer-language";
import { loadMentorApi } from "./client";
import {
  INITIAL_CHAT_STATE,
  buildChatRequest,
  canSubmit,
  chatReducer,
  lastUserText,
  lastUserRequest,
} from "./chat-state";
import { AssistantBubble, UserBubble } from "./ChatMessage";
import Composer from "./Composer";
import CrisisLine from "./CrisisLine";
import MentorAvatar from "./MentorAvatar";
import CreditPill from "./CreditPill";
import { useCountdown } from "./ErrorNotice";
import MentorFrame, { useMentorSession } from "./MentorFrame";
import { creditBalanceText, defaultAnswerLang, isAnswerLang, restingUntilText, usageView, sanitizeOffers } from "./view-model";
import { createUsageLoader, readUsageCache, usageCacheKey, usageDurationBucket, usageStatusBucket, writeUsageCache, type UsageLoader } from "./usage-load";
import { recoverMentorTurn, type MentorApi } from "./api";
import PurchaseNotice from "./PurchaseNotice";
import QuestionContextCard, { choiceWasWrong } from "./QuestionContextCard";
import { r3T } from "./r3-copy";
import { countdownAnnouncement, dropSheetCache, parseChatCache, readSheetCache, threadState, writeSheetCache } from "./r3-session";
import { parseMentorEntry } from "./entry";
import MentorMoreSheet from "./MentorMoreSheet";
import StarterChips from "./StarterChips";
import { r4T } from "./r4-copy";
import { shellT } from "./r1-shell-copy";
import { trackMentor, trackMentorOnce } from "./telemetry";
import { terminalNoticeRetry } from "./r2-retry";
import { rememberMentorCreditHolder } from "./useMentorAvailability";
import { exhaustedState, lowCreditText, TURN_SILENCE_MS } from "./r1-shell-state";
import FirstRunCard, { ReferCreditsNote } from "./FirstRunCard";
import { mentorQuestionEntryV2 } from "@/lib/mentor/question-entry-flag";
import { buildMentorReturn, mentorReturnKey } from "./entries/return-href";
import TodayCard from "./TodayCard";
import { a39T } from "./a39-copy";
import { v2Copy } from "@/lib/mentor/v2/copy";
import ExplainCreditsPanel from "./ExplainCreditsPanel";
import { entryT } from "./entries/entry-copy";
import { aiHelpCopy } from "@/components/ai-help/ai-help-copy";
import { useAiHelp } from "@/lib/ai-help/useAiHelp";
import { actionHref } from "@/lib/mentor/actions";
import MentorStart from "./MentorStart";
import { startCopy, startEntry, startPhase, startSearch, type MentorStarter, type StarterQuestion } from "./mentor-start";
import { autoSendDecision, cachedSheetChoice, cachedSheetQuestion, explainPanelKind, isFlagOffFallback, mentorStorageKeys, questionTurnFields, sheetChoice, sheetStartsFresh, type ExplainSheetProps } from "./explain-sheet-state";

const ANSWER_LANG_KEY = "medpruef_mentor_answer_lang";
const PACKAGES_HREF = "/mentor/packages";

// stale: seeded from the last good balance (usage-load.ts), not yet confirmed by the server.
type UsageLoad = { status: "loading" } | { status: "ready"; usage: MentorUsageResponse; stale?: boolean } | { status: "disabled" } | { status: "signin" } | { status: "error" };
/** R3: idle, retrying after a failed attempt, or failed after the retries ran out. */
type UsageRefresh = "idle" | "retrying" | "failed";


let idCounter = 0;
function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
}

/**
 * `sheet` (a-explain-button-1214, SPEC R14): the explain sheet over a practice card runs this same
 * screen without the page frame, with its entry from the prop, a close button and the credits panel
 * for free learners. Without it: today's page, unchanged.
 */
export default function MentorChatScreen({ sheet }: { sheet?: ExplainSheetProps } = {}) {
  const session = useMentorSession();
  // assistant-1225 (row `mentor_start_v3`): the start page. Off = today's empty state, unchanged.
  const help = useAiHelp();
  const startShown = useRef(false);
  const [ownQuestion, setOwnQuestion] = useState<StarterQuestion | null>(null);
  /** The page looks for the learner's last conversation, which would take the place of the start page. */
  const [restoring, setRestoring] = useState(false);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  // assistant-1225: the choice whose prepared question went out. Beside the messages, so that no new chat in the
  // sheet and no deleted history makes the next opening send it again.
  const [asked, setAsked] = useState<string | null>(null);
  const lang = session.uiLang;

  const [newChatKey, setNewChatKey] = useState(0);
  const [chat, dispatch] = useReducer(chatReducer, INITIAL_CHAT_STATE);
  const chatRef = useRef(chat);
  chatRef.current = chat;

  const [usage, setUsage] = useState<UsageLoad>({ status: "loading" });
  const [usageRefresh, setUsageRefresh] = useState<UsageRefresh>("idle");
  const usageLoader = useRef<UsageLoader | null>(null);
  const [draft, setDraft] = useState("");
  const draftRef = useRef(draft);
  draftRef.current = draft;
  /** The last failed turn left the learner's own text in the field, so nothing was restored. */
  const keptOwn = useRef(false);
  const [focusKey, setFocusKey] = useState(0);
  const [questionId, setQuestionId] = useState<number | undefined>(undefined);
  const entryContext = useRef<ReturnType<typeof parseMentorEntry> | null>(null);
  const eraseEpoch = useRef(0);
  /** The learner emptied this chat: coming back to the tab does not bring the old one, as a reload does not. */
  const emptiedRef = useRef(false);
  const [answered, setAnswered] = useState(true);
  const [answeredWrong, setAnsweredWrong] = useState(false);
  const [mode, setMode] = useState<MentorMode>("facts");
  const [answerLang, setAnswerLang] = useState<MentorLang>("de");
  const [blockedUntil, setBlockedUntil] = useState<number | null>(null);
  const [limitKind, setLimitKind] = useState<"minute" | "day" | "month">("minute");
  const [storageReady, setStorageReady] = useState(false);
  const countdownRef = useRef(0);
  const [paused, setPaused] = useState(false);
  const [offers, setOffers] = useState<MentorPackageOffer[]>([]);
  const [dismissedInfo, setDismissedInfo] = useState<string[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const [jumpAnswer, setJumpAnswer] = useState<string | null>(null);
  const [filingUniversity, setFilingUniversity] = useState<"wien" | "graz" | "innsbruck" | undefined>();
  const abortRef = useRef<AbortController | null>(null);
  /** From the tap to the request: `busy` shows only after the next paint, and a second tap before it must not send too. */
  const startingRef = useRef(false);
  const activeRef = useRef<{ request: MentorChatRequest; api: MentorApi; ctrl: AbortController; lastEventAt: number; startedAt: number; probing: boolean; onEvent: (e: MentorSseEvent) => void } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const scrolledAnswer = useRef<string | null>(null);
  const spokenState = useRef("");
  const previousCredits = useRef<number | null>(null);
  const coolingRef = useRef(false);

  // One-time setup from the URL and storage.
  useEffect(() => {
    try {
      const dismissed: unknown = JSON.parse(sessionStorage.getItem("medpruef_mentor_info_dismissed") ?? "[]");
      if (Array.isArray(dismissed)) setDismissedInfo(dismissed.filter((x): x is string => typeof x === "string"));
    } catch { /* storage can be blocked */ }
    const context = sheetRef.current?.entry ?? parseMentorEntry(window.location.search);
    entryContext.current = context;
    setAnswered(context.answered);
    setQuestionId(context.questionId);
    setMode(context.mode);
    if (context.draft) setDraft(context.draft);
  }, []);

  useEffect(() => {
    if (!session.resolved || !session.userId) return;
    const key = `medpruef_mentor_${session.userId}`;
    const keys = mentorStorageKeys(session.userId, !!sheetRef.current);
    let cached: ReturnType<typeof parseChatCache> = null;
    let deliberateEmpty = false;
    let freshSheet = false;
    try {
      const raw = sheetRef.current ? readSheetCache(keys.chat, sheetRef.current.entry.questionId) : sessionStorage.getItem(keys.chat);
      cached = parseChatCache(raw);
      // R16: a pre-answer sheet never continues an earlier thread (it may have seen the key).
      const cachedChoice = cachedSheetChoice(cached);
      freshSheet = !!sheetRef.current && sheetStartsFresh({ moment: sheetRef.current.moment, questionId: sheetRef.current.entry.questionId, cachedLastQuestionId: cachedSheetQuestion(cached), choice: sheetChoice(sheetRef.current.entry.selectedOptionText), cachedChoice });
      if (freshSheet) cached = null;
      else if (sheetRef.current) setAsked(cachedChoice ?? null);
      deliberateEmpty = !!cached && cached.messages.length === 0;
      if (cached) dispatch({type:"restore",state:cached});
      setDraft(entryContext.current?.draft || (keys.draft ? sessionStorage.getItem(keys.draft) : null) || "");
      const limit = JSON.parse(sessionStorage.getItem(`${key}_limit`) ?? "null");
      if (limit && Number.isFinite(limit.until) && limit.until > Date.now()) { setBlockedUntil(limit.until); setLimitKind(limit.kind === "day" || limit.kind === "month" ? limit.kind : "minute"); countdownRef.current = Math.ceil((limit.until-Date.now())/1000); }
    } catch { /* storage is optional */ }
    setStorageReady(true);
    let cancelled = false;
    let restoreTimer: ReturnType<typeof setTimeout> | undefined;
    const restore = async () => {
      const epoch = eraseEpoch.current;
      if (chatRef.current.busy || deliberateEmpty || (emptiedRef.current && chatRef.current.messages.length === 0)) return;
      const api = await loadMentorApi();
      // The sheet asks for the answer it was closed on by its own message, also before the cached thread is painted.
      const state = sheetRef.current && cached && chatRef.current.messages.length === 0 ? cached : chatRef.current;
      const pending = state.messages.at(-1);
      const request = lastUserRequest(state) ?? (cached ? lastUserRequest(cached) : undefined);
      if (pending?.role === "assistant" && pending.status === "error" && request) {
        const result = await api.result(request.client_request_id);
        if (cancelled || chatRef.current.busy || epoch !== eraseEpoch.current) return;
        if (result.ok && result.status === "in_progress") {
          if (Date.now() - (pending.startedAt ?? Date.now()) < 55_000) { clearTimeout(restoreTimer); restoreTimer = setTimeout(() => void restore(),2_500); }
          return;
        }
        if (result.ok && result.status === "complete" && result.final) {
          const final = result.final;
          dispatch({type:"restore",state:{...state,busy:false,conversationId:final.conversation_id,credits:{left:final.credits_left,estimate:final.messages_left_estimate},messages:state.messages.map(m => m.id === pending.id && m.role === "assistant" ? {...m,status:"done",final,error:undefined} : m)}});
          if (final.result !== "notice" && !final.refused) setDraft(current => current.trim() === request.message ? "" : current);
          return;
        }
        if (!result.ok) return;
      }
      // A sheet with no conversation yet has nothing to restore: the latest one is about another question.
      if (sheetRef.current && !(state.conversationId ?? cached?.conversationId)) return;
      const history = await api.history?.(state.conversationId ?? cached?.conversationId);
      if (!cancelled && epoch === eraseEpoch.current && !chatRef.current.busy && history?.ok && history.thread.messages.length) dispatch({type:"restore",state:threadState(history.thread)});
    };
    setRestoring(!deliberateEmpty);
    void restore().finally(() => { if (!cancelled) setRestoring(false); });
    const visible = () => { if (document.visibilityState === "visible") void restore(); };
    document.addEventListener("visibilitychange", visible);
    return () => { cancelled = true; clearTimeout(restoreTimer); document.removeEventListener("visibilitychange",visible); };
  }, [session.resolved, session.userId]);
  useEffect(() => {
    if (!storageReady || !session.userId) return;
    const key = `medpruef_mentor_${session.userId}`;
    const keys = mentorStorageKeys(session.userId, !!sheetRef.current);
    try {
      const state = {...chat,messages:chat.messages.slice(-60)};
      if (sheetRef.current) writeSheetCache(keys.chat, sheetRef.current.entry.questionId, JSON.stringify({...state,sheetQuestionId:sheetRef.current.entry.questionId,sheetAsked:asked}));
      else sessionStorage.setItem(keys.chat, JSON.stringify(state));
      if (keys.draft) sessionStorage.setItem(keys.draft, draft);
      sessionStorage.setItem(`${key}_limit`, JSON.stringify({until:blockedUntil,kind:limitKind}));
    } catch { /* storage is optional */ }
  }, [chat,asked,draft,blockedUntil,limitKind,storageReady,session.userId]);

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(ANSWER_LANG_KEY);
    } catch {
      /* storage can be blocked */
    }
    setAnswerLang(isAnswerLang(stored) ? stored : defaultAnswerLang(lang));
    // Re-evaluated only when the UI language changes and nothing is stored.
  }, [lang]);

  const changeAnswerLang = (l: MentorLang) => {
    setAnswerLang(l);
    try {
      localStorage.setItem(ANSWER_LANG_KEY, l);
    } catch {
      /* ignore */
    }
  };

  // R3 (a-mentor-reliability): one loader per signed-in learner. It dedupes
  // overlapping loads, retries with backoff and never downgrades a shown
  // balance to an error; the last good balance seeds the next mount.
  useEffect(() => {
    if (!session.resolved || !session.userId) return;
    const userId = session.userId;
    // A user switch in the same page never keeps the previous learner's balance.
    setUsage({ status: "loading" }); setUsageRefresh("idle"); setPaused(false); setOffers([]);
    let failedEpisode = false;
    let storage: Storage | null = null;
    try { storage = sessionStorage; } catch { /* storage can be blocked */ }
    const seed = readUsageCache(storage, userId, Date.now());
    if (seed) { setUsage({ status: "ready", usage: seed.usage, stale: true }); setPaused(seed.usage.state === "resting"); }
    const loader = createUsageLoader({
      load: async (signal) => (await loadMentorApi()).usage(signal),
      onResult: (r, info) => {
        if (r.ok) {
          writeUsageCache(storage, userId, r.usage, Date.now());
          if (r.usage.sources.some((source) => source !== "none") || ["exhausted", "resting"].includes(r.usage.state)) rememberMentorCreditHolder(userId);
          setUsage({ status: "ready", usage: r.usage }); setPaused(r.usage.state === "resting"); setUsageRefresh("idle"); failedEpisode = false;
          if ((r.usage.state === "exhausted" || r.usage.state === "none") && r.usage.can_buy) {
            void loadMentorApi().then((api) => api.packages()).then((packages) => { if (packages.ok && usageLoader.current === loader) setOffers(sanitizeOffers(packages.packages)); });
          }
          return;
        }
        if (r.error === "mentor_disabled") { setUsage({ status: "disabled" }); setUsageRefresh("idle"); return; }
        if (r.error === "unauthenticated") { setUsage({ status: "signin" }); setUsageRefresh("idle"); return; }
        // A background re-check during a failure episode keeps the strip in place.
        if (!info.final) { setUsageRefresh((prev) => (prev === "failed" ? prev : "retrying")); return; }
        setUsageRefresh("failed");
        setUsage((prev) => (prev.status === "ready" ? prev : { status: "error" }));
        // R8: one text-free event per failure episode (the server may well have answered 200).
        if (failedEpisode) return;
        failedEpisode = true;
        trackMentor("mentor_usage_failed", { error: r.error, http: usageStatusBucket(r.status), duration: usageDurationBucket(info.durationMs), attempts: String(info.attempt + 1) });
      },
    });
    usageLoader.current = loader;
    void loader.run();
    const interval = setInterval(() => void loader.run({ tick: true }), 60_000);
    const visible = () => { if (document.visibilityState === "visible") void loader.run(); };
    const online = () => void loader.run();
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", online);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", online);
      loader.dispose();
      if (usageLoader.current === loader) usageLoader.current = null;
    };
  }, [session.resolved, session.userId]);

  /** After a turn the balance changed: join a running load and run once more. */
  const loadUsage = useCallback(() => { void usageLoader.current?.run({ again: true }); }, []);
  const retryUsage = useCallback(() => {
    setUsageRefresh("retrying");
    // Nothing known yet: back to loading (ellipsis pill, "Credits werden geladen" on Send).
    setUsage((prev) => (prev.status === "error" ? { status: "loading" } : prev));
    void usageLoader.current?.retryNow();
  }, []);

  useEffect(() => {
    // A seeded (stale) balance never fires funnel events; the confirmed one does.
    if (usage.status !== "ready" || usage.stale) return;
    const data = {entry: "mentor", lang: answerLang, mode, plan_source: usage.usage.sources.length > 1 ? "mixed" : usage.usage.sources[0] ?? "none"};
    trackMentorOnce(session.userId, "mentor_entry_shown", "mentor", data);
    if (usage.usage.state === "resting") trackMentorOnce(session.userId, "mentor_resting_view", "mentor", data);
    if (["none", "low", "exhausted"].includes(usage.usage.state)) trackMentorOnce(session.userId, "mentor_paywall_hit", usage.usage.state, {...data,reason: usage.usage.state});
    if (usage.usage.state === "exhausted") trackMentorOnce(session.userId, "mentor_credits_exhausted", "usage", {...data,source:"usage"});
  }, [usage, session.userId, answerLang, mode]);

  useEffect(() => () => abortRef.current?.abort(), []);

  // Learner messages and dots stick to the end. A finished answer starts at its
  // first sentence and never takes keyboard focus from the composer.
  useEffect(() => {
    const el = scrollRef.current;
    const last = chat.messages.at(-1);
    if (!el || !last) return;
    if (last.role === "assistant" && last.status === "done" && scrolledAnswer.current !== last.id) {
      scrolledAnswer.current = last.id;
      const answer = document.getElementById(`mentor-message-${last.id}`);
      if (answer) {
        // Scroll the thread only: scrollIntoView also moved the document (a-mentor-mobile-2 shell-5).
        const top = el.scrollTop + answer.getBoundingClientRect().top - el.getBoundingClientRect().top;
        el.scrollTo({ top, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        // Never while the thread holds the crisis reply: on small phones the button lay on 112 or 144.
        setJumpAnswer(answer.offsetHeight > el.clientHeight && !el.querySelector("[data-crisis-reply]") ? last.id : null);
      }
      stickRef.current = false;
    } else if (last.role === "assistant" && last.status === "streaming" && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [chat.messages]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (el) stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const view = useMemo(() => (usage.status === "ready" ? usageView(usage.usage, lang) : null), [usage, lang]);
  // a-mentor-better-1106: MENTOR_V2_ENABLED, read from /usage so track-A switches it without a rebuild.
  const v2 = usage.status === "ready" && usage.usage.v2 === true;
  const canBuy = usage.status === "ready" && usage.usage.can_buy && usage.usage.state !== "resting" && !paused;
  // a-free-credit-hooks point 6: a learner on free credits only sees packages once the balance runs low.
  const freeAndPlenty = usage.status === "ready" && usage.usage.free_credits_only === true && usage.usage.state === "ok";
  const packagesHref = canBuy ? `${PACKAGES_HREF}?from=402#topup` : null;
  // The pill only: a 402 card in the thread always keeps its packages link.
  const pillPackagesHref = freeAndPlenty ? null : packagesHref;

  // R3: the pill keeps the last balance with a refresh mark while a re-check runs;
  // once the retries ran out the mark goes and the strip below the header says so.
  const usageFailed = usageRefresh === "failed" && (usage.status === "ready" || usage.status === "error");
  const pillRefreshing = usage.status === "ready" && usageRefresh !== "failed" && (!!usage.stale || usageRefresh === "retrying");
  const seedCredits = chat.credits && Number.isFinite(chat.credits.left) ? creditBalanceText(chat.credits.left, lang) : null;

  const waitSeconds = useCountdown(blockedUntil);
  const cooling = blockedUntil !== null && waitSeconds > 0;
  // a-mentor-mobile-2 shell-2: while usage loads (or failed to load) the learner can
  // already type; only sending waits, because the mode list and the free-taste rule
  // depend on usage. Every other state below stays read-only.
  const blocked = cooling || paused || view?.canChat === false || (usage.status !== "ready" && usage.status !== "loading" && usage.status !== "error");
  const sendDisabled = usage.status !== "ready";
  // Who cannot write can still call. Once shown it stays, so a link never moves away under a finger when a wait ends.
  const locked = blocked || usage.status === "error";
  const [crisisLine, setCrisisLine] = useState(false);
  useEffect(() => { if (locked) setCrisisLine(true); }, [locked]);
  const exhausted = usage.status === "ready" && usage.usage.state === "exhausted" ? exhaustedState(usage.usage, offers, lang) : null;
  const firstRun = usage.status === "ready" && usage.usage.state === "none";
  // MUX-99: the breaker reset date, on its own line (the 44px phone composer clips a longer placeholder).
  const restingLine = paused ? restingUntilText(usage.status === "ready" ? usage.usage : null, lang) : null;
  const blockedReason = cooling ? r3T(limitKind, lang, { s: waitSeconds }) : paused ? shellT("rest", lang) : exhausted?.composerReason ?? (firstRun ? a39T("composer_none", lang) : usage.status === "error" ? mentorT("credits_load_failed", lang) : mentorT("credits_loading", lang));
  const blockedActionHref = exhausted && canBuy ? exhausted.href : firstRun ? PACKAGES_HREF : null;
  const infoKind = view?.tone === "low" ? "low" : usage.status === "ready" && usage.usage.sources.includes("trial") && view?.expiryText ? "trial" : null;
  const infoText = view?.trialNoticeText ?? (usage.status === "ready" && infoKind === "low" ? lowCreditText(usage.usage, lang) : view?.expiryText ?? "");
  const dismissInfo = () => {
    if (!infoKind) return;
    const next = [...dismissedInfo, infoKind];
    setDismissedInfo(next);
    try { sessionStorage.setItem("medpruef_mentor_info_dismissed", JSON.stringify(next)); } catch { /* session storage can be blocked */ }
  };

  useEffect(() => {
    const last = chat.messages.at(-1);
    const state = cooling ? "cooling" : paused ? "resting" : last?.role === "assistant" ? `${last.id}:${last.status}:${last.phase ?? (last.inProgress ? "waiting" : "sent")}` : "idle";
    if (state !== spokenState.current) {
      spokenState.current = state;
      if (cooling) setAnnouncement(r3T(limitKind, lang, { s: waitSeconds }));
      else if (paused) setAnnouncement(shellT("rest", lang));
      else if (coolingRef.current) setAnnouncement(shellT("resumed", lang));
      else if (last?.role === "assistant") {
        if (last.status === "streaming") setAnnouncement(last.phase ? (lang === "de" ? last.phase === "checking_sources" ? "Der Mentor prüft die offiziellen Quellen" : "Antwort wird verfasst" : last.phase === "checking_sources" ? "The mentor is checking the official sources" : "Writing the answer") : shellT(last.inProgress ? "waiting" : "thinking", lang));
        else if (last.status === "done" && last.final) setAnnouncement(`${shellT(last.final.refused ? "refused" : "complete", lang, { n: last.final.citations.length })} ${shellT("balance", lang, { n: Math.max(0, Math.floor(last.final.credits_left)) })}`);
        else if (last.status === "error" && !keptOwn.current) setAnnouncement(r3T("restored",lang));
      }
    }
    coolingRef.current = cooling;
  }, [chat.messages, cooling, paused, waitSeconds, lang, limitKind]);
  useEffect(() => {
    if (limitKind === "minute" && countdownAnnouncement(countdownRef.current,waitSeconds)) setAnnouncement(waitSeconds ? r3T("minute",lang,{s:waitSeconds}) : r3T("ready",lang));
    countdownRef.current = waitSeconds;
  }, [waitSeconds,limitKind,lang]);
  useEffect(() => {
    if (usage.status !== "ready") return;
    const credits = usage.usage.credits_left;
    if (previousCredits.current !== null && credits !== previousCredits.current && credits !== chat.credits?.left) setAnnouncement(shellT("balance", lang, { n: Math.max(0, Math.floor(credits)) }));
    previousCredits.current = credits;
  }, [usage, chat.credits, lang]);
  useEffect(() => {
    if (!announcement) return;
    const timer = setTimeout(() => setAnnouncement(""), 10_000);
    return () => clearTimeout(timer);
  }, [announcement]);

  /** A failed message comes back into the field, but never over what the learner wrote meanwhile. */
  const giveBack = useCallback((message: string) => {
    const own = draftRef.current.trim();
    keptOwn.current = own !== "" && own !== message;
    if (keptOwn.current) return;
    setDraft((current) => (current.trim() ? current : message));
    setFocusKey((k) => k + 1);
    setAnnouncement(r3T("restored", lang));
  }, [lang]);

  useEffect(() => {
    const probe = async (visible = false) => {
      const active = activeRef.current;
      if (active && Date.now()-active.startedAt >= 8_000) dispatch({type:"slow"});
      if (active && Date.now()-active.startedAt >= 55_000) { giveBack(active.request.message); dispatch({type:"fail",error:"upstream_error",reason:"answer_timeout"}); activeRef.current = null; abortRef.current = null; active.ctrl.abort(); return; }
      if (!active || active.probing || active.ctrl.signal.aborted || (!visible && Date.now() - active.lastEventAt < TURN_SILENCE_MS)) return;
      active.probing = true;
      const result = await active.api.result(active.request.client_request_id, active.ctrl.signal);
      if (activeRef.current !== active || active.ctrl.signal.aborted) return;
      active.probing = false;
      active.lastEventAt = Date.now();
      if (result.ok && result.status === "complete" && result.final) {
        active.onEvent(result.final);
        activeRef.current = null;
        abortRef.current = null;
        active.ctrl.abort();
        void loadUsage();
      } else if (result.ok && result.status === "in_progress") active.onEvent({ type: "in_progress", client_request_id: active.request.client_request_id });
      else if (result.ok) {
        dispatch({ type: "fail", error: result.error ?? "network" });
        activeRef.current = null; abortRef.current = null; active.ctrl.abort();
      }
    };
    const visible = () => { if (document.visibilityState === "visible") void probe(true); };
    document.addEventListener("visibilitychange", visible);
    const timer = setInterval(() => void probe(), 1_000);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", visible); };
  }, [loadUsage,giveBack]);

  const runTurn = useCallback(
    async (text: string, retry: boolean, universityOverride?: "wien" | "graz" | "innsbruck", provenNoticeRetry = false, explainAction?: "hint" | "solution", explainContext?: {questionId:number;hintCount:0|1|2;answered?:true}, v2Opts?: { mode?: MentorMode; depth?: "deep"; bankIds?: number[] }) => {
      if (startingRef.current || activeRef.current) return;
      startingRef.current = true;
      keptOwn.current = false;
      let api: MentorApi;
      // Nothing waits between this and activeRef below, which holds the lock until the turn ends in any way.
      try { api = await loadMentorApi(); } finally { startingRef.current = false; }
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      stickRef.current = true;
      // A retry is the same learner message, including its original language,
      // context and UUID. Changing the controls cannot turn it into a new charge.
      // a-ai-fix-1106: an Arabic message is answered in Arabic (the server applies the same rule);
      // the picker follows, so a short follow-up ("ok", "B?") stays in Arabic too.
      const sendLang = retry || provenNoticeRetry ? answerLang : effectiveAnswerLang(text, answerLang);
      if (sendLang !== answerLang) {
        setAnswerLang(sendLang);
        try {
          localStorage.setItem(ANSWER_LANG_KEY, sendLang);
        } catch {
          /* storage can be blocked */
        }
      }
      // R15: before answering, every explain turn of the sheet is a question turn (no chosen option, no outcome).
      const qTurn = questionTurnFields({ moment: sheetRef.current?.moment, mode: explainAction ? "explain" : v2Opts?.mode ?? mode, questionId: explainContext?.questionId ?? questionId, explainAction });
      const req = provenNoticeRetry ? terminalNoticeRetry(chatRef.current, crypto.randomUUID()) : retry ? lastUserRequest(chatRef.current) : buildChatRequest({
        text,
        conversationId: chatRef.current.conversationId,
        lang: sendLang,
        mode: explainAction ? "explain" : v2Opts?.mode ?? mode,
        questionId: explainContext?.questionId ?? questionId,
        ...(v2Opts?.depth ? { depth: v2Opts.depth, ...(v2Opts.bankIds?.length ? { bankIds: v2Opts.bankIds } : {}) } : {}),
        clientRequestId: crypto.randomUUID(),
        answered: explainContext?.answered ?? answered,
        entry: entryContext.current?.entry ?? "nav",
        selectedOptionText: entryContext.current?.selectedOptionText,
        filingUniversity: universityOverride ?? filingUniversity,
        ...(explainAction ? { answered: false, explainAction, hintCount: explainContext?.hintCount ?? 0 } : {}),
        ...(qTurn ?? {}),
      });
      if (!req) { abortRef.current = null; return; }
      if (!retry && !provenNoticeRetry) trackMentorOnce(session.userId, "mentor_first_message", sheetRef.current ? `explain:${sheetRef.current.moment}` : "mentor", { entry: questionId ? "question" : "mentor", lang: sendLang, mode: v2Opts?.mode ?? mode, ...(sheetRef.current ? { moment: sheetRef.current.moment } : {}) });
      if (retry) dispatch({ type: "retry", assistantId: nextId("a") });
      else dispatch({ type: "send", userId: nextId("u"), assistantId: nextId("a"), text, request: req });
      const onEvent = (event: MentorSseEvent) => {
        if (ctrl.signal.aborted || abortRef.current !== ctrl) return;
        if (activeRef.current?.ctrl === ctrl) activeRef.current.lastEventAt = Date.now();
        if (event.type === "final" || event.type === "error") {
          activeRef.current = null;
          if (event.type === "final" && event.result !== "notice" && !event.refused) setDraft(current => current.trim() === req.message ? "" : current);
          else giveBack(req.message);
        }
        if (event.type === "error" && (event.error === "ai_disabled" || event.error === "global_cap" || event.error === "mentor_resting")) setPaused(true);
        dispatch({ type: "event", event });
      };
      activeRef.current = { request: req, api, ctrl, lastEventAt: Date.now(), startedAt: Date.now(), probing: false, onEvent };
      const res = await api.chat(req, onEvent, ctrl.signal);
      if (ctrl.signal.aborted || abortRef.current !== ctrl) return;

      // A closed stream without a final may have settled on the server.
      // Read the original result before presenting a retry of that same UUID.
      if ((res.ok && !res.sawFinal && !res.sawError) || (!res.ok && res.error === "network")) {
        const recovered = await recoverMentorTurn(api, req.client_request_id, onEvent, ctrl.signal);
        if (recovered === "complete") { abortRef.current = null; void loadUsage(); return; }
        if (recovered === "aborted" || abortRef.current !== ctrl) return;
      }

      if (!res.ok && isFlagOffFallback(res) && req.explain_action === "question" && sheetRef.current?.onFallback) {
        // The flag went off while the sheet was open: today's entry takes over (SPEC section 4).
        abortRef.current = null; activeRef.current = null;
        sheetRef.current.onFallback();
        return;
      }
      if (!res.ok) {
        giveBack(req.message);
        if (res.error === "credits_required" || res.error === "credits_exhausted") { trackMentor("mentor_paywall_hit", {entry: "mentor", lang: answerLang, mode, reason: "402"}); trackMentor("mentor_credits_exhausted", {entry: "mentor", lang: answerLang, mode, source: "402"}); }
        if (res.error === "ai_disabled" || res.error === "global_cap" || res.error === "mentor_resting") setPaused(true);
        dispatch({ type: "fail", error: res.error, retryAfterSeconds: res.retryAfterSeconds, packagesUrl: res.packagesUrl, limit: res.limit, reason: res.reason, notCharged: res.notCharged, admitMinCredits: res.admitMinCredits, creditsLeft: res.creditsLeft });
        if (res.error === "rate_limited" && res.retryAfterSeconds) { setBlockedUntil(Date.now() + res.retryAfterSeconds * 1000); setLimitKind(res.limit ?? "minute"); countdownRef.current = res.retryAfterSeconds; }
      } else if (!ctrl.signal.aborted) {
        if (!res.sawFinal) giveBack(req.message);
        dispatch({ type: "end" });
      }
      abortRef.current = null; activeRef.current = null;
      // Balance changes with every turn (and after 402s): re-read it.
      void loadUsage();
    },
    [answerLang, mode, questionId, answered, filingUniversity, loadUsage, session.userId, giveBack],
  );

  const send = () => {
    if (!canSubmit(draft, chat.busy) || blocked || sendDisabled) return;
    const text = draft.trim();
    void runTurn(text, false);
  };

  const retry = () => {
    const text = lastUserText(chatRef.current);
    if (text && !chatRef.current.busy && !blocked && !sendDisabled) void runTurn(text, true);
  };

  // MUX-37 A: Hide never aborts the turn or frees the composer. The stream (or
  // the result recovery) keeps running; the answer lands collapsed with its
  // charged state. Focus returns to the textarea.
  const stop = () => {
    dispatch({ type: "stop" });
    setFocusKey((k) => k + 1);
  };

  /** Another topic: the question leaves the chat. With the start page it leaves the address too, or a reload brings it back. */
  const detachQuestion = () => {
    setQuestionId(undefined);
    setMode("facts");
    if (entryContext.current) entryContext.current.selectedOptionText = undefined;
    if (!help.start) return;
    entryContext.current = parseMentorEntry("");
    try { window.history.replaceState(null, "", window.location.pathname); } catch { /* a reload then opens the question again */ }
  };

  const newChat = () => {
    abortRef.current?.abort();
    activeRef.current = null;
    dispatch({ type: "reset" });
    setNewChatKey((value) => value + 1);
    setDraft("");
    setFilingUniversity(undefined);
    setJumpAnswer(null);
    emptiedRef.current = help.start || !!sheet?.autoSend;
    if (!help.start || sheet) return;
    // The start page shows no mode row, so the study mode of the last chat must not stay on unseen.
    if (questionId === undefined) setMode("facts");
    // The question came from the start page, so the way back leads there.
    else if (questionId === ownQuestion?.id) detachQuestion();
  };

  /** Also true for the taps before the next paint, which `busy` does not know yet. */
  const turnRuns = () => chatRef.current.busy || startingRef.current || activeRef.current !== null;
  // a-mentor-better-1106 (v2): one tap sends (8 learners clicked in with credits and never sent a
  // message). A tap is the learner's own choice to ask, so a charge follows only from it.
  const tapSend = (text: string, nextMode?: MentorMode) => {
    if (blocked || sendDisabled || turnRuns()) return;
    if (nextMode) setMode(nextMode);
    void runTurn(text, false, undefined, false, undefined, undefined, nextMode ? { mode: nextMode } : undefined);
  };
  const pickStarter = (key: MentorKey, nextMode?: MentorMode) => {
    if (blocked) return;
    if (v2) { tapSend(mentorT(key, lang), nextMode); return; }
    setDraft(mentorT(key, lang));
    setFocusKey((k) => k + 1);
  };
  // assistant-1225 (SPEC section 5): a starter of the start page. The own mistake becomes the entry its card would
  // have made (question, chosen option, answered) and is asked at once; the others are a typed message in their mode.
  const pickStart = (starter: MentorStarter) => {
    if (blocked || sendDisabled || turnRuns()) return;
    trackMentor("mentor_start_tap", { entry: "mentor", lang, mode: starter.mode, starter: starter.kind });
    const q = starter.question;
    if (q) {
      entryContext.current = startEntry(q);
      setAnswered(true);
      setQuestionId(q.id);
      setOwnQuestion(q);
      try { window.history.replaceState(null, "", `${window.location.pathname}${startSearch(q)}`); } catch { /* a reload then opens the chat without its question */ }
    }
    // The tapped button goes with the page: keep the keyboard in the conversation.
    const log = scrollRef.current;
    if (log) { log.tabIndex = -1; log.style.outline = "none"; log.focus({ preventScroll: true }); }
    setMode(starter.mode);
    void runTurn(starter.text, false, undefined, false, undefined, q ? { questionId: q.id, hintCount: 0, answered: true } : undefined, { mode: starter.mode });
  };
  // The deeper turn carries the answer's own subject: its question (explain) or the bank rows it cited.
  const deeper = (final: { question_id?: number; bank_ids?: number[] }) => {
    if (blocked || sendDisabled || turnRuns()) return;
    const explain = typeof final.question_id === "number";
    trackMentor("mentor_next_step_click", { entry: "mentor", lang: answerLang, kind: "go_deeper", mode: explain ? "explain" : "facts" });
    void runTurn(v2Copy("deeper_message", answerLang), false, undefined, false, undefined, explain ? { questionId: final.question_id!, hintCount: 0 } : undefined, explain ? { mode: "explain", depth: "deep" } : { mode: "facts", depth: "deep", bankIds: final.bank_ids });
  };
  const lastAssistantId = [...chat.messages].reverse().find((m) => m.role === "assistant")?.id;

  // MUX-20 A: the free taste covers facts only, so it offers no other mode.
  const freeTasteOnly = usage.status === "ready" && !!usage.usage.trial?.free_taste && !usage.usage.trial.expired && usage.usage.sources.every((source) => source === "none");
  // MUX-58: an attached question keeps explain mode (and its question_id) on every
  // message; "Neue Frage besprechen" detaches it instead of a silent mode switch.
  const modes: MentorMode[] = freeTasteOnly ? ["facts"] : questionId !== undefined ? ["explain"] : ["facts", "study"];
  useEffect(() => { if (freeTasteOnly && mode !== "facts") setMode("facts"); }, [freeTasteOnly, mode]);
  const empty = chat.messages.length === 0;
  // Not for the free taste: it pays for deadlines and rules only, which is what today's page offers it.
  const startOn = help.start && !sheet && empty && questionId === undefined && !freeTasteOnly;
  const startNow = startPhase({ status: usage.status, ...(usage.status === "ready" ? { state: usage.usage.state } : {}) }, cooling || paused);
  const planToday = (text: string) => { if (v2) { tapSend(text, "study"); return; } setMode("study"); setDraft(text); setFocusKey((k) => k + 1); };
  // a-explain-button-1214 (R18): a free learner in the sheet sees the credits panel, never a price.
  const panelKind = sheet ? explainPanelKind(usage.status, usage.status === "ready" ? usage.usage : undefined) : null;
  const showPanel = panelKind !== null && empty;
  // assistant-1225 (SPEC 3.4): the door on the answered card sends the prepared question, once per open.
  const autoSent = useRef(false);
  /** The learner wrote something of their own meanwhile: that text stays, and nothing goes out for them. */
  const [ownText, setOwnText] = useState(false);
  const prepared = sheet?.autoSend ? sheet.entry.draft ?? "" : "";
  // The sheet was closed on a message whose answer it had not seen: that one is read first, it may be the crisis reply.
  const lastMessage = chat.messages.at(-1);
  const unseen = restoring && lastMessage?.role === "assistant" && lastMessage.status === "error";
  const auto = autoSendDecision({
    autoSend: sheet?.autoSend, moment: sheet?.moment, message: prepared, mode, questionId, busy: chat.busy, messages: chat.messages,
    ready: storageReady && !unseen && ((usage.status === "ready" && !usage.stale) || usage.status === "disabled" || usage.status === "signin"),
    canWrite: usage.status === "ready" && !blocked && !freeTasteOnly && panelKind === null, asked: asked !== null,
  });
  const choice = sheetChoice(sheet?.entry.selectedOptionText);
  useEffect(() => { if (auto === "asked") setAsked(choice); }, [auto, choice]);
  useEffect(() => {
    if (autoSent.current || auto === "wait" || !sheet?.autoSend) return;
    autoSent.current = true;
    if (auto === "skip") return;
    if (draft.trim() !== prepared.trim()) { setOwnText(true); return; }
    setDraft("");
    if (auto === "send") void runTurn(prepared.trim(), false);
  }, [auto, draft, prepared, runTurn, sheet?.autoSend]);
  const autoWaiting = !!sheet?.autoSend && !ownText && (auto === "wait" || auto === "send") && empty && newChatKey === 0 && usage.status !== "error";
  const explainStarters: Array<{ key: string; text: string }> = sheet?.moment === "before_answer"
    ? [{ key: "explain_before", text: entryT("explain_draft_before", lang) }]
    : (v2 && answered && answeredWrong ? ["starter_wrong", "starter_steps"] as const : ["starter_steps", ...(answered && answeredWrong ? ["starter_wrong"] as const : [])] as const).map((key) => ({ key, text: a39T(key, lang) }));


  // a-mentor-question-entry-v2 (spec C, D): the 0-credit first open from a question
  // shows the prepared line, and any packages link keeps the question for the
  // checkout return (same tab). Only the entry's own draft goes into the link, never
  // typed text (it would reach analytics as ?q=); typing survives via `_draft`. Flag off: nothing here runs.
  const questionEntryV2 = mentorQuestionEntryV2();
  const preparedFirstRun = questionEntryV2 && firstRun && mode === "explain" && questionId !== undefined;
  const rememberReturn = (e: ReactMouseEvent<HTMLElement>) => {
    const ctx = entryContext.current;
    if (!session.userId || !ctx || ctx.entry === "telegram" || mode !== "explain" || questionId === undefined) return;
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a) return;
    let path = "";
    try { path = new URL(a.href, window.location.origin).pathname; } catch { return; }
    if (path !== PACKAGES_HREF && !path.startsWith(`${PACKAGES_HREF}/`)) return;
    const value = buildMentorReturn({ mode: "explain", from: ctx.entry, questionId, answered, selectedOptionText: ctx.selectedOptionText, draft: ctx.draft }, Date.now());
    try { if (value) sessionStorage.setItem(mentorReturnKey(session.userId), value); } catch { /* storage can be blocked: the return falls back to /mentor */ }
  };

  /** The sheet the door opens: narrow at every width, so the header gives its room to the name. */
  const overCard = !!sheet?.autoSend;
  const content = (
      <main onClickCapture={questionEntryV2 ? rememberReturn : undefined} className={sheet ? "safe-area-top flex h-full flex-col overflow-hidden bg-[var(--mp-bg)] pb-[env(safe-area-inset-bottom)]" : "main-content safe-area-top flex h-[calc(var(--mentor-visible-height,100dvh)_-_var(--mp-banner-h,0px))] flex-col overflow-hidden bg-[var(--mp-bg)]"}>
        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">{announcement}</div>
        <header data-mentor-header className="border-b border-[var(--mp-border)] bg-[var(--mp-surface-raised)] px-3 py-0 sm:px-4 sm:py-1 lg:px-8">
          <div className={`mx-auto flex w-full max-w-3xl items-center ${overCard ? "gap-1" : "gap-3"}`}>
            {sheet && <button type="button" data-explain-sheet-close onClick={sheet.onClose} className="mp-btn mp-btn--ghost min-h-11 shrink-0 !px-2" aria-label={a39T("back_to_question", lang)}><ArrowLeft className="h-5 w-5 rtl:rotate-180" aria-hidden /><span className="sr-only">{a39T("back_to_question", lang)}</span></button>}
            <MentorAvatar lang={lang} className={sheet ? "!hidden" : "!hidden sm:!inline-flex"} />
            <div className="min-w-0 flex-1">
              <h1 className={`mp-h3 truncate leading-tight text-[var(--mp-fg)]${overCard ? " !text-[16px]" : ""}`}>{mentorT("page_title", lang)}</h1>
              {!overCard && <p className="hidden truncate text-[12px] text-[var(--mp-fg-muted)] sm:block">{shellT("subtitle", lang)}</p>}
            </div>
            {(
              <button type="button" onClick={newChat} disabled={empty || chat.busy} aria-disabled={empty || chat.busy} className="mp-btn mp-btn--ghost min-h-11 min-w-11 shrink-0 !p-2" aria-label={mentorT("btn_new_chat", lang)} title={mentorT("btn_new_chat", lang)}>
                <Plus className="h-5 w-5" aria-hidden /><span className={sheet ? "hidden" : "hidden text-[12px] sm:inline"}>{mentorT("btn_new_chat", lang)}</span>
              </button>
            )}
            <MentorMoreSheet lang={lang} busy={chat.busy} compact={overCard} onDeleted={() => {
              eraseEpoch.current += 1;
              newChat();
              if (entryContext.current) entryContext.current.draft = "";
              try { dropSheetCache(`medpruef_mentor_sheet_${session.userId}_chat`); sessionStorage.removeItem(`medpruef_mentor_${session.userId}_chat`); sessionStorage.removeItem(`medpruef_mentor_${session.userId}_draft`); sessionStorage.removeItem(usageCacheKey(session.userId)); } catch { /* optional cache */ }
              setAnnouncement(r4T("deleted",lang));
            }} />
            {usage.status === "ready" && <CreditPill view={view} lang={lang} href={pillPackagesHref} details={view?.trialNoticeText ?? exhausted?.reason ?? infoText} refreshing={pillRefreshing} />}
            {(usage.status === "loading" || usage.status === "error") && (seedCredits !== null || usage.status === "loading") && <CreditPill view={null} lang={lang} seedText={seedCredits} refreshing={usage.status === "loading"} />}
          </div>
        </header>
        {usageFailed && <div data-mentor-usage-strip role="status" className="flex min-h-11 items-center gap-2 border-b border-[var(--mp-border)] bg-[var(--mp-surface-sunken)] py-1 ps-3 pe-1 text-[12px] leading-snug text-[var(--mp-fg)]">
          <p className="min-w-0 flex-1">{usage.status === "ready" ? mentorT("credits_refresh_failed", lang) : mentorT("credits_load_failed", lang)}{usage.status === "ready" && !blocked && <> {mentorT("credits_can_still_ask", lang)}</>}</p>
          <button type="button" className="mp-btn mp-btn--ghost min-h-11 shrink-0 !px-3 text-[12px]" onClick={retryUsage}>{mentorT("btn_retry", lang)}</button>
        </div>}
        {!blocked && infoKind && !dismissedInfo.includes(infoKind) && <div data-mentor-info-strip className="flex h-11 min-h-11 items-center border-b border-[var(--mp-border)] bg-[var(--mp-warning-bg)] ps-3 text-[12px]">
          <p className="min-w-0 flex-1 truncate">{infoText}</p>
          <button type="button" className="flex h-11 w-11 shrink-0 items-center justify-center" aria-label={shellT("close", lang)} onClick={dismissInfo}><X className="h-4 w-4" aria-hidden /></button>
        </div>}

        {usage.status === "disabled" && !sheet ? (
          <div className="flex flex-1 justify-center overflow-y-auto px-4">
            <div className="m-auto flex w-full max-w-md flex-col">
              <EmptyState
                icon={<Brain className="h-10 w-10" aria-hidden />}
                title={mentorT("err_disabled_title", lang)}
                body={mentorT("err_disabled_body", lang)}
                action={
                  <Link href="/" className="mp-btn mp-btn--primary mt-2">
                    {mentorT("btn_keep_learning", lang)}
                  </Link>
                }
              />
              {/* Short phones: first, so the numbers stand on screen without scrolling. */}
              <div className="[@media(max-height:700px)]:order-first"><CrisisLine lang={answerLang} /></div>
            </div>
          </div>
        ) : usage.status === "signin" ? (
          <div className="flex flex-1 items-center justify-center overflow-y-auto px-4">
            <div className="w-full max-w-md">
              <EmptyState
                icon={<Brain className="h-10 w-10" aria-hidden />}
                title={mentorT("page_title", lang)}
                body={mentorT("err_unauthenticated", lang)}
                action={
                  <Link href="/login?next=%2Fmentor" className="mp-btn mp-btn--primary mt-2">
                    {mentorT("btn_signin", lang)}
                  </Link>
                }
              />
            </div>
          </div>
        ) : (
          <>
            <div ref={scrollRef} onScroll={onScroll} role="log" aria-live="off" aria-relevant="additions" className="flex-1 overflow-y-auto overscroll-contain px-1.5 py-3 sm:px-4 lg:px-8" aria-label={mentorT("page_title", lang)}>
              <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
                <PurchaseNotice usage={usage.status === "ready" ? usage.usage : undefined} lang={lang} />
                {questionId !== undefined && <QuestionContextCard questionId={questionId} lang={lang} answered={answered} selectedOptionText={entryContext.current?.selectedOptionText} onQuestion={(q) => setAnsweredWrong(choiceWasWrong(q, entryContext.current?.selectedOptionText))} onBack={sheet?.onClose} backHref={questionId === ownQuestion?.id ? actionHref({ kind: "open_question", question_id: questionId, exam_source: ownQuestion.exam }) : undefined} onDetach={sheet ? undefined : detachQuestion} />}

                {showPanel && panelKind ? (
                  <ExplainCreditsPanel lang={lang} kind={panelKind} moment={sheet!.moment} learnerId={session.userId} referCredits={usage.status === "ready" ? usage.usage.referral_credits : undefined} onBack={sheet!.onClose} />
                ) : autoWaiting ? (
                  <p role="status" className="px-1 py-6 text-center text-[14px] text-[var(--mp-fg-muted)]">{aiHelpCopy(lang).sheetSending}</p>
                ) : startOn ? (
                  <MentorStart
                    lang={lang}
                    phase={restoring ? "loading" : startNow}
                    usage={usage.status === "ready" ? usage.usage : null}
                    offers={offers}
                    way={help.way}
                    learnerId={session.userId}
                    exhausted={exhausted}
                    canSend={!blocked && !sendDisabled}
                    onPick={pickStart}
                    onPlan={planToday}
                    onShown={() => {
                      if (startShown.current) return;
                      startShown.current = true;
                      trackMentor("mentor_start_shown", { entry: "mentor", lang, ...(startNow === "no_credits" && usage.status === "ready" ? { reason: usage.usage.state } : {}) });
                    }}
                  />
                ) : empty ? (
                  <section className="flex flex-col items-center px-1 pb-2 pt-2 text-center sm:pt-6">
                    <span aria-hidden className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--mp-viridian)]/25 bg-[var(--mp-success-bg)] text-[var(--mp-viridian)] [@media(max-height:699px)]:hidden">
                      <Brain className="h-8 w-8" />
                    </span>
                    <h2 dir="auto" className="mp-h3 text-[var(--mp-fg)]">{mentorT("empty_title", lang)}</h2>
                    {questionId === undefined && <p id="mentor-explain-unavailable" className="mt-1 max-w-md text-[12px] text-[var(--mp-fg-subtle)]">{shellT("question_needed", lang)}</p>}
                    {firstRun && <div className="mt-3 w-full max-w-md"><FirstRunCard offers={offers} lang={lang} learnerId={session.userId} referCredits={usage.status === "ready" ? usage.usage.referral_credits : undefined}{...(preparedFirstRun ? { prepared: true } : {})} /></div>}
                    {exhausted && usage.status === "ready" && usage.usage.credits_left <= 0 && <div className="w-full max-w-md text-start"><ReferCreditsNote credits={usage.usage.referral_credits} lang={lang} /></div>}
                    {!blocked && usage.status !== "error" && questionId === undefined && !freeTasteOnly && <div className="mt-3 flex w-full justify-center"><TodayCard lang={lang} onPlan={planToday} /></div>}
                    {!blocked && <p className="mb-2 mt-3 text-[12px] font-semibold uppercase tracking-wide text-[var(--mp-fg-subtle)]">{mentorT("starters_label", lang)}</p>}
                    {!blocked && (mode === "explain" && questionId !== undefined ? <ul className="flex w-full max-w-md flex-col gap-2">{explainStarters.map(({ key, text }, i) => <li key={key}><button type="button" className={v2 && i === 0 ? "mp-btn mp-btn--primary flex min-h-11 w-full items-center whitespace-normal text-start text-[13.5px]" : "flex min-h-11 w-full items-center rounded-xl border border-[var(--mp-border)] bg-[var(--mp-surface-raised)] px-3.5 py-2.5 text-start text-[13.5px] text-[var(--mp-fg)]"} onClick={() => { if (v2) { tapSend(text); return; } setDraft(text); setFocusKey((k) => k + 1); }}>{text}</button></li>)}</ul> : <StarterChips lang={lang} mode={mode} onPick={pickStarter} />)}
                    {!blocked && mode === "facts" && !freeTasteOnly && <div className="mt-2 flex w-full max-w-md gap-2"><button type="button" className="min-h-11 flex-1 rounded-lg border border-[var(--mp-border)] px-2 text-[12px]" onClick={() => { setMode("study"); pickStarter("starter_study_1", "study"); }}>{mentorT("starter_study_1",lang)}</button><button type="button" disabled={questionId === undefined} aria-describedby={questionId === undefined ? "mentor-explain-unavailable" : undefined} className="min-h-11 flex-1 rounded-lg border border-[var(--mp-border)] px-2 text-[12px]" onClick={() => { setMode("explain"); pickStarter("starter_explain_1", "explain"); }}>{mentorT("starter_explain_1",lang)}</button></div>}
                  </section>
                ) : (
                  chat.messages.map((m) =>
                    <div key={m.id} id={`mentor-message-${m.id}`}>
                    {m.role === "user" ? (
                      <UserBubble msg={m} lang={lang} />
                    ) : (
                      <AssistantBubble
                        msg={m}
                        lang={lang}
                        packagesHref={packagesHref}
                        waitSeconds={waitSeconds}
                        v2={v2}
                        onDeeper={v2 && m.id === lastAssistantId && m.final && sheet?.moment !== "before_answer" ? () => deeper(m.final!) : undefined}
                        onExplainAction={action => { if (!blocked && !sendDisabled && !chatRef.current.busy) void runTurn(action === "solution" ? "Lösung zeigen" : "Noch ein Hinweis",false,undefined,false,action,{questionId:m.final!.question_id!,hintCount:m.final!.explain_hint!.hints_used}); }}
                        onRetry={retry}
                        onNewChat={newChat}
                        onRetryNotice={() => { const text = lastUserText(chatRef.current); if (text && !chatRef.current.busy && !blocked && !sendDisabled) void runTurn(text, false, undefined, true); }}
                        onRephrase={() => { setDraft(lastUserText(chatRef.current) ?? ""); setFocusKey((value) => value + 1); }}
                        learnerId={session.userId}
                        onSuggestedQuestion={(text) => { setMode("study"); setDraft(text); setFocusKey((k) => k + 1); }}
                        onChooseUniversity={(university) => {
                          if (chatRef.current.busy || blocked || sendDisabled) return;
                          setFilingUniversity(university);
                          void runTurn(university === "wien" ? "Wien" : university === "graz" ? "Graz" : "Innsbruck", false, university);
                        }}
                      />
                    )}</div>,
                  )
                )}
              </div>
            </div>

            {jumpAnswer && <div className="pointer-events-none relative h-0"><button type="button" className="mp-btn mp-btn--secondary pointer-events-auto absolute bottom-2 end-3 min-h-11 shadow-lg" onClick={() => { const el = scrollRef.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }}>{shellT("end", lang)}</button></div>}

            {cooling && <div aria-hidden="true" className="px-3 text-[12px] text-[var(--mp-fg)]">{blockedReason}</div>}
            {restingLine && <p data-mentor-resting-until className="px-3 text-[12px] text-[var(--mp-fg)]">{restingLine}</p>}
            {!showPanel && <Composer
              hasThread={!empty}
              start={startOn ? { placeholder: startCopy(lang)[v2 || usage.status !== "ready" ? "placeholder" : "placeholderNoBank"] } : undefined}
              lang={lang}
              draft={draft}
              prepared={prepared || undefined}
              onDraft={setDraft}
              mode={mode}
              modes={modes}
              onMode={setMode}
              answerLang={answerLang}
              onAnswerLang={changeAnswerLang}
              busy={chat.busy}
              blocked={blocked}
              sendDisabled={sendDisabled}
              inputReady={storageReady}
              sendDisabledReason={usage.status === "error" ? mentorT("credits_load_failed", lang) : mentorT("credits_loading", lang)}
              blockedReason={blockedReason}
              blockedActionHref={startOn ? null : blockedActionHref}
              onSend={send}
              onStop={stop}
              answerHidden={(() => { const last = chat.messages[chat.messages.length - 1]; return last?.role === "assistant" && last.status === "streaming" && !!last.hidden; })()}
              conversationKey={String(newChatKey)}
              autoFocusKey={focusKey}
            />}
            {crisisLine && <CrisisLine lang={answerLang} />}
          </>
        )}
      </main>
  );
  return sheet ? content : <MentorFrame session={session}>{content}</MentorFrame>;
}
