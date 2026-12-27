/**
 * assistant-1225 (SPEC 3.3 to 3.7): the conversation under one answered card, as a small store. No React
 * and no network here (help-client.ts brings both ends), so every rule is unit tested:
 * the first answer is asked once and without typing, one request runs at a time, an answer that comes
 * after the card is gone waits here for the learner who comes back to it, a failed own question comes back
 * into the field, one vote per answer.
 */
import { aiHelpMsBucket, type AiHelpKind, type AiHelpLang, type AiHelpRequest, type AiHelpWay } from "@/lib/ai-help/contract";
import { classifyAiFailure, type AiFailure } from "@/lib/ai-chat-errors";
import { detectAnswerLang } from "@/lib/mentor/answer-language";
import { answerLang } from "./ai-help-rules";

export interface HelpTurn {
  id: number;
  kind: AiHelpKind;
  /** What the learner asked, as shown above the answer; null for the first answer. */
  ask: string | null;
  text: string;
  lang: AiHelpLang;
  /** A text stored with the question, not one about this learner's answer. */
  stored: boolean;
  vote: "yes" | "no" | null;
  /** The fixed crisis text of the route (mentor/crisis-reply.ts): no AI answer, so nothing is voted, reported or asked about it. */
  crisis?: true;
}
export interface HelpAsk { kind: AiHelpKind; text: string | null; lang?: AiHelpLang }
export interface HelpState {
  turns: readonly HelpTurn[];
  /** The turn being written; it keeps its id when the answer is there. */
  pending: { id: number; kind: AiHelpKind; ask: string | null; stored: boolean } | null;
  failure: AiFailure | null;
  /** The question holds no stored text (learners without Pro). */
  noStored: boolean;
  /** The language of the thread: the app language until a language chip was answered. */
  lang: AiHelpLang;
  draft: string;
}

export interface HelpPostBody {
  messages: Array<{ role: "user" | "assistant"; content: string }>;
  questionId: number;
  lang: "de" | "en";
  help: AiHelpRequest;
}
export interface HelpPostResult { status: number; body: unknown; retryAfter: string | null }

export interface HelpThreadDeps {
  questionId: number;
  topic: string;
  uiLang: "de" | "en";
  /** The chosen option texts exactly as shown. */
  selected: string[];
  /** The app's own first prompt: what the route answers when the switch went off in between. */
  firstPrompt: string;
  post: (body: HelpPostBody) => Promise<HelpPostResult>;
  /** The stored text in the best language there is, null when the question has none. */
  readStored: () => Promise<{ text: string; lang: AiHelpLang } | null>;
  offline: () => boolean;
  now: () => number;
  track: (event: "ai_help_answer" | "ai_help_vote" | "ai_help_fail" | "ai_chat_message", data: Record<string, string | number | boolean>) => void;
}

export interface HelpThread {
  get: () => HelpState;
  subscribe: (listener: () => void) => () => void;
  open: () => void;
  close: () => void;
  /** The tab is visible. Asks (Pro) or looks up the stored text (everyone else), once. */
  start: (way: AiHelpWay) => void;
  ask: (ask: HelpAsk) => void;
  retry: () => void;
  setDraft: (draft: string) => void;
  vote: (turnId: number, vote: "yes" | "no") => void;
}

/** How long a card remembers a limit that came without a reset time. */
const LIMIT_MEMORY_MS = 10 * 60_000;
/** POST /api/ai-chat takes 20 messages. */
const MAX_HISTORY = 19;

