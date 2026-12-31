"use client";
import PartialTranslationNote from "@/components/PartialTranslationNote";
import { referralDisclosure } from "@/lib/referral-copy";

import { stripLegacyIdentity, studyReturn } from "@/lib/quiz-links";
import { asPuypExamType } from "@/lib/exam-dates";
import { buildAuthHref } from "@/lib/auth-entry";

import { useEffect, useLayoutEffect, useState, useCallback, useRef, useMemo, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ResultCard } from "@/components/ui/ResultCard";
import ActivationFirstWin from "@/components/activation/ActivationFirstWin";
import RoundEndFeedbackAsk from "@/components/feedback/RoundEndFeedbackAsk";
import RoundEndReview from "./_parts/RoundEndReview";
import MistakesDoneForNow from "./_parts/MistakesDoneForNow";
import { roundEndReviewEnabled, showRoundEndReview } from "./_parts/round-end-review-rule";
import { buildQueryParams } from "./_parts/query-params";
import { emptyMistakesKey, poolRoundOver, readMistakesWaiting, roundCountLine, type MistakesWaiting } from "./_parts/mistakes-round";
import { offlinePick, useReloadWhenOnline, type PackPick } from "./_parts/offline-round";
import { revealQuestion } from "./_parts/reveal-question";
import { roundQualifies } from "@/lib/feedback-ask/rules";
import { ts } from "@/lib/i18n-study";
import { BrandedLoader } from "@/components/Logo";
// Auth-aware fetch wrapper: attaches the signed session token required by
// server-side route guards. The alias keeps all request paths authenticated.
import { authFetch as fetch, defaultTimeoutFor } from "@/lib/authFetch";
import { studyShortcutsEnabled } from "@/lib/study-shortcuts";
import { shouldIgnoreGlobalKey } from "@/lib/keyboard-guard";
import Link from "next/link";
import { t, getLang, getUiLang } from "@/lib/i18n";
import { trackEvent } from "@/lib/tracker";
import { trackFunnelEvent } from "@/lib/funnel-events";
import { getStoredSession, storeSession } from "@/lib/auth";
import { useQuizScreenLog } from "@/lib/hooks/useQuizScreenLog";
import { useActiveExam } from "@/lib/hooks/useActiveExam";
import ExamSelector from "@/components/ExamSelector";
import ExamMismatchNotice from "@/components/ExamMismatchNotice";
import { recordSharePrompt, sharePromptOnScreen, sharePromptSeen } from "@/lib/quiz-share-prompt";
import { safeStorage } from "@/lib/safe-storage";
import { useUserTier } from "@/lib/hooks/useUserTier";
import { gradeSelection } from "@/lib/practice-exam-state";
import { recordAnswer } from "@/lib/weakness";
import { Inbox, Sparkles, Gift } from "lucide-react";
import LanguageToggle from "@/components/LanguageToggle";
import ThemeToggle from "@/components/ThemeToggle";
import Sidebar from "@/components/Sidebar";
import SupportChatEntry from "@/components/SupportChatEntry";
import BottomNav from "@/components/BottomNav";
import QuestionCard from "@/components/QuestionCard";
import { AiHelpFooterRow } from "@/components/ai-help/AiHelpDoor";
import FirstQuestionPrimer from "@/components/FirstQuestionPrimer";
import QuestionActions from "@/components/QuestionActions";
import OfflineSyncNotice from "@/components/question/OfflineSyncNotice";
import { QuizTopBar, QuizFooterAction, type QuizFooterMode } from "@/components/QuizChrome";
import QuizSetup, { type QuizConfig } from "@/components/QuizSetup";
import CreateTestBuilder from "@/components/CreateTestBuilder";
import { SkeletonCard } from "@/components/Skeleton";
import { Alert } from "@/components/ui";
import PaywallUpgradeModal from "@/components/PaywallUpgradeModal";
import Onboarding from "@/components/Onboarding";
import { mistakeRoundTotal, planMistakeSession } from "@/lib/mistake-session";
import type { MistakeRound } from "@/lib/mistakes";
import MockDoorLine from "@/components/quiz/MockDoorLine";
import { mockDoorLang } from "@/lib/mock-door/copy";
import { doorVisible } from "@/lib/mock-door/rules";
import { useMockDoor, type MockDoor } from "@/lib/mock-door/useMockDoor";
import { firstRoundSize, markPlanPrompted, planPromptEligible, readPlanPromptLocal } from "@/lib/first-round-plan";
import { nextRollTopic, topicRollLine } from "@/lib/first-five/topic-roll";
import { topicRollEnabled } from "@/lib/first-five/flags";
import FreeTopicEmpty, { readFreeTopicEmpty, type FreeTopicLeftItem } from "@/components/FreeTopicEmpty";
import FreeWallCard from "@/components/FreeWallCard";
import { freeWallUpgradeEnabled, isBehindFreeWall, quizEmptyView, upgradeHref, wallSeen, type QuizWall } from "@/lib/free-wall";
import { freeDoneText, wallCardText } from "@/lib/i18n-free-wall";
import { nearExamClickLine } from "@/lib/near-exam/contract";
import { useNearExamLine } from "@/lib/near-exam/useNearExamLine";
import { freeEmptyProps } from "@/lib/free-empty-sitting/props";
import { useFreeEmptySitting } from "@/lib/free-empty-sitting/useFreeEmptySitting";
import type { FreeEmptyKind } from "@/lib/i18n-free-set";
import { EXAM_SOURCE_IDS, type ExamSourceId } from "@/lib/topics";
import { getExamLabel } from "@/lib/master-locale/exam-label";
import type { MCQOption } from "@/lib/mcq";
import {
  countQuestions,
  getAllQuestions,
  getQuestionsByTopic,
  queuePendingAnswer,
  type OfflineQuestion,
} from "@/lib/offlineDb";
import { isRetryableSaveStatus, requestAnswerSync } from "@/lib/offlineSync";
import { ensureOfflineOwner, isPackAccessExpired } from "@/lib/offline-pack";
import { classifyQuizLoadFailure } from "@/lib/quiz-load-diagnosis";
import { answerTimeoutMs, createStoredPackCache, failureMovesToPack, questionsDeadlineMs } from "@/lib/quiz-pack-policy";
import { quizLoadCopy, quizLoadHonestEnabled, showUsePackButton } from "@/lib/quiz-load-copy";
import { enterPackMode, isPackModeActive, isQuizPackFallbackEnabled, isServerFailureStatus, leavePackMode, PACK_PROBE_INTERVAL_MS, QUIZ_FETCH_DEADLINE_MS } from "@/lib/quiz-pack-fallback";
import OfflinePackEntry from "@/components/OfflinePackEntry";
import PharmaMcNote from "@/components/PharmaMcNote";
import { to } from "@/lib/i18n-offline";
import { buildMCQFromChoices, type StoredChoice } from "@/lib/mcq";
import { isUnscoredAnswerReveal } from "@/lib/quizAnswer";
import { quizEmptyReason } from "@/lib/quiz-empty";
import { submitSelfGrade, selfGradeRequestId, selfGradeUsesFreeQuestion } from "@/lib/openAnswerSelfGrade";
import { answerKeyFingerprint, QUESTION_CHANGED_ERROR } from "@/lib/answer-key-fingerprint";
import { CloudOff } from "lucide-react";

type Lang = "de" | "en";

interface Question {
  id: number;
  topic: string;
  question: string;
  answer: string;
  explanation: string;
  difficulty: number;
  exam_dates: string[];
  options?: MCQOption[];
  image_url?: string;
  image_urls?: string[];
}

// Resume keys include account, exam, mode and every question filter.
import { studyScope, readStudySession, writeStudySession, clearStudySession, getQuizAttemptStats, type SavedQuizSession, type PracticeMode, resolvePracticeMode } from "@/lib/study-session";

function QuizContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const studyBack = useMemo(() => studyReturn(searchParams.get("returnTo")), [searchParams]);
  const initialTopic = searchParams.get("topic");
  // UX-GLOBAL-30: the account preference is the single source. No hard-coded
  // default; a URL exam that disagrees never silently wins (see active-exam.ts).
  const { resolution: examResolution, switchExam } = useActiveExam(searchParams.get("examSource"));
  const examSource: string = examResolution.status === "ready" ? examResolution.exam : "";
  const examPreferenceReady = examResolution.status === "ready";
  // A topic in a link for another exam does not exist in the active exam.
  const urlExamMismatch = examResolution.status === "ready" && examResolution.urlMismatch !== null;
  // A question link for another exam cannot load in the active exam; the
  // mismatch notice offers the switch instead.
  const initialQuestionId = urlExamMismatch ? null : searchParams.get("questionId");
  const [examPickError, setExamPickError] = useState(false);
  const [userId, setUserId] = useState<string>("");
  const [practiceMode, setPracticeMode] = useState<PracticeMode>("unseen");
  const [modeReady, setModeReady] = useState(false);
  useEffect(() => {
    // Resolve the account before loading its saved preference. This effect is
    // declared before auth hydration below, so reading localStorage here
    // without waiting for userId would otherwise use the empty-account key.
    if (!userId) return;
    if (!examPreferenceReady) return;
    const account = userId;
    let stored: string | null = null;
    try { stored = localStorage.getItem(`medpruef-study-mode:${account}:${examSource}`); } catch {}
    const mode = resolvePracticeMode(searchParams.get("practiceMode"), stored);
    setPracticeMode(mode);
    setModeReady(true);
    try { localStorage.removeItem("medpruef_quiz_session_v2"); } catch {}
    try { localStorage.setItem(`medpruef-study-mode:${account}:${examSource}`, mode); } catch {}
  }, [searchParams, examSource, userId, examPreferenceReady]);
  // Explicit opt-in for the customize-quiz screen. Default is auto-start so
  // topic cards, practice-mode buttons, and random-practice links go straight
  // into questions — customize is a separate, explicit flow, not the default.
  // Old links carrying `autoStart=1` still work since auto-start is default.
  const wantsSetup = searchParams.get("setup") === "1";

  // Tier + role: sourced live from /api/auth/me via useUserTier so that
  // server-side Pro grants (e.g. admin grant_pro) are reflected without
  // requiring a full logout/login cycle. This fixed Obai's AI-card still
  // showing "Pro required" after the session-invalidate fix in PR #10
  // landed — quiz/page.tsx was the last surface still reading stale tier
  // from the session blob. useUserTier seeds from localStorage for the
  // initial paint (no flash) then updates within milliseconds.
  const { tier: tierLive, role: roleLive, audience: tierAudience, openAnswerSelfGrade } = useUserTier();
  // Keep legacy setUserTier / setUserRole writeable for the paramId
  // branch (userId from URL) which shouldn't override the live hook.
  const userTier = tierLive;
  const userRole = roleLive;
  const [lang, setLangState] = useState<Lang>("de");
  const [config, setConfig] = useState<QuizConfig | null>(null);

  // KAF recall-first training (2026-07-03): only offered for the
  // Kenntnisprüfung (the real exam asks open short-answer questions);
  // persisted so the choice sticks across sessions.
  const [kafMode, setKafMode] = useState(false);
  // UX-1 (2026-07-04): first-run KAF explainer. Shown the first time a user
  // turns KAF on (or opens it via the "?"), so the mode is introduced instead
  // of appearing as an unexplained toggle.
  const [kafIntroOpen, setKafIntroOpen] = useState(false);
  useEffect(() => {
    if (typeof window !== "undefined") {
      setKafMode(localStorage.getItem("medpruef-kaf-mode") === "1");
    }
  }, []);
  const toggleKafMode = () => {
    setKafMode((v) => {
      const next = !v;
      try {
        localStorage.setItem("medpruef-kaf-mode", next ? "1" : "0");
        // On the FIRST activation ever, introduce the mode.
        if (next && localStorage.getItem("medpruef-kaf-introduced") !== "1") {
          localStorage.setItem("medpruef-kaf-introduced", "1");
          setKafIntroOpen(true);
        }
      } catch { /* noop */ }
      return next;
    });
  };
  const kafEligible = examSource === "kenntnispruefung";

  // Quiz state
  const seenIdsRef = useRef<number[]>([]);
  // ── Quiz session trail (2026-09-20, customer feedback: progress reset) ──
  // /quiz streams one question at a time and kept NO state across reloads,
  // so a deploy-triggered service-worker reload, a mobile tab eviction or a
  // simple break restarted the quiz from question 1 (verified in Munir's
  // answer_history: the same spaced-rep batch answered twice in identical
  // order 35 minutes apart). The trail persists per-answer and seeds a
  // resume offer on return.
  const answeredTrailRef = useRef<Array<{ id: number; correct: boolean; revealed?: boolean }>>([]);
  const resumeDecidedRef = useRef(false);
  const selfGradeRequestRef = useRef<{ questionId: number; id: string } | null>(null); // a-self-grade-followup-1123: one requestId per card across self-grade retries
  const selfGradedRef = useRef<number | null>(null); // a-open-answer-fix-1123: the id whose open-answer self-grade is already sent
  const [resumeOffer, setResumeOffer] = useState<SavedQuizSession | null>(null);
  const [resumeGate, setResumeGate] = useState<"checking" | "offered" | "cleared">("checking");
  const [loadError, setLoadError] = useState(false);
  // Set when the server answered [] (pool exhausted), cleared at each fetch.
  const poolEmptyRef = useRef(false);
  const [loadErrorReason, setLoadErrorReason] = useState<string | null>(null);
  // Bumped to run the question load again (Retry, or back online after a failed load).
  const [reloadNonce, setReloadNonce] = useState(0);
  // a-quiz-load-failed-honest: questions stored on this device for the
  // "Offline-Paket verwenden" button (null = not read). The audience goes to
  // telemetry through a ref so fetchQuestion's dependencies stay unchanged.
  const [packStored, setPackStored] = useState<number | null>(null);
  const packChosenRef = useRef(false);
  // The first pick after the tap may refuse with a reason; later misses fall
  // back to the server like a-fo-08 (the server may be healthy again).
  const packChosenFirstRef = useRef(false);
  const tierAudienceRef = useRef(tierAudience);
  useEffect(() => { tierAudienceRef.current = tierAudience; }, [tierAudience]);
  const [answerQueuedOffline, setAnswerQueuedOffline] = useState(false);
  // a-stability: queued because the server timed out or failed while online.
  const [answerQueuedServer, setAnswerQueuedServer] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  // True only when we entered the question player directly, without opening
  // the explicit quiz builder.
  const [autoStarted, setAutoStarted] = useState(false);
  // Whether that start named a length (?limit=). Kept from the start: a tap on "Üben" changes the
  // address during the round, and the round keeps the length it began with.
  const [startLimited, setStartLimited] = useState(false);
  // Mistake review without a known count runs until the pool is empty; with a
  // known count the session is exactly that many mistakes (mistake-session.ts).
  const [mistakeOpenEnded, setMistakeOpenEnded] = useState(false);
  // True only for a session sized from the server's count of ready mistakes.
  const [mistakeCountKnown, setMistakeCountKnown] = useState(false);
  const mistakeRoundRef = useRef<MistakeRound | null>(null);
  // Every open mistake of the selection waits for its second day: a calm end, not an empty quiz.
  const [mistakesWaiting, setMistakesWaiting] = useState<MistakesWaiting | null>(null);
  const pendingAnswer = useRef<{ correct: boolean; selected: number[]; requestId: string } | null>(null);
  const saveInFlight = useRef(false);
  const effectiveMode: PracticeMode = config?.filter === "unused" ? "unseen" : config?.filter === "incorrect" ? "wrong" : config?.filter === "all" || config?.filter === "flagged" ? "all" : practiceMode;
  // Dashboard Study now and topic links pass unseen mode without a limit.
  // In that path the daily goal is progress guidance, not a quiz length.
  // Explicit limits and the quiz builder remain bounded sessions.
  const continuousPractice = (autoStarted && !startLimited && effectiveMode === "unseen") || mistakeOpenEnded;
  const scope = config ? studyScope(userId, config, effectiveMode) : "";
  const [question, setQuestion] = useState<Question | null>(null);
  const [nextQuestion, setNextQuestion] = useState<Question | null>(null);
  const [loading, setLoading] = useState(false);
  const [answered, setAnswered] = useState(false);
  // BUG-1 fix (2026-07-04): a monotonic nonce bumped on every advance(). It is
  // folded into the QuestionCard `key` so the card ALWAYS remounts fresh when we
  // move on, even if the fetched next question has the SAME id (a dedup gap in a
  // filtered / KAF pool). Without this, an identical id meant QuestionCard's
  // id-keyed reset never fired and the card stayed stuck in the answered state.
  const [advanceNonce, setAdvanceNonce] = useState(0);
  // Set when the learner moves on, used once by the question that then appears; never by the first one.
  const revealNextRef = useRef(false);
  useLayoutEffect(() => {
    if (!revealNextRef.current || loading || !question) return;
    revealNextRef.current = false;
    revealQuestion();
  }, [question, loading, advanceNonce]);
  const [questionCount, setQuestionCount] = useState(0); // answered count
  const [attemptCount, setAttemptCount] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [totalXpSession, setTotalXpSession] = useState(0);
  const [xpEarned, setXpEarned] = useState<number | null>(null);
  // UX-PRA-26: what the server returned for the current answer, shown in the
  // strip; UX-PRA-18: a stored report offers a skip for this question.
  const [lastAnswerXp, setLastAnswerXp] = useState<number | null>(null);
  const [lastReviewDays, setLastReviewDays] = useState<number | null>(null);
  const [reportedId, setReportedId] = useState<number | null>(null);
  const [showXpFloat, setShowXpFloat] = useState(false);
  const [startTime, setStartTime] = useState(Date.now());
  const [partialAnswerCount, setPartialAnswerCount] = useState(0);
  const [sessionHistory, setSessionHistory] = useState<Array<{ correct: boolean }>>([]);
  const [milestoneVisible, setMilestoneVisible] = useState(false);
  const [quizFinished, setQuizFinished] = useState(false);
  const [topicTotal, setTopicTotal] = useState<number>(0);
  // Top-bar "mark for later" toggle. This is the SAME bookmark store the
  // rest of the app uses (`medpruef_favorites` — the star in QuestionActions
  // writes it, and the quiz "Gemerkte/flagged" filter in CreateTestBuilder
  // reads it via readBookmarkIds()). So marking a question from the quiz
  // top bar genuinely adds it to the set you can later drill into — it is
  // NOT a private, orphaned key. Uses a Bookmark icon (not Flag) to stay
  // distinct from QuestionActions' Flag = "report a problem".
  // UX-2 (2026-07-04): the quiz's own top-bar bookmark state was removed with
  // the duplicate button. Bookmarking now lives solely in the QuestionActions
  // star (medpruef_favorites), present on both the mobile row and desktop rail.

  // ─── Shortcuts hint — a one-time, dismissible rail at the bottom
  // of the quiz surface. Persisted in localStorage so we don't nag
  // returning users; hidden on mobile where on-screen actions already
  // telegraph the same affordances. ───
  const SHORTCUTS_HINT_KEY = "medpruef_quiz_shortcuts_dismissed";
  const [shortcutsHintVisible, setShortcutsHintVisible] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const dismissed = localStorage.getItem(SHORTCUTS_HINT_KEY) === "1";
    if (!dismissed) setShortcutsHintVisible(true);
  }, []);
  const dismissShortcutsHint = () => {
    setShortcutsHintVisible(false);
    try { localStorage.setItem(SHORTCUTS_HINT_KEY, "1"); } catch { /* non-fatal */ }
  };

  // Time limit
  const [timeRemaining, setTimeRemaining] = useState<number | null>(null); // seconds

  // ─── Offline mode ───
  // Tracks `navigator.onLine` so the fetch + answer paths can branch
  // to IndexedDB without touching the online flow. Also used to render
  // the inline "Offline-Modus aktiv" banner above the question.
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );
  // a-fo-08: sticky pack mode while the server is slow or failing (flag off by default).
  const [packMode, setPackMode] = useState(false);
  // Does this device hold a pack for this account and exam? Read once per session, never on the load path.
  const storedPackRef = useRef(createStoredPackCache(async (uid, exam) => {
    if (await ensureOfflineOwner(uid)) storedPackRef.current.forget();
    return !isPackAccessExpired() && (await countQuestions(exam)) > 0;
  }));

  // ─── Paywall (Lock 2026-04-23, free-tier gating) ───
  // Raised when /api/questions returns `paywallHit: true` (free user
  // exhausted their 150-question slice) or a 402 (Pro-only practice
  // mode requested — e.g. review / wrong-only).
  const [answerAuthExpired, setAnswerAuthExpired] = useState(false);
  const [answerRejected, setAnswerRejected] = useState(false);
  // a-fo-07: id of a question reloaded because its answer key changed while it was open.
  const [keyUpdatedId, setKeyUpdatedId] = useState<number | null>(null);
  // Only for an answer the server refused (402 on the answer itself); a used-up
  // free sample or a Pro-only mode shows its wall card instead.
  const [planRejected, setPlanRejected] = useState(false);
  // The learner's own result, shown in the paywall as positive context.
  const paywallAccuracy = (() => {
    const g = getStoredSession()?.gamification;
    const answered = g?.total_questions_answered ?? 0;
    return answered > 0 ? Math.round(((g?.total_correct ?? 0) / answered) * 100) : null;
  })();
  // a-free-set: a free learner's selection holds no free question (left).
  // Rendered as the honest "part of Pro" card, never as the 150 wall.
  const [freeEmpty, setFreeEmpty] = useState<{ reason: FreeEmptyKind; topics: FreeTopicLeftItem[]; freeLeft: number | null } | null>(null);
  // a-growth-lines-1102 (A1, server switch FREE_EMPTY_SITTING_ENABLED): the sitting line under the Vienna bank's empty state; "none" while off.
  const topicRollsRef = useRef(0);
  const rolledRef = useRef(false);
  const [rollNotice, setRollNotice] = useState<{ from: string; to: string } | null>(null);
  const sittingLine = useFreeEmptySitting(freeEmpty !== null && freeWallUpgradeEnabled(), config?.examSource ?? "", lang);
  const quizStartAtRef = useRef<number | null>(null);
  const questionShownRef = useRef(false);
  const [paywall, setPaywall] = useState<
    | {
        kind: "qbank_limit" | "spaced_repetition" | "wrong_only";
        seen?: number;
        limit?: number;
      }
    | null
  >(null);
  // a-paywall-deadend-fix: the gate that closed this selection outlives the
  // modal, so "Später" never leaves a "done" screen without the way to Pro.
  // Cleared when the learner picks another exam or topic.
  const [wall, setWall] = useState<QuizWall | null>(null);
  // An online /api/questions answer of [] for a selection without tag, year
  // or bookmark filters: only then may a free learner's empty run say the
  // free sample is done (a filter with no match is not the free wall).
  const [serverEmpty, setServerEmpty] = useState(false);
  const wallKey = config ? `${config.examSource}|${config.topics.join(",")}|${config.filter}|${effectiveMode}` : "";
  useEffect(() => { setWall(null); setServerEmpty(false); }, [wallKey]);
  useEffect(() => {
    if (paywall) setWall({ gate: paywall.kind, seen: paywall.seen, limit: paywall.limit });
  }, [paywall]);
  // A learner who becomes Pro (paid in another tab) no longer sees the wall.
  useEffect(() => { if (!isBehindFreeWall(tierAudience)) setWall(null); }, [tierAudience]);
  // While a wall stands, the empty screen asks for no further question.
  const walled = paywall !== null || wall !== null;
  // a-near-exam-pass-0102 (NEAR_EXAM_LINE_ENABLED): the learner's sitting and the plans up to it at the question limit, one read for the sheet and the card after it; "none" while off.
  const nearLine = useNearExamLine((paywall?.kind ?? wall?.gate) === "qbank_limit", "qbank_limit", config?.examSource ?? "", lang);
  // Randomized pool of OfflineQuestion — replenished when it empties.
  // Tracks IDs we've already served this session so repeats are avoided
  // (mirrors the server-side excludeIds behavior).
  const offlinePoolRef = useRef<OfflineQuestion[]>([]);
  const offlineServedRef = useRef<Set<number>>(new Set());
  // Counts up when a round is closed: a load that was still running for it changes nothing in the next one.
  const roundRef = useRef(0);
  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);
  // Back online with no question on screen: the round goes on by itself.
  useReloadWhenOnline({ isOffline, hasQuestion: question !== null, loading, loadError, finished: quizFinished }, () => setReloadNonce((n) => n + 1));

  // ─── Init ───
  // Before the paint: a reader of another language never sees a German frame.
  useLayoutEffect(() => { setLangState(getLang()); }, []);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('userId')) {
      window.history.replaceState(window.history.state, '', stripLegacyIdentity(window.location.href));
    }
    {
      const session = getStoredSession();
      setUserId(session?.user?.id || "");
      if (!session?.user?.id) router.push(buildAuthHref({ intent: "free", exam: asPuypExamType(new URLSearchParams(window.location.search).get("examSource") || new URLSearchParams(window.location.search).get("exam")) || undefined, next: window.location.pathname + window.location.search }));
      // The saved exam preference is read by useActiveExam.
      // tier + role are now sourced from useUserTier() (live /api/auth/me)
      // rather than from the stale session blob, so we don't set them here.
    }
  }, [searchParams, router]);

  // DEFAULT: auto-start. Every entry to /quiz is a practice session — topic
  // cards, random-practice, practice modes (unseen/wrong/review), deep-links
  // from search results. The /api/questions route already handles spaced-rep
  // review prioritization for logged-in users under practiceMode='all', so
  // "continue where I left off in this topic" works automatically.
  //
  // OPT-IN customize: the QuizSetup screen is ONLY shown when the URL
  // explicitly carries `?setup=1`. Customize is a quiz-specific feature, not
  // the default entry gate for practice. Old links carrying `autoStart=1`
  // still work — they just hit the same default auto-start branch.
  useEffect(() => {
    if (config) return;
    if (!modeReady || !userId || !examPreferenceReady) return;
    if (wantsSetup) return; // Explicit opt-in to customize screen
    const requestedLimit = Number.parseInt(searchParams.get("limit") || "", 10);
    const storedDailyGoal = getStoredSession()?.user?.daily_goal || 20;
    const targetCount = Number.isFinite(requestedLimit) && requestedLimit > 0
      ? Math.min(requestedLimit, 200)
      : Math.min(Math.max(storedDailyGoal, 1), 200);
    setAutoStarted(true);
    setStartLimited(searchParams.has("limit"));
    if (searchParams.get("configured") === "1") {
      try {
        const preserved = JSON.parse(sessionStorage.getItem(`medpruef-study-config:${userId}`) || "null") as QuizConfig | null;
        if (preserved && preserved.examSource === examSource && Array.isArray(preserved.topics) && Array.isArray(preserved.tags)) {
          setConfig(preserved);
          return;
        }
      } catch {}
    }
    // UX-EXM-30: "practise the misses" from an exam result hands over the exact
    // question ids. They are served through the ids filter (never practiceMode=wrong,
    // which is Pro-gated); ids the account cannot read simply do not come back.
    const handedIds = urlExamMismatch ? [] : [...new Set((searchParams.get("ids") || "").split(",").map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 200);
    const start = (count: number, openEnded: boolean, known = false) => {
      setMistakeOpenEnded(openEnded);
      setMistakeCountKnown(known);
      setConfig({
        topics: initialTopic && initialTopic !== "random" && !urlExamMismatch ? [initialTopic] : [],
        tags: [],
        targetCount: handedIds.length > 0 ? handedIds.length : count,
        timeLimitMin: null,
        examDateFrom: null,
        examDateTo: null,
        examSource,
        ...(handedIds.length > 0 ? { filter: "flagged" as const, flaggedIds: handedIds } : {}),
      });
    };
    // Mistake review: the session is the learner's ready mistakes, not the
    // daily goal (a learner with 7 saw "of 20", one with 45 stopped at 20).
    const mistakeReview = practiceMode === "wrong" && handedIds.length === 0 && !searchParams.has("limit");
    if (!mistakeReview) { start(targetCount, false); return; }
    if (searchParams.get("open") !== "1") { start(targetCount, true); return; }
    let cancelled = false;
    const mp = new URLSearchParams({ examSource, state: "open" });
    if (initialTopic && initialTopic !== "random" && !urlExamMismatch) mp.set("topic", initialTopic);
    fetch(`/api/user/mistakes?${mp}`)
      .then(async (res) => {
        const body = res.ok ? await res.json().catch(() => null) as { round?: MistakeRound | null } | null : null;
        return body?.round ?? null;
      })
      .catch(() => null)
      .then((round) => {
        if (cancelled) return;
        mistakeRoundRef.current = round;
        // A question opened from the list is one more when it is not a ready one.
        const plan = planMistakeSession(mistakeRoundTotal(round, initialQuestionId ? [Number(initialQuestionId)] : []));
        start(plan.target || targetCount, !plan.target, Boolean(plan.target));
      });
    return () => { cancelled = true; };
  }, [wantsSetup, initialTopic, config, examSource, searchParams, modeReady, userId, examPreferenceReady, urlExamMismatch, practiceMode, initialQuestionId]);

  useEffect(() => {
    // question_shown measures from the first quiz_start of this page load.
    if (config && modeReady && userId && quizStartAtRef.current === null) quizStartAtRef.current = Date.now();
    if (rolledRef.current) { rolledRef.current = false; return; }
    if (config && modeReady && userId) trackEvent("quiz_start", { practiceMode: effectiveMode, examSource: config.examSource, topics: config.topics, targetCount: config.targetCount, entryPoint: initialQuestionId ? "question-link" : wantsSetup ? "builder" : "practice" });
  }, [config, modeReady, userId, effectiveMode, initialQuestionId, wantsSetup]);

  // a-free-set issue 13: is this learner due the plan prompt after round one?
  const planPromptRef = useRef<"unknown" | "eligible" | "no">("unknown");
  const [planPromptOpen, setPlanPromptOpen] = useState(false);
  // The same answer as state, for the mock exam line: it waits while the prompt may still come.
  const [planPromptAhead, setPlanPromptAhead] = useState(true);
  useEffect(() => {
    if (!userId || userId.startsWith("guest_")) return;
    const free = tierAudience === "free";
    const local = readPlanPromptLocal(userId);
    if (!free || local.alreadyPrompted || local.localOnboarding) { planPromptRef.current = "no"; setPlanPromptAhead(false); return; }
    const controller = new AbortController();
    fetch("/api/user/onboarding-state", { signal: controller.signal, timeoutMs: 8_000 })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (controller.signal.aborted) return;
        planPromptRef.current = planPromptEligible({ free, server: body, ...local }) ? "eligible" : "no";
        setPlanPromptAhead(planPromptRef.current === "eligible");
      })
      .catch(() => { if (!controller.signal.aborted) setPlanPromptAhead(false); });
    return () => controller.abort();
  }, [userId, tierAudience]);

  // a-free-set issue 3: the first question of a session, with the time since
  // quiz_start, so a start that never shows a question becomes visible.
  useEffect(() => {
    if (!question || !config || questionShownRef.current || quizStartAtRef.current === null) return;
    questionShownRef.current = true;
    trackEvent("question_shown", { ms: Date.now() - quizStartAtRef.current, mode: effectiveMode, exam: config.examSource });
  }, [question, config, effectiveMode]);

  // Once config exists, fetch total available pool size for the milestone card
  useEffect(() => {
    if (!config) return;
    const p = new URLSearchParams({ countOnly: "1", examSource: config.examSource });
    if (config.topics.length === 1) p.set("topic", config.topics[0]);
    else if (config.topics.length > 1) p.set("topics", config.topics.join(","));
    if (config.tags.length > 0) p.set("tags", config.tags.join(","));
    if (config.examDateFrom) p.set("examDateFrom", config.examDateFrom);
    if (config.examDateTo) p.set("examDateTo", config.examDateTo);
    // Phase C: exam year narrows the pool — reflect in the milestone count.
    if (config.examYear) p.set("examYear", config.examYear);
    fetch(`/api/questions?${p}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.count) setTopicTotal(d.count);
      })
      .catch(() => {});
  }, [config]);

  const switchLang = (l: Lang) => {
    setLangState(l);
  };

  // ─── Offline → Question adapter ───
  // Converts an IndexedDB `OfflineQuestion` into the quiz's runtime
  // `Question` shape, including the shuffled `options` array produced
  // by `buildMCQFromChoices`. Open-answer fallbacks (no `choices`) are
  // skipped in the offline pipeline for now.
  const offlineToQuestion = useCallback(
    (q: OfflineQuestion): Question | null => {
      const storedChoices = q.choices as StoredChoice[] | null | undefined;
      if (!Array.isArray(storedChoices) || storedChoices.length < 2) {
        return null;
      }
      const options = buildMCQFromChoices(storedChoices, q.explanation);
      return {
        id: q.id,
        topic: q.topic,
        question: q.question,
        answer: q.answer,
        explanation: q.explanation ?? "",
        difficulty: 2,
        exam_dates: q.exam_dates ?? [],
        options: options ?? undefined,
        image_url: q.image_url ?? undefined,
        // Pack images are served from the offline image cache (LX-16).
        image_urls: Array.isArray(q.image_urls) ? q.image_urls : undefined,
      };
    },
    [],
  );

  // ─── Question fetching ───
  const fetchQuestion = useCallback(async (): Promise<Question | null> => {
    if (!config) return null;
    setLoadError(false);
    setLoadErrorReason(null);
    setFreeEmpty(null);
    setMistakesWaiting(null);
    // The round this load belongs to; once it is closed the load changes nothing any more.
    const round = roundRef.current;
    const closed = () => round !== roundRef.current;
    const diag = { mode: effectiveMode, exam: config.examSource, topics: config.topics, examYear: config.examYear, tags: config.tags, filter: config.filter };
    poolEmptyRef.current = false;
    if (config.filter === "flagged" && !(config.flaggedIds || []).some(id => !seenIdsRef.current.includes(id))) {
      poolEmptyRef.current = true;
      return null;
    }

    // Offline branch reads only content explicitly downloaded to this device.
    // History-dependent modes cannot be reconstructed from this content cache.
    // a-fo-08: the same pick serves the sticky pack mode while online.
    const pickFromPack = async (): Promise<PackPick<Question>> => {
      if (effectiveMode === "wrong" || effectiveMode === "review" || config.filter === "unused") {
        return { error: to("quiz_history_needed", lang) };
      }
      try {
        // Content downloaded by another account on this device is never served,
        // and a paid pack waits for an online access check once its date passed.
        if (await ensureOfflineOwner(userId)) storedPackRef.current.forget();
        if (isPackAccessExpired()) {
          storedPackRef.current.forget();
          return { error: to("quiz_pack_expired", lang) };
        }
        const rows = config.topics.length === 1
          ? await getQuestionsByTopic(config.examSource, config.topics[0])
          : await getAllQuestions(config.examSource);
        if (closed()) return { error: null };
        const allowedIds = config.filter === "flagged" ? new Set(config.flaggedIds || []) : null;
        const candidates = rows.filter((row) => {
          if (row.exam_type !== config.examSource) return false;
          if (!Array.isArray(row.choices) || row.choices.length < 2) return false;
          if (config.topics.length > 1 && !config.topics.includes(row.topic)) return false;
          if (config.tags.length && !config.tags.some((tag) => row.tags?.includes(tag))) return false;
          if (config.examDateFrom && !row.exam_dates?.some((date) => date >= config.examDateFrom!)) return false;
          if (config.examDateTo && !row.exam_dates?.some((date) => date <= config.examDateTo!)) return false;
          if (config.examYear && !row.exam_dates?.some((date) => date.startsWith(config.examYear!))) return false;
          if (allowedIds && !allowedIds.has(row.id)) return false;
          if (seenIdsRef.current.includes(row.id) || offlineServedRef.current.has(row.id)) return false;
          return true;
        });
        if (!candidates.length) {
          const noChoices = rows.length > 0 && rows.every((row) => !Array.isArray(row.choices) || row.choices.length < 2);
          return { error: noChoices ? to("quiz_no_choices", lang) : null };
        }
        const index = Math.floor(Math.random() * candidates.length);
        const selected = candidates[index];
        offlineServedRef.current.add(selected.id);
        seenIdsRef.current.push(selected.id);
        const offlineQuestion = offlineToQuestion(selected);
        return offlineQuestion ? { question: offlineQuestion } : { error: to("quiz_no_choices", lang) };
      } catch {
        return { error: to("quiz_none_saved", lang) };
      }
    };
    const showPick = (pick: PackPick<Question>): Question | null => {
      if ("question" in pick) return pick.question;
      if (pick.error) { setLoadError(true); setLoadErrorReason(pick.error); }
      return null;
    };
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      const pick = await pickFromPack();
      return closed() ? null : showPick(offlinePick(pick, to("quiz_offline_next", lang)));
    }

    // a-fo-08: in pack mode the next question comes from the pack, no server
    // read per tap. A pack that cannot serve this selection ends pack mode.
    const packFallback = isQuizPackFallbackEnabled();
    // a-quiz-load-failed-honest: the learner chose the pack after a load error.
    const packChosen = packChosenRef.current;
    const packChosenFirst = packChosenFirstRef.current;
    packChosenFirstRef.current = false;
    if ((packFallback || packChosen) && userId && isPackModeActive(userId)) {
      const pick = await pickFromPack();
      if (closed()) return null;
      if ("question" in pick) { setPackMode(true); return pick.question; }
      if (packChosen) trackEvent("quiz_pack_mode", { state: "leave", reason: "pack_empty" });
      // Right after the tap, a pack that cannot serve this selection says so
      // instead of retrying the server read that just failed.
      if (packChosenFirst) {
        packChosenRef.current = false;
        leavePackMode();
        setPackMode(false);
        return showPick(pick.error ? pick : { error: to("quiz_none_saved", lang) });
      }
    }
    if (packFallback || packChosen) { packChosenRef.current = false; leavePackMode(); setPackMode(false); }
    // A timeout or 5xx moves to the pack when it has a question for this selection.
    const toPack = async (reason: "timeout" | "server" | "network"): Promise<Question | null> => {
      if (!packFallback || !userId) return null;
      const pick = await pickFromPack();
      if (closed() || !("question" in pick)) return null;
      enterPackMode(userId);
      setPackMode(true);
      trackEvent("quiz_pack_mode", { state: "enter", reason });
      return pick.question;
    };

    // a-quiz-load-failed-honest: every failure says what it was (timeout,
    // parse, aborted, offline, network) with its elapsed time, error name and tier.
    // 5 s only when this device holds a pack that can serve; everyone else keeps the 8 s default.
    const hasStoredPack = packFallback && userId ? await storedPackRef.current.get(userId, config.examSource) : false;
    if (closed()) return null;
    const startedAt = Date.now();
    const deadlineMs = questionsDeadlineMs({ flag: packFallback, hasStoredPack, defaultMs: defaultTimeoutFor("/api/questions") });
    const failure = (error: unknown, phase: "fetch" | "parse", status?: number) => ({
      ...diag,
      ...classifyQuizLoadFailure({
        error,
        phase,
        status,
        online: typeof navigator !== "undefined" ? navigator.onLine : undefined,
        elapsedMs: Date.now() - startedAt,
        deadlineMs,
      }),
      tier: tierAudienceRef.current,
    });
    let fetchThrew = false;
    try {
      poolEmptyRef.current = false;
      const params = buildQueryParams(config, userId, seenIdsRef.current, effectiveMode);
      let res: Response;
      try {
        res = await fetch(`/api/questions?${params}`, deadlineMs !== defaultTimeoutFor("/api/questions") ? { timeoutMs: deadlineMs } : undefined);
      } catch (fetchError) {
        fetchThrew = true;
        throw fetchError;
      }
      if (closed()) return null;
      // Free-tier gate: 402 → pro-only practice mode. Client can't recover,
      // only upsell.
      if (res.status === 402) {
        const body = await res.json().catch(() => ({}));
        if (closed()) return null;
        const gate = (body?.gate as string) || "qbank_limit";
        setPaywall({
          kind:
            gate === "spaced_repetition"
              ? "spaced_repetition"
              : gate === "wrong_only"
              ? "wrong_only"
              : "qbank_limit",
        });
        return null;
      }
      if (!res.ok) {
        const fromPack = isServerFailureStatus(res.status) ? await toPack("server") : null;
        if (fromPack) return fromPack;
        const body = await res.json().catch(() => null) as { retryable?: boolean } | null;
        if (closed()) return null;
        trackEvent("quiz_load_failed", { ...diag, status: res.status, reason: body?.retryable ? "retryable" : "http", elapsed_ms: Date.now() - startedAt, tier: tierAudienceRef.current });
        setLoadError(true);
        return null;
      }
      let data: Awaited<ReturnType<Response["json"]>>;
      try {
        data = await res.json();
      } catch (e) {
        if (closed()) return null;
        console.error(e);
        trackEvent("quiz_load_failed", failure(e, "parse", res.status));
        setLoadError(true);
        return null;
      }
      if (closed()) return null;
      const empty = readFreeTopicEmpty(data);
      if (empty) {
        // a-first-five-1104 (NEXT_PUBLIC_TOPIC_ROLL): roll into the next topic with free questions instead of the empty state.
        const rollTo = topicRollEnabled() ? nextRollTopic(empty, config.topics, topicRollsRef.current) : null;
        if (rollTo) {
          topicRollsRef.current += 1;
          setRollNotice({ from: config.topics[0], to: rollTo });
          trackEvent("quiz_topic_roll", { exam: config.examSource, from: config.topics[0], to: rollTo });
          // The roll is not a new start: no second quiz_start, and no resume offer for the new topic mid-run.
          rolledRef.current = true;
          resumeDecidedRef.current = true;
          setConfig({ ...config, topics: [rollTo] });
          return null;
        }
        setFreeEmpty(empty);
        trackEvent("quiz_empty", { ...diag, reason: empty.reason });
        return null;
      }
      // Free-tier gate: 200 with paywallHit → user has answered all free questions.
      if (data && data.paywallHit === true) {
        setPaywall({
          kind: "qbank_limit",
          seen: typeof data.seen === "number" ? data.seen : undefined,
          limit: typeof data.limit === "number" ? data.limit : 150,
        });
        return null;
      }
      if (Array.isArray(data) && data.length > 0) {
        const q = data[0];
        if (q.id) seenIdsRef.current.push(q.id);
        return q;
      }
      if (Array.isArray(data)) {
        poolEmptyRef.current = true;
        setMistakesWaiting(readMistakesWaiting(res.headers));
        trackEvent("quiz_empty", { ...diag, reason: quizEmptyReason(effectiveMode, config) });
        if (config.tags.length === 0 && !config.examYear && config.filter !== "flagged") setServerEmpty(true);
      }
    } catch (e) {
      if (closed()) return null;
      const moveReason = failureMovesToPack(e, failure(e, "fetch").reason, fetchThrew);
      const fromPack = moveReason ? await toPack(moveReason) : null;
      if (fromPack) return fromPack;
      if (closed()) return null;
      console.error(e);
      trackEvent("quiz_load_failed", failure(e, "fetch"));
      setLoadError(true);
    }
    return null;
  }, [config, userId, offlineToQuestion, practiceMode, effectiveMode, lang]);

  // Initial question load (or specific id from search deep-link)
  // ── Resume offer check: runs once per config identity, BEFORE the initial
  // fetch (the initial-load effect below stays gated until this resolves).
  // resumeDecidedRef: once the user picked (resume/fresh), later config
  // identity changes (e.g. the targetCount restore in resumeSession) must
  // not re-offer the same session.
  useEffect(() => {
    if (!config) return;
    if (resumeDecidedRef.current) {
      setResumeGate("cleared");
      return;
    }
    // Study now explicitly means unseen questions. Do not let the generic
    // resume trail override that choice; the separate Continue card remains
    // the deliberate resume entry point.
    const startsFreshUnseenPractice = searchParams.get("practiceMode") === "unseen";
    const s = initialQuestionId || startsFreshUnseenPractice ? null : readStudySession(scope);
    if (s) {
      setResumeOffer(s);
      setResumeGate("offered");
    } else {
      setResumeGate("cleared");
    }
  }, [config, initialQuestionId, scope]);

  const resumeSession = useCallback(() => {
    if (!resumeOffer || !config) return;
    resumeDecidedRef.current = true;
    seenIdsRef.current = resumeOffer.answered.map((a) => a.id);
    answeredTrailRef.current = resumeOffer.answered.slice();
    setQuestionCount(resumeOffer.answered.length);
    const resumedStats = getQuizAttemptStats(resumeOffer.answered);
    setCorrectCount(resumedStats.correct);
    setAttemptCount(resumedStats.attempts);
    setSessionHistory(resumeOffer.answered.filter((a) => !a.revealed).map((a) => ({ correct: a.correct })));
    // A mistakes round goes on with what is ready now, which may be more or fewer than when it was saved.
    const readyNow = mistakeCountKnown ? planMistakeSession(mistakeRoundTotal(mistakeRoundRef.current, resumeOffer.answered.map((a) => a.id))).target : null;
    const target = readyNow ?? resumeOffer.targetCount ?? config.targetCount;
    // The trail goes on under the new length: the copy under the old one would be offered again.
    if (readyNow !== null && target !== config.targetCount) clearStudySession(scope);
    if (!continuousPractice && resumeOffer.answered.length >= target) {
      if (readyNow !== null) setConfig({ ...config, targetCount: target });
      // The saved session already reached its goal — show the terminal card.
      clearStudySession(scope, target);
      setResumeOffer(null);
      setResumeGate("cleared");
      setQuizFinished(true);
      return;
    }
    if (target !== config.targetCount) setConfig({ ...config, targetCount: target });
    setResumeOffer(null);
    setResumeGate("cleared");
    // The initial-load effect now fires with seeded excludeIds and serves
    // the next FRESH question — the learner continues, not restarts.
  }, [resumeOffer, config, scope, continuousPractice, mistakeCountKnown]);

  const startFresh = useCallback(() => {
    resumeDecidedRef.current = true;
    clearStudySession(scope, resumeOffer?.targetCount);
    answeredTrailRef.current = [];
    setResumeOffer(null);
    setResumeGate("cleared");
  }, [scope, resumeOffer]);

  // Initial question load (or specific id from search deep-link)
  useEffect(() => {
    if (!config || question || quizFinished || resumeGate !== "cleared") return;
    if (walled) { setLoading(false); return; }
    let cancelled = false;
    setLoading(true);
    (async () => {
      let q: Question | null = null;
      // The linked question opens the round once; after it the round goes on.
      if (initialQuestionId && !seenIdsRef.current.includes(Number(initialQuestionId))) {
        setLoadError(false);
        try {
          const params = new URLSearchParams({ ids: initialQuestionId, examSource: config.examSource });
          const res = await fetch(`/api/questions?${params}`);
          const data = await res.json();
          if (!res.ok) throw new Error("Question unavailable");
          const empty = readFreeTopicEmpty(data);
          if (empty) setFreeEmpty(empty);
          else if (data && data.paywallHit === true) {
            setPaywall({ kind: "qbank_limit", seen: typeof data.seen === "number" ? data.seen : undefined, limit: typeof data.limit === "number" ? data.limit : 150 });
          } else if (Array.isArray(data) && data.length > 0) {
            q = data[0];
            if (q) seenIdsRef.current.push(q.id);
          } else setLoadError(true);
        } catch { setLoadError(true); }
      } else q = await fetchQuestion();
      if (cancelled) return;
      // Same rule as advance(): a round over a fixed pool whose last load ran here (back online, Retry) ends with its result.
      if (!q && poolRoundOver({ mode: effectiveMode, filter: config.filter, answered: answeredTrailRef.current.length, poolEmpty: poolEmptyRef.current })) setQuizFinished(true);
      setQuestion(q);
      setLoading(false);
      setStartTime(Date.now());
    })();
    return () => {
      cancelled = true;
    };
    // resumeGate IS load-bearing here: the gate starts "checking" while the
    // resume offer is evaluated and only flips to "cleared" after config is
    // set. Without it in deps this effect would never re-run post-flip and
    // the first question would never load (the 09-20 no-questions outage).
  }, [config, fetchQuestion, effectiveMode, initialQuestionId, question, quizFinished, resumeGate, walled, reloadNonce]);

  // Clear the saved trail once the run is over (finished or timed out) so a
  // finished session is never offered again.
  useEffect(() => {
    if (quizFinished) clearStudySession(scope);
  }, [quizFinished, scope]);

  // ─── Time limit countdown ───
  useEffect(() => {
    if (!config?.timeLimitMin || saving || saveError) return;
    setTimeRemaining(prev => prev ?? config.timeLimitMin! * 60);
    const interval = setInterval(() => {
      setTimeRemaining((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          clearInterval(interval);
          setQuizFinished(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [config?.timeLimitMin, saving, saveError]);

  // a-mock-door-1227 (row `mock_door`, off by default): after ten saved answers one quiet
  // line names the mock exam of this bank. Older notices win, the line waits for the next question.
  const mockDoor = useMockDoor({ enabled: Boolean(userId) && !userId.startsWith("guest_") && config !== null && isBehindFreeWall(tierAudience), userId, bank: config?.examSource ?? "" });
  const [primerShowing, setPrimerShowing] = useState(false);
  const planPromptDue = planPromptAhead && config !== null && questionCount >= firstRoundSize(config.targetCount, continuousPractice);
  const olderNotice = milestoneVisible || planPromptOpen || planPromptDue || primerShowing || kafIntroOpen || walled || planRejected || answerRejected
    || saveError || isOffline || packMode || answerQueuedOffline || (question !== null && (reportedId === question.id || keyUpdatedId === question.id));
  const [doorHeldFor, setDoorHeldFor] = useState<number | null>(null);
  useEffect(() => { if (olderNotice) setDoorHeldFor(advanceNonce); }, [olderNotice, advanceNonce]);
  // The topic change line stays for the whole topic: only its first question is left to it.
  const nonceRef = useRef(advanceNonce);
  nonceRef.current = advanceNonce;
  useEffect(() => { if (rollNotice) setDoorHeldFor(nonceRef.current); }, [rollNotice]);
  const noteDoorAnswer = mockDoor.noteAnswer;
  const doorOpen = continuousPractice && doorVisible({ phase: mockDoor.phase, noticeOpen: olderNotice, heldFor: doorHeldFor, question: advanceNonce });

  // ─── Advance to next question ───
  const advance = useCallback(() => {
    if (!config || saving || saveError || !answered || planPromptOpen) return;
    // a-free-set issue 13: a free-intent signup who skipped onboarding gets
    // the exam date and daily goal steps once, after the first round.
    if (planPromptRef.current === "eligible" && userId && questionCount >= firstRoundSize(config.targetCount, continuousPractice)) {
      planPromptRef.current = "no";
      setPlanPromptAhead(false);
      markPlanPrompted(userId);
      setPlanPromptOpen(true);
      return;
    }
    pendingAnswer.current = null;
    setAnswerRejected(false); setPlanRejected(false);
    setAnswerQueuedOffline(false);
    setAnswerQueuedServer(false);
    setAnswerAuthExpired(false);
    // If we've hit the target, show terminal completion card
    if (!continuousPractice && questionCount >= config.targetCount) {
      setQuizFinished(true);
      return;
    }
    revealNextRef.current = true;
    // An older wall (a refused self-grade) says nothing about the next load; left
    // standing it would keep Retry and the return online from asking again.
    setWall(null);
    if (prefetchPaywall.current) {
      // The answer counted; the free sample is used up. The question goes, so the
      // free-limit card stays once the sheet is closed.
      const held = prefetchPaywall.current;
      prefetchPaywall.current = null;
      setPaywall({ kind: "qbank_limit", seen: held.seen, limit: held.limit });
      setQuestion(null);
    } else if (nextQuestion && !seenIdsRef.current.includes(nextQuestion.id)) {
      seenIdsRef.current.push(nextQuestion.id);
      setQuestion(nextQuestion);
      setNextQuestion(null);
    } else {
      setNextQuestion(null);
      // fallback: fetch synchronously if preload didn't finish
      setLoading(true);
      const round = roundRef.current;
      fetchQuestion().then((q) => {
        if (round !== roundRef.current) return;
        if (!q && poolRoundOver({ mode: effectiveMode, filter: config?.filter, answered: questionCount, poolEmpty: poolEmptyRef.current })) setQuizFinished(true);
        setQuestion(q);
        setLoading(false);
      });
    }
    // Bump the nonce so QuestionCard remounts fresh even on a same-id repeat.
    setAdvanceNonce((n) => n + 1);
    setKeyUpdatedId(null);
    setAnswered(false);
    setXpEarned(null);
    setShowXpFloat(false);
    setLastAnswerXp(null);
    setLastReviewDays(null);
    setReportedId(null);
    setStartTime(Date.now());
  }, [nextQuestion, fetchQuestion, questionCount, config, saving, saveError, answered, continuousPractice, planPromptOpen, userId, effectiveMode]);
  const advanceRef = useRef(advance);
  advanceRef.current = advance;

  // UX-PRA-18 (part 1): after a stored report the learner may skip the
  // question: nothing is saved, no XP, no free-cap count; it leaves the session.
  const skipReported = useCallback(() => {
    if (!question || answered || saving || saveError || reportedId !== question.id) return;
    if (!seenIdsRef.current.includes(question.id)) seenIdsRef.current.push(question.id);
    prefetchPaywall.current = null;
    revealNextRef.current = true;
    setReportedId(null);
    setLoading(true);
    const round = roundRef.current;
    const current = () => round === roundRef.current;
    void fetchQuestion().then((q) => {
      if (!current()) return;
      if (!q && poolRoundOver({ mode: effectiveMode, filter: config?.filter, answered: questionCount, poolEmpty: poolEmptyRef.current })) setQuizFinished(true);
      setQuestion(q);
      if (q && !seenIdsRef.current.includes(q.id)) seenIdsRef.current.push(q.id);
    }).catch(() => { if (current()) setLoadError(true); }).finally(() => { if (current()) setLoading(false); });
    setAdvanceNonce((n) => n + 1);
    setStartTime(Date.now());
  }, [question, answered, saving, saveError, reportedId, fetchQuestion, effectiveMode, config?.filter, questionCount]);

  // UX-PRA-46: prefetch the next question once the current answer is saved
  // (after the save on slow or data-saver connections too, so the save goes
  // first). A prefetch never marks a question seen and never counts toward
  // the free cap; a paywall answer is held until the learner presses Next.
  const prefetchToken = useRef(0);
  const prefetchPaywall = useRef<{ seen?: number; limit?: number } | null>(null);
  useEffect(() => {
    if (!config || !question || !answered || saving || saveError || nextQuestion || quizFinished) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    if (packMode) return; // a-fo-08: no server read per tap in pack mode
    if (!continuousPractice && questionCount >= config.targetCount) return;
    if (config.filter === "flagged") return;
    const token = ++prefetchToken.current;
    const controller = new AbortController();
    const exclude = seenIdsRef.current.includes(question.id) ? seenIdsRef.current : [...seenIdsRef.current, question.id];
    const params = buildQueryParams(config, userId, exclude, effectiveMode);
    void fetch(`/api/questions?${params}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (token !== prefetchToken.current) return;
        if (data && data.paywallHit === true) {
          prefetchPaywall.current = { seen: typeof data.seen === "number" ? data.seen : undefined, limit: typeof data.limit === "number" ? data.limit : 150 };
          return;
        }
        const item = Array.isArray(data) ? (data[0] as Question | undefined) : undefined;
        if (item?.id && !seenIdsRef.current.includes(item.id)) setNextQuestion(item);
      })
      .catch(() => { /* a failed prefetch just means Next fetches as before */ });
    return () => controller.abort();
  }, [config, question, answered, saving, saveError, nextQuestion, quizFinished, continuousPractice, questionCount, userId, effectiveMode, packMode]);

  // Flag on: read the stored-pack state early so the first load can pick its deadline without waiting.
  useEffect(() => {
    if (!isQuizPackFallbackEnabled() || !userId || !config) return;
    void storedPackRef.current.prefetch(userId, config.examSource);
  }, [userId, config]);

  // a-quiz-load-failed-honest: on a load error, count the questions this
  // device holds for the bank (owner checked first) for the pack button.
  const loadHonest = quizLoadHonestEnabled();
  useEffect(() => {
    if (!loadHonest || !loadError || tierAudience !== "pro" || !userId || !config) { setPackStored(null); return; }
    let stopped = false;
    void (async () => {
      try {
        await ensureOfflineOwner(userId);
        // Same scope as pickFromPack: one topic reads that topic only.
        const n = isPackAccessExpired() ? 0 : config.topics.length === 1
          ? (await getQuestionsByTopic(config.examSource, config.topics[0])).length
          : await countQuestions(config.examSource);
        if (!stopped) setPackStored(n);
      } catch {
        if (!stopped) setPackStored(0);
      }
    })();
    return () => { stopped = true; };
  }, [loadHonest, loadError, tierAudience, userId, config]);

  // a-fo-08: one background probe every 30 s while in pack mode; the first
  // healthy answer (or the end of the 10 minutes) returns to server questions.
  useEffect(() => {
    if (!packMode) return;
    let stopped = false;
    const timer = setInterval(() => {
      if (!userId || !isPackModeActive(userId)) { setPackMode(false); return; }
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      void fetch("/api/health/db", { cache: "no-store", skipAuthRedirect: true, timeoutMs: QUIZ_FETCH_DEADLINE_MS })
        .then((r) => r.ok, () => false)
        .then((ok) => {
          if (!ok || stopped) return;
          leavePackMode();
          setPackMode(false);
          trackEvent("quiz_pack_mode", { state: "leave", reason: "probe" });
        });
    }, PACK_PROBE_INTERVAL_MS);
    return () => { stopped = true; clearInterval(timer); };
  }, [packMode, userId]);

  // UX-PRA-46: a load that takes longer than 4 s says so and offers a retry.
  const [slowLoad, setSlowLoad] = useState(false);
  useEffect(() => {
    if (!loading) { setSlowLoad(false); return; }
    const timer = setTimeout(() => setSlowLoad(true), 4000);
    return () => clearTimeout(timer);
  }, [loading]);

  // UX-PRA-51: one unique document title per screen.
  useEffect(() => {
    if (!question || quizFinished) return;
    document.title = `${t("a23_quiz_title", lang).replace("{n}", String(questionCount + (answered ? 0 : 1)))} | MedPrüf`;
  }, [question, quizFinished, questionCount, answered, lang]);

  // ─── Keyboard: N / → for next ───
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Use shared keyboard guard — covers typing in inputs/textareas
      // AND any key inside a dialog overlay. Closes the regression
      // where typing "n" in the FeedbackWidget while on /quiz would
      // advance to the next question and close the dialog
      // (review-2026-04-26-A1).
      if (shouldIgnoreGlobalKey(e) || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !studyShortcutsEnabled()) return;
      if ((e.key === "n" || e.key === "ArrowRight") && answered && !quizFinished) {
        e.preventDefault();
        advance();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [answered, advance, quizFinished]);

  // ─── Answer handler ───
  useEffect(() => { setAnswerRejected(false); setPlanRejected(false); selfGradedRef.current = null; selfGradeRequestRef.current = null; }, [question?.id, advanceNonce]);
  useEffect(() => { if (answerRejected) document.querySelector<HTMLButtonElement>("[data-next-question]")?.focus(); }, [answerRejected]);

  const handleAnswer = useCallback(
    async (isCorrect: boolean, selectedIndexes: number[] = []) => {
      if (!question || answered || planRejected || paywall) return;
      if (saveInFlight.current) return;
      saveInFlight.current = true;
      setSaving(true);
      setSaveError(false);
      if (!pendingAnswer.current) pendingAnswer.current = { correct: isCorrect, selected: selectedIndexes, requestId: crypto.randomUUID() };
      // a-stability: the live response status; null = no response (network failure or timeout).
      let liveStatus: number | null = null;
      // a-fo-07: the key this answer was graded against (source options as delivered, never display text).
      const keyFingerprint = answerKeyFingerprint(question.id, question.options);
      // Open-answer reveal is navigation progress, not an answer attempt.
      // Keep it out of answer_history and the XP ledger instead of sending
      // isCorrect=true with an empty response to the authoritative RPC.
      const revealedWithoutAttempt = isUnscoredAnswerReveal(isCorrect, selectedIndexes);
      // Set once the answer is saved or safely queued: every such answer counts
      // below, once, whichever way it got there. null = not saved, nothing counts.
      let data: { saved: boolean; xp: number; gamification?: Record<string, unknown> | null; review?: { intervalDays?: number } | null } | null = null;
      try {
        if (revealedWithoutAttempt) {
          data = { saved: true, xp: 0 };
        } else if (typeof navigator !== "undefined" && !navigator.onLine) {
          const userAnswer = selectedIndexes
            .map((index) => question.options?.[index]?.text)
            .filter((text): text is string => Boolean(text))
            .join(" | ");
          if (!userId || !userAnswer) throw new Error("Cannot queue an anonymous or empty offline answer");
          await queuePendingAnswer({
            id: pendingAnswer.current.requestId,
            userId,
            questionId: question.id,
            userAnswer,
            isCorrect,
            timeSpentMs: Date.now() - startTime,
            keyFingerprint,
          });
          data = { saved: false, xp: 0 };
          setAnswerQueuedOffline(true);
        } else {
          const packAnswerTimeout = answerTimeoutMs({ flag: isQuizPackFallbackEnabled(), packMode });
          const res = await fetch("/api/answer", {
            method: "POST",
            skipAuthRedirect: true,
            ...(packAnswerTimeout !== undefined ? { timeoutMs: packAnswerTimeout } : {}),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              userId,
              requestId: pendingAnswer.current.requestId,
              questionId: question.id,
              isCorrect,
              userAnswer: selectedIndexes
                .map((index) => question.options?.[index]?.text)
                .filter((text): text is string => Boolean(text))
                .join(" | ") || null,
              timeSpentMs: Date.now() - startTime,
              keyFingerprint,
            }),
          });
          liveStatus = res.status;
          if (res.status === 402) {
            const rejection = await res.json().catch(() => ({}));
            setPlanRejected(true);
            // a-fo-08: the allowance is reached; pack questions would only hit it again.
            if (isQuizPackFallbackEnabled() || packChosenRef.current) { packChosenRef.current = false; leavePackMode(); setPackMode(false); }
            // Server-side free allowance reached (e.g. a trial ended mid-
            // session): show the upgrade prompt instead of a save error.
            pendingAnswer.current = null;
            setPaywall({ kind: "qbank_limit", limit: typeof rejection.limit === "number" ? rejection.limit : undefined });
            return;
          }
          if (res.status === 409) {
            const rejection = await res.clone().json().catch(() => null) as { error?: unknown } | null;
            if (rejection?.error === QUESTION_CHANGED_ERROR && config) {
              // The answer key changed after this copy was served: nothing was
              // written. Load the current version and let the learner answer again.
              const fresh = await fetch(`/api/questions?${new URLSearchParams({ ids: String(question.id), examSource: config.examSource })}`)
                .then(async (r) => (r.ok ? await r.json() : null))
                .then((rows) => (Array.isArray(rows) && rows[0]?.id === question.id ? rows[0] as Question : null))
                .catch(() => null);
              // Loop guard: a reload with the same key would only be refused again.
              if (fresh && answerKeyFingerprint(fresh.id, fresh.options) !== keyFingerprint) {
                pendingAnswer.current = null;
                setKeyUpdatedId(question.id);
                setQuestion(fresh);
                setAdvanceNonce((n) => n + 1);
                setStartTime(Date.now());
                return;
              }
            }
          }
          if (res.status === 404 || res.status === 409) {
            pendingAnswer.current = null;
            setAnswerRejected(true);
            setAnswered(true);
            return;
          }
          if (res.status === 401) setAnswerAuthExpired(true);
          if (res.status === 401 || res.status >= 500) {
            const userAnswer = selectedIndexes.map(index => question.options?.[index]?.text).filter(Boolean).join(" | ");
            if (!userId || !userAnswer) throw new Error("Cannot queue answer");
            await queuePendingAnswer({ id: pendingAnswer.current.requestId, userId, questionId: question.id, userAnswer, isCorrect, timeSpentMs: Date.now() - startTime, keyFingerprint });
            setAnswerQueuedOffline(true);
            if (res.status >= 500) { setAnswerQueuedServer(true); requestAnswerSync(); }
            data = { saved: false, xp: 0 };
          } else {
          if (!res.ok) throw new Error("Answer was not confirmed saved");
          const confirmed = await res.json();
          if (confirmed?.saved !== true) throw new Error("Answer save was not confirmed");
          data = confirmed;
          }
        }
      } catch (e) {
        console.error(e);
        const userAnswer = selectedIndexes.map(index => question.options?.[index]?.text).filter(Boolean).join(" | ");
        // A real refusal (400, 403, 413...) is not queued: replaying it cannot succeed.
        if (pendingAnswer.current && userId && userAnswer && isRetryableSaveStatus(liveStatus)) {
          try {
            await queuePendingAnswer({ id: pendingAnswer.current.requestId, userId, questionId: question.id, userAnswer, isCorrect, timeSpentMs: Date.now() - startTime, keyFingerprint });
            setAnswerQueuedOffline(true);
            data = { saved: false, xp: 0 };
            // A timeout or failed request while online: same request id, sent again soon.
            if (typeof navigator === "undefined" || navigator.onLine !== false) { setAnswerQueuedServer(true); requestAnswerSync(); }
          } catch { setSaveError(true); }
        } else setSaveError(true);
      } finally {
        saveInFlight.current = false;
        setSaving(false);
      }
      if (!data) return;
      if (!revealedWithoutAttempt) noteDoorAnswer(data.saved);
      pendingAnswer.current = null;
      setAnswered(true);
      const newCount = questionCount + 1;
      setQuestionCount(newCount);
      if (!revealedWithoutAttempt) {
        if (gradeSelection(question.options || [], selectedIndexes).state === "partial") setPartialAnswerCount(count => count + 1);
        setAttemptCount((count) => count + 1);
        if (isCorrect) setCorrectCount((c) => c + 1);
        setSessionHistory((prev) => [...prev, { correct: isCorrect }]);
        recordAnswer(question.topic, isCorrect);
      }
      // Persist the answered trail so a reload/break resumes instead of
      // restarting from question 1 (the exact bug Munir reported).
      answeredTrailRef.current.push({ id: question.id, correct: isCorrect, ...(revealedWithoutAttempt ? { revealed: true } : {}) });
      writeStudySession(scope, config!.targetCount, answeredTrailRef.current);
      if (!revealedWithoutAttempt) trackEvent("question_answer", {
        questionId: question.id,
        topic: question.topic,
        isCorrect,
        timeSpent: Date.now() - startTime,
        examSource: config?.examSource,
        practiceMode: effectiveMode,
        entryPoint: initialQuestionId ? "question-link" : wantsSetup ? "builder" : "practice",
      });
      if (!revealedWithoutAttempt) trackFunnelEvent("first_answer", { exam: config?.examSource || "unknown" }, { once: true });

      // Trigger milestone card every 20 questions (unless this is also the final)
      if (config && newCount % 20 === 0 && (continuousPractice || newCount < config.targetCount)) {
        setMilestoneVisible(true);
        setTimeout(() => setMilestoneVisible(false), 8000);
      }
        setLastAnswerXp(data.saved ? data.xp : null);
        setLastReviewDays(data.saved && typeof data.review?.intervalDays === "number" ? data.review.intervalDays : null);
        if (data.xp > 0) setTotalXpSession(p => p + data.xp);
        if (data.xp > 0 && isCorrect) {
          setXpEarned(data.xp);
          setShowXpFloat(true);
          setTimeout(() => setShowXpFloat(false), 1500);
        }
        // Update stored session with fresh gamification so home page reflects changes.
        // Goes through `storeSession` so the `user` blob is re-sanitized against
        // SAFE_USER_FIELDS — protects against a stale localStorage record that
        // predates the password_hash strip.
      if (data.gamification) {
          try {
            const sess = JSON.parse(localStorage.getItem('medpruef_session') || '{}');
            if (sess.gamification && sess.user) {
              storeSession({
                user: sess.user,
                gamification: { ...sess.gamification, ...data.gamification },
              });
            }
          } catch {} // non-critical
        }
    },
    [question, answered, userId, startTime, config, questionCount, scope, effectiveMode, initialQuestionId, wantsSetup, continuousPractice, planRejected, paywall, packMode, noteDoorAnswer]
  );

  // a-open-answer-fix-1123 (OPEN_ANSWER_SELF_GRADE_ENABLED): the tap after an open-answer
  // reveal. The reveal itself already counted for navigation and sent nothing; this adds
  // the attempt. true = saved or queued (or the paywall took over), false = tap again.
  const handleSelfGrade = useCallback(async (known: boolean): Promise<boolean> => {
    if (!question || !answered) return false;
    if (selfGradedRef.current === question.id) return true;
    const round = roundRef.current;
    const sending = submitSelfGrade(
      { userId, requestId: selfGradeRequestId(selfGradeRequestRef, question.id), questionId: question.id, known, timeSpentMs: Date.now() - startTime, keyFingerprint: answerKeyFingerprint(question.id, question.options) },
      {
        online: typeof navigator === "undefined" || navigator.onLine,
        post: (body) => fetch("/api/answer", { method: "POST", skipAuthRedirect: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
        queue: queuePendingAnswer,
        isRetryable: isRetryableSaveStatus,
      },
    );
    // Next never waits for the save: a late result must not mark the card shown by then.
    const sentFor = selfGradeRequestRef.current;
    const outcome = await sending;
    if (outcome.state === "queued" && outcome.serverQueued) requestAnswerSync();
    // Saved or queued for a round that has been closed meanwhile: the next one counts nothing of it.
    if (round !== roundRef.current) return true;
    const sameCard = selfGradeRequestRef.current === sentFor;
    if (outcome.state === "paywall") {
      setPlanRejected(true);
      setPaywall({ kind: "qbank_limit", limit: outcome.limit });
      return true;
    }
    if (outcome.state === "refused" || outcome.state === "failed") return false;
    if (sameCard) selfGradedRef.current = question.id;
    if (outcome.state === "queued") {
      if (sameCard) setAnswerQueuedOffline(true);
      if (sameCard && outcome.authExpired) setAnswerAuthExpired(true);
      if (outcome.serverQueued) { if (sameCard) setAnswerQueuedServer(true); requestAnswerSync(); }
    }
    noteDoorAnswer(outcome.state === "saved");
    setAttemptCount((count) => count + 1);
    if (known) setCorrectCount((c) => c + 1);
    setSessionHistory((prev) => [...prev, { correct: known }]);
    recordAnswer(question.topic, known);
    const entry = answeredTrailRef.current.find((e) => e.id === question.id);
    if (entry) { entry.correct = known; delete entry.revealed; }
    writeStudySession(scope, config!.targetCount, answeredTrailRef.current);
    trackEvent("question_answer", {
      questionId: question.id, topic: question.topic, isCorrect: known, selfGrade: true,
      timeSpent: Date.now() - startTime, examSource: config?.examSource, practiceMode: effectiveMode,
      entryPoint: initialQuestionId ? "question-link" : wantsSetup ? "builder" : "practice",
    });
    trackFunnelEvent("first_answer", { exam: config?.examSource || "unknown" }, { once: true });
    if (outcome.state === "saved") {
      if (sameCard) {
        setLastAnswerXp(outcome.xp);
        setLastReviewDays(typeof outcome.review?.intervalDays === "number" ? outcome.review.intervalDays : null);
      }
      if (outcome.xp > 0) setTotalXpSession((p) => p + outcome.xp);
      if (outcome.gamification) {
        try {
          const sess = JSON.parse(localStorage.getItem("medpruef_session") || "{}");
          if (sess.gamification && sess.user) storeSession({ user: sess.user, gamification: { ...sess.gamification, ...outcome.gamification } });
        } catch {} // non-critical
      }
    }
    return true;
  }, [question, answered, userId, startTime, config, scope, effectiveMode, initialQuestionId, wantsSetup, noteDoorAnswer]);

  useEffect(() => {
    if (!saving && !saveError) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const blockNavigation = (event: MouseEvent) => {
      if ((event.target as Element)?.closest('a[href]')) { event.preventDefault(); event.stopPropagation(); }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", blockNavigation, true);
    return () => { window.removeEventListener("beforeunload", warn); document.removeEventListener("click", blockNavigation, true); };
  }, [saving, saveError]);

  const restart = () => {
    roundRef.current += 1;
    // The next round comes from the builder or a new automatic start; neither inherits this one's kind.
    setAutoStarted(false);
    setMistakeOpenEnded(false);
    setMistakeCountKnown(false);
    setMistakesWaiting(null);
    offlineServedRef.current = new Set();
    setLoading(false);
    setLoadError(false);
    setLoadErrorReason(null);
    setPartialAnswerCount(0);
    prefetchPaywall.current = null;
    revealNextRef.current = false;
    setKeyUpdatedId(null);
    setQuestion(null);
    setNextQuestion(null);
    setAnswered(false);
    setQuestionCount(0);
    setAttemptCount(0);
    setCorrectCount(0);
    setAnswerQueuedOffline(false);
    setAnswerQueuedServer(false);
    setAnswerAuthExpired(false);
    setTotalXpSession(0);
    setSessionHistory([]);
    setQuizFinished(false);
    setMilestoneVisible(false);
    answeredTrailRef.current = [];
    seenIdsRef.current = [];
    clearStudySession(scope);
    resumeDecidedRef.current = true;
    setConfig(null); // back to setup
  };

  // "Üben" on a finished round opens the builder: the page stays mounted, so the address alone changed nothing.
  const restartRef = useRef(restart);
  restartRef.current = restart;
  const inSetup = useRef(wantsSetup);
  useEffect(() => {
    const entered = wantsSetup && !inSetup.current;
    inSetup.current = wantsSetup;
    if (entered && quizFinished) restartRef.current();
  }, [wantsSetup, quizFinished]);

  const sessionAccuracy = attemptCount > 0 ? Math.round((correctCount / attemptCount) * 100) : 0;

  // ─── Setup screen ───
  // ?setup=1 → CreateTestBuilder (Phase C full customization flow).
  // Legacy QuizSetup is kept for backward compat; it's no longer reachable
  // via the normal ?setup=1 path but remains importable for any future use.
  // No saved exam yet: the learner picks before any study starts (ONB-49).
  useQuizScreenLog({ quizFinished, resumeGate, resumeOffer, loading, question, loadError });
  if (userId && examResolution.status === "needs-picker") {
    return (
      <>
        <ExamSelector lang={lang} onSelect={async (id) => { setExamPickError(false); if (!(await switchExam(id))) setExamPickError(true); }} />
        {examPickError && (
          <p role="alert" className="fixed inset-x-4 bottom-6 z-[60] mx-auto max-w-md rounded-xl border border-[var(--mp-border)] bg-[var(--mp-surface-raised)] p-3 text-center text-sm text-[var(--mp-fg)]">
            {lang === "de" ? "Auswahl nicht gespeichert. Bitte erneut versuchen." : "Choice not saved. Please try again."}
          </p>
        )}
      </>
    );
  }

  if (!config) {
    // Deep links from Study now, topic cards, and other instant-practice
    // entry points resolve auth and the saved exam preference before building
    // their config. Do not briefly show the quiz builder while those requests
    // are pending. The builder is only an explicit `?setup=1` destination,
    // and it waits for the confirmed exam like every other entry.
    if (!wantsSetup || !examPreferenceReady) {
      return (
        <div
          className="flex min-h-screen items-center justify-center bg-[var(--mp-surface-sunken)] px-4"
          data-quiz-initializing="true"
          role="status"
          aria-label={lang === "de" ? "Lernsitzung wird vorbereitet" : "Preparing your study session"}
        >
          <BrandedLoader />
          <span className="sr-only">{lang === "de" ? "Lernsitzung wird vorbereitet" : "Preparing your study session"}</span>
        </div>
      );
    }
    return (
      <div className="app-layout">
        <Sidebar lang={lang} userId={userId} />
        <main className="main-content safe-area-top safe-area-bottom min-h-screen">
        <PartialTranslationNote />
          <div className="px-4 lg:px-8 pt-4 flex items-center justify-between">
            <Link
              href="/"
              className="flex items-center gap-1.5 text-[var(--mp-fg-subtle)] hover:text-[var(--mp-fg)] transition-colors text-sm"
            >
              ← {t("back_home", lang)}
            </Link>
            <div className="flex items-center gap-2">
              <ThemeToggle />
              <LanguageToggle lang={lang} onChange={switchLang} />
            </div>
          </div>
          {wantsSetup ? (
            // Phase C: full builder with mode/filter/year/name customization.
            <CreateTestBuilder
              lang={lang}
              examSource={examSource}
              initialFilter={searchParams.get("filter") === "flagged" ? "flagged" : undefined}
              onStart={(c) => {
                // Timed mode routes to /exam (the existing deferred-grading
                // simulator) rather than the tutor quiz player. Carry over
                // the topic / count / filter state as URL params.
                if (c.quizMode === "timed") {
                  const p = new URLSearchParams({ examSource: c.examSource });
                  if (c.topics.length > 0) p.set("topics", c.topics.join(","));
                  if (c.targetCount && c.targetCount < 9999)
                    p.set("limit", String(c.targetCount));
                  if (c.filter && c.filter !== "all")
                    p.set("practiceMode",
                      c.filter === "unused"    ? "unseen"
                      : c.filter === "incorrect" ? "wrong"
                      : "all"
                    );
                  if (c.filter === "flagged" && c.flaggedIds && c.flaggedIds.length > 0)
                    p.set("ids", c.flaggedIds.join(","));
                  if (c.examYear) p.set("examYear", c.examYear);
                  if (c.timeLimitMin) p.set("timeLimitMin", String(c.timeLimitMin));
                  router.push(`/exam?${p.toString()}`);
                  return;
                }
                setConfig(c);
              }}
              onCancel={() => window.history.back()}
            />
          ) : (
            // Fallback: minimal QuizSetup (topic + count + time) for
            // legacy entry points that land on the setup screen without ?setup=1.
            <QuizSetup
              lang={lang}
              examSource={examSource}
              initialTopic={initialTopic}
              onStart={(c) => setConfig(c)}
            />
          )}
          {/* No Sidebar and no Mehr sheet on /quiz from 1025 px: the support entry sits in the page. */}
          <div className="hidden min-[1025px]:block empty:hidden px-4 pb-4"><SupportChatEntry lang={lang} className="!flex mx-auto max-w-xs" /></div>
        </main>
        <BottomNav lang={lang} userId={userId} />
      </div>
    );
  }

  const progressPct = config.targetCount > 0
    ? Math.min(100, Math.round((questionCount / config.targetCount) * 100))
    : 0;
  // a-paywall-deadend-fix: which screen a question-less quiz shows (flag off = legacy).
  const emptyView = quizEmptyView({ enabled: freeWallUpgradeEnabled(), loadError, wall, freeTopicEmpty: freeEmpty !== null, serverEmpty, audience: tierAudience });

  const doorLine = doorOpen && (
    <MockDoorLine
      lang={mockDoorLang(getUiLang(), lang)}
      bank={config.examSource}
      place="open_practice"
      alreadyShown={mockDoor.shown.includes("open_practice")}
      onShown={mockDoor.onShown}
      onOpen={mockDoor.onOpen}
      onClose={mockDoor.onClose}
    />
  );

  // ─── Quiz screen ───
  return (
    <div className="app-layout">
      <Sidebar lang={lang} userId={userId} />

      <main className="main-content safe-area-top safe-area-bottom flex flex-col min-h-screen bg-[var(--mp-surface-sunken)] mp-quiz-main">
        <h1 className="sr-only">{t("a23_quiz_title", lang).replace("{n}", String(questionCount + (answered ? 0 : 1)))}</h1>
        <PartialTranslationNote />
        {examResolution.status === "ready" && examResolution.urlMismatch && (
          <ExamMismatchNotice lang={lang} active={examResolution.exam} linked={examResolution.urlMismatch} onSwitch={switchExam} />
        )}
        {/* ── Distraction-free quiz top bar (approved 02-quiz design) ──
            Close → home/setup · mono progress counter with teal current-
            index · optional timer · flag. Theme/lang toggles deliberately
            do NOT live on this focus surface. The fill is the one blessed
            decorative spark here (viridian→teal + glow). */}
        <QuizTopBar
          lang={lang}
          current={continuousPractice
            ? questionCount + (answered ? 0 : 1)
            : Math.min(questionCount + (answered ? 0 : 1), config.targetCount)}
          total={continuousPractice ? null : config.targetCount}
          progressPct={progressPct}
          timeLabel={
            timeRemaining !== null
              ? `${Math.floor(timeRemaining / 60)}:${String(timeRemaining % 60).padStart(2, "0")}`
              : null
          }
          timeUrgent={timeRemaining !== null && timeRemaining < 60}
          onClose={() => {
            if (saving || saveError) return;
            if (studyBack) router.push(studyBack.href);
            else if (autoStarted) router.push("/");
            else restart();
          }}
        />
        {/* UX-2 (2026-07-04): the top-bar bookmark was removed as a duplicate of
            the QuestionActions star (both wrote medpruef_favorites). The star,
            grouped with the other per-question actions, is now the single
            bookmark on both mobile and desktop. */}

        <section className="px-4 lg:px-8 py-3 border-b border-[var(--mp-border)]" aria-label={lang === "de" ? "Lernmodus" : "Study mode"}>
          <div className="max-w-3xl mx-auto space-y-2">
            <label className="text-[13px] font-semibold flex items-center gap-3 w-full">
              {t("a23_mode_label", lang)}
              <select className="rounded-lg border border-[var(--mp-border-control)] bg-[var(--mp-surface)] p-2 text-sm min-w-0 flex-1 sm:flex-none max-w-full min-h-11" value={effectiveMode}
                disabled={saving || saveError}
                onChange={(event) => {
                  const mode = event.target.value as PracticeMode;
                  try { localStorage.setItem(`medpruef-study-mode:${userId}:${examSource}`, mode); } catch {}
                  // A count sized from ready mistakes is not a goal for another mode.
                  const goal = Math.min(Math.max(getStoredSession()?.user?.daily_goal || 20, 1), 200);
                  const carriedCount = mistakeCountKnown ? goal : config.targetCount;
                  const nextConfig = { ...config, filter: undefined, flaggedIds: undefined, targetCount: carriedCount };
                  try { sessionStorage.setItem(`medpruef-study-config:${userId}`, JSON.stringify(nextConfig)); } catch {}
                  const params = new URLSearchParams({ examSource: config.examSource, practiceMode: mode });
                  if (config.topics.length === 1) params.set("topic", config.topics[0]);
                  if (mode === "wrong") {
                    // Counted from the learner's ready mistakes on arrival, no fixed limit.
                    params.set("open", "1");
                  } else {
                    params.set("configured", "1");
                    if (mode !== "unseen" || searchParams.has("limit") || !autoStarted) {
                      params.set("limit", String(carriedCount));
                    }
                  }
                  window.location.assign(`/quiz?${params}`);
                }}>
                {/* UX-PRA-11/12 (interim, native select): mode names from one
                    source; Pro modes say so in text for free accounts. */}
                <option value="unseen">{t("a23_mode_unseen", lang)}</option>
                <option value="wrong">{t("a23_mode_wrong", lang)}{tierLive === "free" && roleLive !== "admin" ? ` (${t("a23_mode_pro", lang)})` : ""}</option>
                <option value="review">{t("a23_mode_review", lang)}{tierLive === "free" && roleLive !== "admin" ? ` (${t("a23_mode_pro", lang)})` : ""}</option>
                <option value="all">{t("a23_mode_all", lang)}</option>
              </select>
            </label>
            <p className="text-[13px] text-[var(--mp-fg-muted)]" aria-live="polite">
              {continuousPractice
                ? t("a23_quiz_session_open", lang).replace("{n}", String(questionCount))
                : t(mistakeCountKnown ? "a23_quiz_session_mistakes" : "a23_quiz_session_goal", lang).replace("{n}", String(questionCount)).replace("{total}", String(config.targetCount))}
            </p>
            <Link className="text-xs underline" href={`/mistakes?examSource=${encodeURIComponent(config.examSource)}${config.topics.length === 1 ? `&topic=${encodeURIComponent(config.topics[0])}` : ""}`}>
              {lang === "de" ? "Fehlerliste ansehen" : "View mistake list"}
            </Link>
            <div><OfflinePackEntry lang={lang} examType={config.examSource} userId={userId || null} variant="link" /></div>
            <PharmaMcNote examSource={config.examSource} userId={userId || null} lang={lang} topics={config.topics} />
          </div>
        </section>

        {/* Offline banner — appears when navigator.onLine === false.
            Flags that answers queue locally until reconnect. */}
        {isOffline && (
          <div className="px-4 lg:px-8 pt-1 flex-shrink-0">
            <div
              role="status"
              aria-live="polite"
              className="flex items-start gap-2 px-3 py-2 rounded-lg border text-xs font-medium"
              style={{
                background: "var(--mp-warning-bg, rgba(244, 162, 97, 0.14))",
                color: "var(--mp-status-warning, #F4A261)",
                borderColor:
                  "var(--mp-warning-border, rgba(244, 162, 97, 0.35))",
              }}
            >
              <CloudOff className="w-4 h-4 flex-shrink-0 mt-0.5" aria-hidden />
              <div className="min-w-0">
                <p className="font-semibold">{to("quiz_banner_title", lang)}</p>
                <p className="text-xs opacity-90 mt-0.5">{to("quiz_banner_body", lang)}</p>
              </div>
            </div>
          </div>
        )}

        {/* a-fo-08: quiet note while questions come from the downloaded pack. */}
        {packMode && !isOffline && (
          <p role="status" data-testid="quiz-pack-mode" className="px-4 lg:px-8 pt-1 text-xs font-medium flex-shrink-0" style={{ color: "var(--mp-fg-muted)" }}>
            {to("quiz_pack_mode", lang)}
          </p>
        )}

        {/* Main canvas — full available width with side rails on desktop */}
        <div className="flex-1 w-full px-4 lg:px-8 py-4">
          <div className="max-w-7xl mx-auto flex gap-6 lg:gap-8 items-start relative">
            {/* Left rail (desktop only, decorative spacer + future expansion) */}
            <aside className="hidden xl:block w-16 flex-shrink-0" />

            {/* Center column — question or final completion card */}
            <div className="flex-1 min-w-0 max-w-3xl mx-auto relative">
              {/* Floating XP */}
              {showXpFloat && xpEarned !== null && (
                <div className="absolute -top-2 right-2 z-20 pointer-events-none">
                  <span className="xp-animation inline-block text-[var(--mp-status-warning)] font-bold font-mono text-2xl drop-shadow">
                    +{xpEarned} XP
                  </span>
                </div>
              )}

              <OfflineSyncNotice lang={lang} />
              {rollNotice && config.topics.length === 1 && config.topics[0] === rollNotice.to && !quizFinished && (
                <p role="status" data-testid="topic-roll-notice" className="mp-card mb-4 p-3 text-sm text-[var(--mp-fg-muted)]">{topicRollLine(rollNotice.from, rollNotice.to, lang)}</p>
              )}
              {(saving || saveError) && <div role="status" className="card p-4 mb-4 text-sm">
                {saving ? (lang === "de" ? "Antwort wird gespeichert…" : "Saving your answer…") : (lang === "de" ? "Antwort noch nicht als gespeichert bestätigt. Bitte erneut versuchen, bevor Sie weitergehen." : "Your answer has not been confirmed saved. Retry before continuing.")}
                {saveError && <button className="mp-btn mp-btn--primary mt-2" onClick={() => { const pending = pendingAnswer.current; if (pending) void handleAnswer(pending.correct, pending.selected); }}>{lang === "de" ? "Speichern erneut versuchen" : "Retry saving"}</button>}
              </div>}
              {quizFinished ? (
                <FinalCompletionCard
                  lang={lang}
                  correctCount={correctCount}
                  questionCount={attemptCount}
                  targetCount={continuousPractice ? null : config.targetCount}
                  totalXp={totalXpSession}
                  partialCount={partialAnswerCount}
                  topicTotal={topicTotal}
                  practiceMode={effectiveMode}
                  onRestart={restart}
                  studyBack={studyBack}
                  starter={searchParams.get("starter") === "1"}
                  examType={config.examSource}
                  topics={config.topics}
                  signedIn={Boolean(userId) && !userId.startsWith("guest_")}
                  mockDoor={mockDoor}
                />
              ) : resumeGate === "offered" && resumeOffer ? (
                // Resume prompt: a saved session for this exam + filter exists.
                <div className="card p-5 mb-4">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <p className="font-semibold text-[var(--mp-fg)] text-sm mb-0.5">
                        {lang === "de" ? "Sitzung fortsetzen?" : "Resume your session?"}
                      </p>
                      <p className="text-xs text-[var(--mp-fg-subtle)]">
                        {resumeOffer.answered.length}{" "}
                        {lang === "de"
                          ? "Fragen in dieser Sitzung bereits beantwortet. Sie machen dort weiter, wo Sie aufgehört haben."
                          : "questions already answered in this session. You continue where you left off."}
                      </p>
                    </div>
                    <div className="flex gap-2 shrink-0">
                      <button onClick={resumeSession} className="mp-btn mp-btn--primary text-sm">
                        {lang === "de" ? "Fortsetzen" : "Resume"}
                      </button>
                      <button onClick={startFresh} className="mp-btn mp-btn--secondary text-sm">
                        {lang === "de" ? "Neu starten" : "Start fresh"}
                      </button>
                    </div>
                  </div>
                </div>
              ) : loading || resumeGate === "checking" ? (
                <div className="space-y-4" aria-busy="true">
                  {slowLoad && (
                    <div role="status" className="mp-card p-4 flex flex-wrap items-center justify-between gap-3 text-sm">
                      <span>{t("a23_quiz_slow", lang)}</span>
                      <span className="flex gap-2">
                        {/* A reload restarts the stuck request; the saved trail
                            resumes the session, and no second fetch can race
                            the first one and swap the question. */}
                        <button type="button" className="mp-btn mp-btn--secondary min-h-11" onClick={() => window.location.reload()}>{t("a23_quiz_slow_retry", lang)}</button>
                        <Link href="/" className="mp-btn mp-btn--ghost min-h-11">{t("a23_quiz_slow_back", lang)}</Link>
                      </span>
                    </div>
                  )}
                  <SkeletonCard />
                  <SkeletonCard />
                </div>
              ) : !question && emptyView === "wall" && wall ? (
                <FreeWallCard
                  testId="free-wall-card"
                  text={wallCardText({ lang, gate: wall.gate, bankLabel: getExamLabel(config.examSource, "full", lang), limit: wall.limit, seen: wallSeen(wall) })}
                  pricingHref={upgradeHref(wall.gate, config.examSource)}
                  homeHref="/"
                  onPricingClick={() => trackEvent("paywall_click", { target: "wall_card", gate: wall.gate, ...nearExamClickLine(nearLine) })}
                  near={nearLine}
                  nearVisible={paywall === null}
                />
              ) : !question && freeEmpty && !loadError ? (
                <FreeTopicEmpty
                  lang={lang}
                  reason={freeEmpty.reason}
                  topic={config.topics.length === 1 ? config.topics[0] : null}
                  topics={freeEmpty.topics}
                  examSource={config.examSource}
                  practiceMode={effectiveMode === "unseen" ? "unseen" : undefined}
                  {...(emptyView === "free_topic"
                    ? freeEmptyProps({ lang, freeLeft: freeEmpty.freeLeft, line: sittingLine, fallbackHref: upgradeHref("full_bank", config.examSource), onClick: (target) => trackEvent("paywall_click", { target, gate: "full_bank" }) })
                    : {})}
                />
              ) : !question && emptyView === "free_done" ? (
                <FreeWallCard
                  testId="free-done-card"
                  text={freeDoneText(lang, effectiveMode === "unseen" || questionCount > 0)}
                  pricingHref={upgradeHref("full_bank", config.examSource)}
                  homeHref="/"
                  onPricingClick={() => trackEvent("paywall_click", { target: "free_done_card", gate: "full_bank" })}
                />
              ) : !question && mistakesWaiting && !loadError && seenIdsRef.current.length === 0 ? (
                <MistakesDoneForNow lang={lang} nextAt={mistakesWaiting.nextAt} examSource={config.examSource} topics={config.topics} />
              ) : !question ? (
                <div className="text-center py-12">
                  <Inbox className="w-12 h-12 text-[var(--mp-fg-subtle)] mx-auto mb-4" />
                  <p className="text-[var(--mp-fg-muted)]" data-testid={loadHonest && loadError ? "quiz-load-error" : undefined}>{loadError ? loadErrorReason ?? (loadHonest ? quizLoadCopy("error", lang) : lang === "de" ? "Fragen konnten nicht geladen werden. Bitte prüfen Sie Ihre Verbindung und versuchen Sie es erneut." : "Questions could not be loaded. Check your connection and retry.") : effectiveMode === "unseen" ? (lang === "de" ? "Alle verfügbaren Fragen in dieser Auswahl sind bearbeitet. Wiederholen Sie nur, wenn Sie möchten." : "You have covered all available questions in this selection. Review only when you choose.") : effectiveMode === "review" ? (lang === "de" ? "Keine fälligen Wiederholungen in dieser Auswahl." : "No due reviews in this selection.") : t(emptyMistakesKey({ mode: effectiveMode, serverEmpty, seen: seenIdsRef.current.length, topics: config.topics.length }) ?? "no_questions", lang)}</p>
                  {loadError && <button className="mp-btn mp-btn--primary mt-4" onClick={() => setReloadNonce((n) => n + 1)}>{lang === "de" ? "Erneut versuchen" : "Retry"}</button>}
                  {loadError && !loadErrorReason && userId && !initialQuestionId && showUsePackButton({ enabled: loadHonest && isQuizPackFallbackEnabled(), audience: tierAudience, storedCount: packStored, mode: effectiveMode, filter: config.filter }) && (
                    <button type="button" data-testid="quiz-use-pack" className="mp-btn mp-btn--secondary mt-4 ml-2" disabled={loading} onClick={() => {
                      // The learner chose the downloaded pack: same pack mode as
                      // a-fo-08 (no server read per tap, probe returns to the server).
                      if (loading) return;
                      packChosenRef.current = true;
                      packChosenFirstRef.current = true;
                      enterPackMode(userId);
                      trackEvent("quiz_pack_mode", { state: "enter", reason: "chosen" });
                      setLoading(true);
                      setLoadError(false);
                      const round = roundRef.current;
                      const current = () => round === roundRef.current;
                      void fetchQuestion().then(q => {
                        if (!current()) return;
                        setQuestion(q);
                        if (q && !seenIdsRef.current.includes(q.id)) seenIdsRef.current.push(q.id);
                      }).catch(() => { if (current()) setLoadError(true); }).finally(() => { if (current()) setLoading(false); });
                    }}>{quizLoadCopy("use_pack", lang)}</button>
                  )}
                </div>
              ) : (
                <>
                  {/* KAF recall-first toggle: KP only (the real exam asks open
                      short-answer questions). Persisted in localStorage. */}
                  {kafEligible && (
                    <div className="flex items-center justify-end gap-1.5 mb-2">
                      <button
                        onClick={toggleKafMode}
                        role="switch"
                        aria-checked={kafMode}
                        title={t("kaf_toggle_hint", lang)}
                        className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                          kafMode
                            ? "border-[var(--mp-viridian)] bg-[var(--mp-viridian)]/10 text-[var(--mp-viridian)]"
                            : "border-[var(--mp-border)] text-[var(--mp-fg-subtle)] hover:text-[var(--mp-fg-muted)]"
                        }`}
                      >
                        <span
                          className={`inline-block h-2 w-2 rounded-full ${
                            kafMode ? "bg-[var(--mp-viridian)]" : "bg-[var(--mp-border-strong)]"
                          }`}
                        />
                        {t("kaf_toggle", lang)}
                      </button>
                      <button
                        onClick={() => setKafIntroOpen(true)}
                        aria-label={t("kaf_intro_title", lang)}
                        className="flex h-6 w-6 items-center justify-center rounded-full border border-[var(--mp-border)] text-[11px] font-bold text-[var(--mp-fg-subtle)] hover:text-[var(--mp-viridian)] hover:border-[var(--mp-viridian)] transition-colors"
                      >
                        ?
                      </button>
                    </div>
                  )}
                  {kafIntroOpen && (
                    <div
                      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/40 p-4"
                      onClick={() => setKafIntroOpen(false)}
                      role="dialog"
                      aria-modal="true"
                    >
                      <div
                        className="mp-card w-full max-w-md rounded-2xl p-5 bg-[var(--mp-surface-raised)] border border-[var(--mp-border)]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-start gap-3">
                          <span className="mt-0.5 inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-[var(--mp-viridian)]/10 text-[var(--mp-viridian)] text-sm font-bold">
                            KAF
                          </span>
                          <div>
                            <h3 className="mp-h3 text-[16px] text-[var(--mp-fg)]">{t("kaf_intro_title", lang)}</h3>
                            <p className="mt-1.5 text-sm leading-relaxed text-[var(--mp-fg-muted)]">
                              {t("kaf_hint", lang)}
                            </p>
                          </div>
                        </div>
                        <button
                          onClick={() => setKafIntroOpen(false)}
                          className="btn-primary mt-4 w-full rounded-xl py-2.5 text-sm font-semibold"
                        >
                          {t("kaf_intro_ok", lang)}
                        </button>
                      </div>
                    </div>
                  )}
                  <FirstQuestionPrimer userId={userId} free={tierLive === "free" && roleLive !== "admin"} answered={answered} lang={lang} onShowing={setPrimerShowing} />
                  {keyUpdatedId === question.id && !answered && !planRejected && !answerRejected && (
                    <p role="status" className="mb-3 text-sm text-[var(--mp-fg-muted)]">{t("practice_key_updated", lang)}</p>
                  )}
                  {planRejected ? <div role="alert" className="mp-card p-6 space-y-4"><p>{t("practice_plan_limit", lang)}</p><Link href="/pricing" className="mp-btn mp-btn--primary">{t("practice_see_plans", lang)}</Link><Link href="/" className="mp-btn mp-btn--secondary">{t("back_home", lang)}</Link></div> : answerRejected ? <div role="alert" className="mp-card p-6"><p>{t("practice_rejected", lang)}</p></div> : <div data-quiz-question><QuestionCard
                    key={`q-${question.id}-${advanceNonce}`}
                    question={question}
                    questionNumber={questionCount + (answered ? 0 : 1)}
                    totalQuestions={continuousPractice ? null : config.targetCount}
                    lang={lang}
                    onAnswer={handleAnswer}
                    onSelfGrade={openAnswerSelfGrade ? handleSelfGrade : undefined}
                    selfGradeUsesFreeQuestion={selfGradeUsesFreeQuestion(tierAudience)}
                    offlineAnswerPending={answerQueuedOffline}
                    answerSaveState={answerAuthExpired ? "auth-expired" : saving || saveError ? "pending" : answerQueuedServer ? "server-queued" : answerQueuedOffline ? "queued" : "saved"}
                    imageUrl={question.image_url}
                    hideActions
                    recallFirst={kafEligible && kafMode}
                    userTier={userTier}
                    userRole={userRole}
                    xpAwarded={lastAnswerXp}
                    reviewDays={lastReviewDays}
                    onReported={() => setReportedId(question.id)}
                    mentorEntry
                  /></div>}

                  {/* UX-PRA-18: a reported, unanswered question can be skipped. */}
                  {reportedId === question.id && !answered && !planRejected && !answerRejected && (
                    <div role="status" className="mt-3 mp-card p-4 flex flex-wrap items-center justify-between gap-3">
                      <p className="text-sm text-[var(--mp-fg-muted)]">{t("a23_quiz_reported", lang)}</p>
                      <button type="button" className="mp-btn mp-btn--secondary min-h-11" onClick={skipReported}>{t("a23_quiz_skip", lang)}</button>
                    </div>
                  )}

                  {/* Mobile/tablet action row — visible on screens without side rail.
                      metaOnly: bookmark + flag only. AI + Notes live in the
                      QuestionCard ContextTabs below (FEEDBACK #4b/#4c/#4e/#6 — one
                      home per action, no duplicate/dead buttons). */}
                  <div className="xl:hidden mt-3">
                    <QuestionActions
                      question={question}
                      lang={lang}
                      userTier={userTier}
                      userRole={userRole}
                      layout="row"
                      unlockAfterAnswer
                      answered={answered}
                      metaOnly
                      onReported={() => setReportedId(question.id)}
                    />
                  </div>

                  {/* a-mock-door-1227: before the answer above the empty slot of "Nächste Frage", after it below the button. */}
                  {!answered && doorLine}

                  {/* ── Footer action (UX-PRA-16 A, UX-PRA-34). Single-select grades
                      on the first tap, so before answering there is no dead
                      "Antwort prüfen" bar: the slot stays reserved (no jump) and
                      empty. After grading, "Nächste Frage" / "Quiz beenden"; on
                      phones it sticks above the opaque bottom nav with the
                      content padded so nothing rests under it. ── */}
                  {(() => {
                    const isFinish = !continuousPractice && questionCount >= config.targetCount;
                    const mode: QuizFooterMode | null = answered ? (isFinish ? "finish" : "next") : null;
                    return (
                      <div className={`mt-4 min-h-[56px] ${mode ? "mp-quiz-sticky-next" : ""}`} data-quiz-footer>
                        {mode && (
                          <div className="space-y-2 animate-fade-in">
                            <AiHelpFooterRow questionId={question.id} lang={lang}>
                              <QuizFooterAction lang={lang} mode={mode} onPress={advance} />
                            </AiHelpFooterRow>
                            <p className="mp-study-shortcut-hint justify-center text-[12px] text-[var(--mp-fg-muted)]">
                              {t("a23_quiz_next_hint", lang)}
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {answered && doorLine}

                  {/* Milestone card — appears BELOW, doesn't replace the quiz */}
                  {milestoneVisible && (
                    <div className="mt-4 card rounded-2xl p-5 animate-slide-up border-l-4 border-l-[var(--mp-accent-teal)] bg-gradient-to-br from-[var(--mp-accent-teal)]/5 to-transparent">
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl bg-[var(--mp-accent-teal)]/15 flex items-center justify-center flex-shrink-0">
                          <Sparkles className="w-5 h-5 text-[var(--mp-accent-teal)]" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-[var(--mp-fg)]">
                            {lang === "de"
                              ? `${questionCount} Fragen geschafft! Weiter so 💪`
                              : `${questionCount} questions done! Keep going 💪`}
                          </p>
                          <p className="text-xs text-[var(--mp-fg-subtle)] mt-0.5">
                            {lang === "de"
                              ? `${sessionAccuracy}% Genauigkeit · ${topicTotal.toLocaleString("de-DE")} aktive Fragen insgesamt`
                              : `${sessionAccuracy}% accuracy · ${topicTotal.toLocaleString("en-US")} active questions in total`}
                          </p>
                        </div>
                        <button
                          onClick={() => setMilestoneVisible(false)}
                          className="text-[var(--mp-fg-subtle)] hover:text-[var(--mp-fg-muted)] text-xs"
                          aria-label="Dismiss"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Right rail — desktop action buttons in the negative space */}
            {question && !quizFinished && (
              <aside className="hidden xl:block w-16 flex-shrink-0">
                <QuestionActions
                  question={question}
                  lang={lang}
                  userTier={userTier}
                  userRole={userRole}
                  layout="rail"
                  unlockAfterAnswer
                  answered={answered}
                  metaOnly
                  onReported={() => setReportedId(question.id)}
                />
              </aside>
            )}
          </div>
        </div>

        {/* Login prompt for unauthenticated users */}
        {!userId && !quizFinished && (
          <p className="px-4 pb-2 text-center text-xs text-[var(--mp-fg-subtle)]">
            {lang === "de"
              ? "Nicht angemeldet, Fortschritt wird nicht gespeichert"
              : "Not signed in: progress will not be saved"}
          </p>
        )}

        {/* Keyboard shortcut hint — desktop only, dismissible once. */}
        {shortcutsHintVisible && !quizFinished && question && (
          <div className="mp-study-shortcut-hint items-center justify-center gap-2 px-4 pb-3 text-xs text-[var(--mp-fg-muted)]">
            <span>{t('study_shortcut_hint', lang)}</span>
            <button onClick={dismissShortcutsHint} className="mp-btn mp-btn--ghost min-h-11 min-w-11" aria-label={t('close', lang)}>×</button>
          </div>
        )}
        <div className="hidden min-[1025px]:block empty:hidden px-4 pb-4"><SupportChatEntry lang={lang} className="!flex mx-auto max-w-xs" /></div>
      </main>

      {/* ─── The one paywall (UX-GLOBAL-19): in place, server cap and bank ─── */}
      {planPromptOpen && config && (
        <Onboarding
          userId={userId}
          initialExam={config.examSource}
          armPrimer={false}
          onComplete={() => {
            setPlanPromptOpen(false);
            // Continue the session where the prompt interrupted it.
            setTimeout(() => advanceRef.current(), 0);
          }}
        />
      )}
      <PaywallUpgradeModal
        open={paywall !== null}
        onOpenChange={(open) => { if (!open) setPaywall(null); }}
        lang={lang}
        gate={paywall?.kind ?? "qbank_limit"}
        bankLabel={examSource ? getExamLabel(examSource, "full", lang) : undefined}
        limit={paywall?.limit}
        accuracyPct={paywallAccuracy}
        surface="quiz"
        otherExams={EXAM_SOURCE_IDS.filter((id) => id !== examSource).map((id) => ({ id, label: getExamLabel(id, "full", lang) }))}
        onSwitchExam={(id) => { setPaywall(null); void switchExam(id as ExamSourceId); }}
        nearLine={nearLine}
      />

      <BottomNav lang={lang} userId={userId} />
    </div>
  );
}

// ───────────────────────────────────────────────────────────
// Final completion card — replaces question card when quiz finishes
// ───────────────────────────────────────────────────────────

/**
 * Post-quiz "Teile MedPrüf" chip. Rescue-sprint §4.6 (2026-04-24):
 * a one-time, dismissible prompt at the bottom of the final-completion
 * card that asks for a share — but only when it feels earned.
 *
 * Gates:
 *   1. User answered ≥ 80% correct this session
 *   2. User has NOT yet copied their referral code (checked via
 *      /api/referrals/status — authoritative over localStorage)
 *   3. We haven't shown this chip before on this device
 *      (localStorage `medpruef_quiz_share_shown_v1`)
 *
 * Any of those failing → return null, no render.
 *
 * Analytics:
 *   - `referral_share_prompt_shown` once it is on screen (src/lib/quiz-share-prompt.ts)
 *   - `referral_share_prompt_clicked` when the user clicks "Teilen"
 */
function QuizSharePrompt({ lang, onResolved }: { lang: Lang; onResolved?: (shown: boolean) => void }) {
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [mentorCredits, setMentorCredits] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState(false);
  // Invite-only gate (2026-06-25): suppress the share chip for accounts
  // not enrolled in the referral program.
  const { referralsEnabled } = useUserTier();
  // a-mock-door-1227: the result card learns whether this block took its one extra place.
  const [settled, setSettled] = useState(false);
  useEffect(() => { if (settled) onResolved?.(visible && referralsEnabled); }, [settled, visible, referralsEnabled, onResolved]);

  useEffect(() => {
    setMounted(true);
    // Abort if we've shown this chip before on this device. Keeps the
    // prompt from nagging users who already said "not now".
    if (sharePromptSeen(safeStorage)) { setSettled(true); return; }

    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/referrals/status", {
          skipAuthRedirect: true,
        });
        if (!r.ok) return;
        const data = await r.json();
        // Only show if the user has NOT yet copied their code. Once
        // they've copied we assume they've started sharing already.
        if (data?.referralCodeCopiedAt) return;
        if (!cancelled) {
          setMentorCredits(typeof data?.mentorCredits === "number" ? data.mentorCredits : null);
          setVisible(true);
        }
      } catch {
        /* non-critical */
      } finally {
        if (!cancelled) setSettled(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const onScreen = sharePromptOnScreen({ mounted, visible, dismissed, eligible: referralsEnabled });
  useEffect(() => {
    recordSharePrompt(onScreen, safeStorage, () => trackEvent("referral_share_prompt_shown", { source: "post_quiz" }));
  }, [onScreen]);
  if (!onScreen) return null;

  const handleClick = () => {
    try {
      trackEvent("referral_share_prompt_clicked", { source: "post_quiz" });
    } catch {
      /* non-critical */
    }
  };

  return (
    <div
      className="mt-4 rounded-2xl p-3 flex items-center gap-3 bg-[var(--mp-viridian)]/10 border border-[var(--mp-viridian)]/25 animate-fade-in"
      role="region"
      aria-label={
        lang === "de"
          ? "MedPrüf mit anderen teilen"
          : "Share MedPrüf with others"
      }
    >
      <div
        className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0"
        style={{ background: "var(--mp-viridian)", color: "var(--mp-fg-on-viridian)" }}
        aria-hidden
      >
        <Gift className="w-4 h-4" />
      </div>
      <div className="flex-1 min-w-0 text-left">
        <p className="text-sm font-semibold text-[var(--mp-fg)] leading-snug">
          {lang === "de"
            ? "Gute Runde! Kennen Sie jemanden, der auch übt?"
            : "Nice round! Know someone else preparing?"}
        </p>
        {/* TR-27: disclosure next to the share control (the invite itself
            is sent from /referrals). */}
        <p className="text-xs text-[var(--mp-fg-subtle)] mt-0.5">
          {referralDisclosure(lang, mentorCredits)}
        </p>
      </div>
      <Link
        href="/referrals"
        onClick={handleClick}
        className="mp-btn mp-btn--primary text-xs px-3 py-1.5 min-h-[44px] flex-shrink-0"
      >
        {lang === "de" ? "Teilen" : "Share"}
      </Link>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        className="text-[var(--mp-fg-subtle)] hover:text-[var(--mp-fg)] text-xs min-w-[44px] min-h-[44px] flex items-center justify-center flex-shrink-0"
        aria-label={lang === "de" ? "Schließen" : "Dismiss"}
      >
        ✕
      </button>
    </div>
  );
}

function FinalCompletionCard({
  lang,
  partialCount,
  correctCount,
  questionCount,
  targetCount,
  totalXp,
  topicTotal,
  practiceMode,
  onRestart,
  studyBack,
  starter = false,
  examType = null,
  topics = [],
  signedIn = false,
  mockDoor,
}: {
  lang: Lang;
  correctCount: number;
  questionCount: number;
  /** null: the round had no fixed length and ended because no further question exists. */
  targetCount: number | null;
  totalXp: number;
  partialCount: number;
  topicTotal: number;
  practiceMode: PracticeMode;
  onRestart: () => void;
  studyBack?: ReturnType<typeof studyReturn>;
  /** a-activation-48h: the round came from the starter set (`?starter=1`). */
  starter?: boolean;
  /** a-feedback-at-pause: the bank, carried on the answer's context. */
  examType?: string | null;
  /** a-round-end-review-1208: the selected topics (the mistakes link carries one topic only). */
  topics?: readonly string[];
  /** a-feedback-at-pause: a signed-in account (never a guest). */
  signedIn?: boolean;
  /** a-mock-door-1227: the line that names the mock exam. */
  mockDoor?: MockDoor;
}) {
  const accuracy = questionCount > 0 ? Math.round((correctCount / questionCount) * 100) : 0;
  const graded = questionCount;
  // a-activation-48h: a starter round's end shows the first-win block (flag on) instead of the share prompt.
  const { activation: activationOn, feedbackAsk, tier } = useUserTier();
  const reviewFirst = showRoundEndReview({ enabled: roundEndReviewEnabled(), graded, correct: correctCount }) && Boolean(examType);
  // a-feedback-at-pause (FEEDBACK_ASK_ENABLED): one optional question after a finished set. The card
  // holds at most one extra block: while the ask decides, the share prompt waits; it shows only if the ask steps aside.
  const askable = feedbackAsk && signedIn && targetCount !== null && roundQualifies({ graded, targetCount, questionCount, starterFirstWin: starter && activationOn });
  const [askShown, setAskShown] = useState<boolean | null>(null);
  const onAskResolved = useCallback((shown: boolean) => setAskShown(shown), []);
  const firstWin = starter && activationOn;
  const shareAsked = accuracy >= 80 && !firstWin && (!askable || askShown === false);
  const [shareShown, setShareShown] = useState<boolean | null>(null);
  // a-mock-door-1227: fixed length rounds only, and only when no other extra block took the place.
  const doorHere = mockDoor?.phase === "offer" && examType !== null && targetCount !== null && !firstWin && (!askable || askShown === false) && (!shareAsked || shareShown === false);

  // UX-GLOBAL-27: one ResultCard hierarchy. Tiered headlines only from 3
  // graded attempts; a round with nothing graded shows a neutral status line
  // and no accuracy, XP or Richtig tile. Never punitive, no red.
  const headline = (() => {
    if (graded < 3) return t("result_round_short", lang);
    if (accuracy === 100) return lang === "de" ? "Perfekt!" : "Perfect!";
    if (accuracy >= 80) return lang === "de" ? "Starke Runde!" : "Strong round!";
    if (accuracy >= 60) return lang === "de" ? "Solide Runde." : "Solid round.";
    if (accuracy >= 40) return lang === "de" ? "Weiter dran." : "Keep going.";
    return lang === "de" ? "Jeder Fehler zählt als Lernen." : "Every miss counts as learning.";
  })();
  const subline = roundCountLine(questionCount, targetCount, lang);

  const primary = (
    <>
    {reviewFirst && examType && <RoundEndReview lang={lang} examSource={examType} topics={topics} signedIn={signedIn} tier={tier} />}
    <div className="flex flex-col sm:flex-row gap-3">
      <button onClick={onRestart} className={`mp-btn ${reviewFirst ? "mp-btn--secondary" : "mp-btn--primary mp-btn--cta"} flex-1`}>
        {lang === "de" ? "Neues Quiz starten" : "Start new quiz"}
      </button>
      <Link href={studyBack?.href ?? "/"} className="mp-btn mp-btn--secondary flex-1">
        {studyBack ? ts(`back_${studyBack.key}`, lang) : t("back_home", lang)}
      </Link>
    </div>
    </>
  );

  if (graded === 0) {
    return (
      <ResultCard
        label={t("result_round_label", lang)}
        value={subline}
        status="practice"
        statusLabel={t("result_round_nothing_graded", lang)}
        primary={primary}
      />
    );
  }

  return (
    <ResultCard
      label={t("result_round_label", lang)}
      value={t("result_round_value", lang).replace("{correct}", String(correctCount)).replace("{total}", String(questionCount))}
      status="practice"
      statusLabel={headline}
      note={subline}
      primary={primary}
    >
      {partialCount > 0 && <p className="text-[var(--mp-warning-text)] text-sm mb-3">{t("exam_partial", lang)}: {partialCount}. {t("practice_partial_summary", lang)}</p>}
      <div className="grid grid-cols-2 gap-3">
        <div className="mp-stat">
          <p className="mp-stat__label">{lang === "de" ? "Genauigkeit" : "Accuracy"}</p>
          <p className="text-xl font-bold font-mono text-[var(--mp-fg)]">{accuracy} %</p>
        </div>
        <div className="mp-stat">
          <p className="mp-stat__label">{lang === "de" ? "Verfügbar" : "Available"}</p>
          <p className="text-xl font-bold font-mono text-[var(--mp-fg)]">{topicTotal > 0 ? `${topicTotal.toLocaleString("de-DE")}` : "-"}</p>
        </div>
      </div>
      {totalXp > 0 && accuracy >= 60 && (
        <p className="mt-3 text-sm font-semibold text-[var(--mp-fg-muted)]">+{totalXp} XP {lang === "de" ? "verdient" : "earned"}</p>
      )}

      {/* Post-quiz share prompt — only appears at ≥80% accuracy AND
          when the user hasn't yet copied their referral code AND we
          haven't shown it on this device. Self-gating logic lives in
          QuizSharePrompt. Rescue-sprint §4.6. */}
      {shareAsked && <QuizSharePrompt lang={lang} onResolved={setShareShown} />}
      {askable && <RoundEndFeedbackAsk lang={lang} examType={examType} onResolved={onAskResolved} />}
      {firstWin && <ActivationFirstWin lang={lang} />}
      {doorHere && mockDoor && examType && (
        <MockDoorLine
          lang={mockDoorLang(getUiLang(), lang)}
          bank={examType}
          place="round_end"
          alreadyShown={mockDoor.shown.includes("round_end")}
          onShown={mockDoor.onShown}
          onOpen={mockDoor.onOpen}
          onClose={mockDoor.onClose}
        />
      )}
    </ResultCard>
  );
}

export default function QuizPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-screen bg-[var(--mp-surface-sunken)]">
          <BrandedLoader />
        </div>
      }
    >
      <QuizContent />
    </Suspense>
  );
}