export function createHelpThread(deps: HelpThreadDeps): HelpThread {
  let state: HelpState = { turns: [], pending: null, failure: null, noStored: false, lang: deps.uiLang, draft: "" };
  let live = false;
  let nextId = 1;
  let started: "chat" | "stored" | null = null;
  let again: (() => void) | null = null;
  let failedAt = 0;
  const listeners = new Set<() => void>();
  const set = (patch: Partial<HelpState>) => { state = { ...state, ...patch }; for (const l of [...listeners]) l(); };

  const history = (): HelpPostBody["messages"] => state.turns.filter((t) => !t.stored)
    .flatMap((t) => [...(t.ask ? [{ role: "user" as const, content: t.ask }] : []), { role: "assistant" as const, content: t.text }])
    .slice(-MAX_HISTORY);

  /** One request at a time. Nothing is counted once the card is gone; a paid answer stays in the thread. */
  const run = async (ask: HelpAsk, stored: boolean, call: () => Promise<{ text: string; lang: AiHelpLang; crisis?: true } | null | AiFailure>, repeat: () => void) => {
    const startedAt = deps.now();
    const id = nextId++;
    set({ pending: { id, kind: ask.kind, ask: ask.text, stored }, failure: null });
    let result: Awaited<ReturnType<typeof call>>;
    try {
      result = await call();
    } catch (error) {
      result = classifyAiFailure({ offline: deps.offline(), timedOut: error instanceof DOMException && error.name === "TimeoutError" });
    }
    if (result && "retryable" in result) {
      // The first answer failed (a limit, an outage): the text stored with the question is still there to read.
      const kept = ask.kind === "why" && !stored && live && state.turns.length === 0 && result.kind !== "offline" ? await deps.readStored().catch(() => null) : null;
      // Gone without an answer: the next opening asks again. A follow up that failed unseen leaves the answers above it.
      if (!live) { if (state.turns.length === 0) started = null; set({ pending: null }); return; }
      again = repeat;
      failedAt = deps.now();
      deps.track("ai_help_fail", { reason: result.kind });
      if (kept) deps.track("ai_help_answer", { kind: ask.kind, ms: aiHelpMsBucket(deps.now() - startedAt), stored: true });
      set({
        pending: null,
        failure: result,
        ...(kept ? { turns: [{ id, kind: ask.kind, ask: null, text: kept.text, lang: kept.lang, stored: true, vote: null }] } : {}),
        ...(ask.kind === "own" && !state.draft ? { draft: ask.text ?? "" } : {}),
      });
      return;
    }
    if (!result) { set({ pending: null, noStored: true }); return; }
    if (live && !result.crisis) deps.track("ai_help_answer", { kind: ask.kind, ms: aiHelpMsBucket(deps.now() - startedAt), stored });
    set({
      pending: null,
      // The learner's own answer takes the place of the stored text that stood in for it.
      turns: [...(ask.kind === "why" && !stored ? [] : state.turns), { id, kind: ask.kind, ask: ask.text, text: result.text, lang: result.lang, stored, vote: null, ...(result.crisis ? { crisis: true as const } : {}) }],
      ...(ask.kind === "language" && ask.lang ? { lang: ask.lang } : {}),
    });
  };

  const ask = (wanted: HelpAsk) => {
    if (state.pending) return;
    const lang = wanted.lang ?? state.lang;
    const messages: HelpPostBody["messages"] = wanted.kind === "why" ? [{ role: "user", content: deps.firstPrompt }] : [...history(), { role: "user", content: wanted.text ?? "" }];
    if (wanted.kind === "own") {
      deps.track("ai_chat_message", { messageLength: (wanted.text ?? "").length, topic: deps.topic, questionId: deps.questionId });
      state = { ...state, draft: "" };
    }
    void run(wanted, false, async () => {
      const res = await deps.post({ messages, questionId: deps.questionId, lang: deps.uiLang, help: { kind: wanted.kind, selected: deps.selected, lang } });
      const body = res.body as { reply?: unknown; content?: unknown; error?: unknown; crisis?: unknown } | null;
      if (res.status < 200 || res.status >= 300) return classifyAiFailure({ status: res.status, body, retryAfterHeader: res.retryAfter, now: new Date(deps.now()) });
      const text = [body?.reply, body?.content].find((v): v is string => typeof v === "string" && v.trim() !== "");
      return text ? { text, lang: (wanted.kind === "own" ? detectAnswerLang(text) : null) ?? answerLang(text, lang, deps.uiLang), ...(body?.crisis === true ? { crisis: true as const } : {}) } : classifyAiFailure({ status: 500 });
    }, () => {
      // The failed question stands in the field again: it is what is sent, with the learner's edits.
      const text = wanted.kind === "own" ? state.draft.trim() || wanted.text : wanted.text;
      ask({ ...wanted, text });
    });
  };

  const lookUp = () => { if (!state.pending) void run({ kind: "why", text: null }, true, deps.readStored, lookUp); };

  return {
    get: () => state,
    subscribe: (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    open: () => {
      live = true;
      // A limit met here earlier may be over: a card without its own answer asks again, any other forgets the message.
      const f = state.failure;
      if (f && !f.retryable && !state.pending && deps.now() >= (f.resetAt?.getTime() ?? failedAt + LIMIT_MEMORY_MS)) {
        if (state.turns.every((t) => t.stored)) started = null;
        set({ failure: null });
      }
    },
    close: () => { live = false; },
    start: (way) => {
      const wanted = way === "chat" ? "chat" : "stored";
      if (started === wanted || started === "chat" || state.pending) return;
      started = wanted;
      if (wanted === "chat") ask({ kind: "why", text: null });
      else lookUp();
    },
    ask,
    retry: () => { if (state.failure && !state.pending) again?.(); },
    setDraft: (draft) => set({ draft }),
    vote: (turnId, vote) => {
      const turn = state.turns.find((t) => t.id === turnId);
      if (!turn || turn.vote) return;
      deps.track("ai_help_vote", { kind: turn.kind, vote });
      set({ turns: state.turns.map((t) => (t.id === turnId ? { ...t, vote } : t)) });
    },
  };
}
