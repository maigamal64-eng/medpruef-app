"use client";

/**
 * assistant-1225 (SPEC 3.3 to 3.6): the tab KI-Erklärung while `ai_card_help` is on. It stands in the page
 * flow, without a scroll box of its own: the learner's choice beside the right answer, the explanation from
 * its first line, then what to do next. With Pro it is asked when the tab opens; without Pro it shows the
 * stored text or says that there is none, and the one next step the learner has.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import { Check, Flag, Languages, Send, ThumbsDown, ThumbsUp, X } from "lucide-react";
import EmailConfirmLine from "@/components/email-confirm/EmailConfirmLine";
import TurnIntoNoteButton from "@/components/TurnIntoNoteButton";
import { Alert, Skeleton } from "@/components/ui";
import { aiChatCopy } from "@/components/ai-chat-copy";
import { aiMarkdown } from "@/components/ai-markdown";
import CrisisLine, { CrisisText } from "@/components/mentor/CrisisLine";
import { resetClock, type AiFailure } from "@/lib/ai-chat-errors";
import type { AiHelpWay } from "@/lib/ai-help/contract";
import { getStoredSession } from "@/lib/auth";
import { firstRunConfirmLine } from "@/lib/first-five/confirm-card";
import { useUserTier } from "@/lib/hooks/useUserTier";
import { t } from "@/lib/i18n";
import { trackEvent } from "@/lib/tracker";
import { aiHelpCopy, LANGUAGE_CHIP, type AiHelpCopy } from "./ai-help-copy";
import { answerDir, cardOutcome, chipLang, followUpKinds, learnerLang, panelParts, stripRows, type CardOption } from "./ai-help-rules";
import { cardThread, languageSources } from "./help-client";
import type { HelpState, HelpThread, HelpTurn } from "./help-thread";

const SLOW_MS = 8_000;

export interface AiHelpPanelProps {
  /** The tab is the one shown. The panel stays mounted (hidden) on the other tabs, so the conversation stays. */
  active: boolean;
  lang: "de" | "en";
  questionId: number;
  topic: string;
  options: readonly CardOption[];
  selected: readonly number[];
  way: AiHelpWay;
  /** Goes up with each tap on the door: the panel scrolls into place and takes focus. */
  focusKey: number;
  onFirstOpen?: () => void;
  onReport: () => void;
  /** Absent where no mentor sheet can open over the card (exam review). */
  onSheet?: () => void;
  /** Test seam; production makes its own. */
  thread?: HelpThread;
}

const CHIP = "inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--mp-border-control)] bg-[var(--mp-surface-raised)] px-4 py-2 text-start text-[14px] font-medium leading-snug text-[var(--mp-fg)] transition-colors hover:border-[var(--mp-viridian)] hover:bg-[var(--mp-surface-sunken)]";

/** The line brings the padding of the mentor field it stands under; the card has its own edge. */
const LINE_ON_CARD = "mt-4 [&>*]:!px-0";

/** The shared map, with ink instead of green for bold (the first sentence is bold) and lists that follow the reading direction. */
const MARKDOWN = {
  ...aiMarkdown("assistant"),
  strong: ({ children }: { children?: ReactNode }) => <strong className="font-semibold text-[var(--mp-fg)]">{children}</strong>,
  p: ({ children }: { children?: ReactNode }) => <p className="my-3 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }: { children?: ReactNode }) => <ul className="my-3 list-disc space-y-2 ps-5 marker:text-[var(--mp-viridian)]">{children}</ul>,
  ol: ({ children }: { children?: ReactNode }) => <ol className="my-3 list-decimal space-y-2 ps-5 marker:text-[var(--mp-fg-muted)]">{children}</ol>,
  li: ({ children }: { children?: ReactNode }) => <li>{children}</li>,
};

function scrollStart(el: Element | null | undefined) {
  const still = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
}

/** The tab row with its panel (ContextTabs). */
const tabArea = (el: Element | null) => el?.closest('[role="tabpanel"]')?.parentElement ?? el;

export function AiHelpPanel({ active, lang, questionId, topic, options, selected, way, focusKey, onFirstOpen, onReport, onSheet, thread: given }: AiHelpPanelProps) {
  const copy = aiHelpCopy(lang);
  const chat = aiChatCopy(lang);
  // One conversation per card: the panel is keyed by the question, the choice is final once it is graded.
  const [thread] = useState<HelpThread>(() => given ?? cardThread({ questionId, topic, uiLang: lang, selected: selected.flatMap((i) => (options[i] ? [options[i].text] : [])) }));
  const state = useSyncExternalStore(thread.subscribe, thread.get, thread.get);
  const heading = useRef<HTMLHeadingElement>(null);
  const following = useRef<HTMLParagraphElement>(null);
  const trouble = useRef<HTMLDivElement>(null);
  const [slow, setSlow] = useState(false);
  const outcome = cardOutcome(options, selected);
  const strip = stripRows(options, selected);

  useEffect(() => { thread.open(); return () => thread.close(); }, [thread]);
  // The tab row goes under the top edge, so the text is read from its first line.
  const firstOpen = useRef(onFirstOpen);
  useEffect(() => {
    if (!active) return;
    if (firstOpen.current) {
      firstOpen.current();
      firstOpen.current = undefined;
      // Opened by the tab: focus stays there, the arrow keys move between the tabs.
      scrollStart(tabArea(heading.current));
    }
    thread.start(way);
  }, [active, way, thread]);

  // Opened by the door: the same place, and focus on the heading.
  useEffect(() => {
    if (focusKey === 0) return;
    heading.current?.focus({ preventScroll: true });
    scrollStart(tabArea(heading.current));
  }, [focusKey]);

  const { pending, failure, turns } = state;
  useEffect(() => {
    if (!pending) { setSlow(false); return; }
    // A follow up starts below: bring its line to the top and read on from there.
    // The same line stays above the answer, so focus stays too.
    if (pending.ask) { following.current?.focus({ preventScroll: true }); scrollStart(following.current); }
    // "Erneut versuchen" goes with its message; focus must not fall out of the panel.
    else if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true });
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, [pending]);

  // A failed follow up is said right at the field, where the typed question stands again (card test T1-06).
  const talked = turns.some((turn) => !turn.stored);
  useEffect(() => {
    if (!failure || !talked) return;
    trouble.current?.focus({ preventScroll: true });
    trouble.current?.scrollIntoView({ block: "nearest" });
  }, [failure, talked]);

  // The crisis reply is read from its first line, also under a long message (as in AIChatAssistant).
  const last = turns.at(-1);
  const inCrisis = !!last?.crisis && !pending;
  const reply = useRef<HTMLDivElement>(null);
  useEffect(() => { if (inCrisis) scrollStart(reply.current); }, [inCrisis, last?.id]);

  const own = useMemo(() => learnerLang(languageSources(), lang), [lang]);
  // Pro at a limit or in an outage: the stored text stands in, nothing can be asked further.
  const standIn = way === "chat" && !!last?.stored;
  const items: Array<HelpTurn | NonNullable<HelpState["pending"]>> = pending ? [...turns, pending] : [...turns];
  const waiting = !pending ? "" : pending.stored ? copy.looking : pending.kind === "why" && strip && outcome !== "open" ? copy.comparing : copy.writing;
  const target = chipLang(lang, own, state.lang);
  // Without Pro: the text first and in full, any offer below it, and none while it is still being looked up (T1-03).
  const parts = way === "chat" || pending || !(last || failure || state.noStored) ? null : panelParts(way, !!last);

  return (
    <section data-ai-help-panel={way} aria-labelledby={`ai-help-${questionId}`}>
      <div className="flex items-center gap-2">
        <h3 ref={heading} id={`ai-help-${questionId}`} tabIndex={-1} data-ai-help-heading className="mp-ui font-bold text-[var(--mp-fg)] outline-none">
          {way === "chat" && outcome !== "open" && !standIn ? copy.heading : copy.headingPlain}
        </h3>
        <span data-ai-badge className="inline-flex items-center rounded border border-[var(--mp-border-control)] px-1 text-[11px] font-bold leading-4 text-[var(--mp-fg-muted)]">{chat.badge}</span>
      </div>
      <p role="status" className="sr-only">{pending ? waiting : last && !last.crisis && !failure ? copy.ready : ""}</p>

      {strip && <ChoiceStrip copy={copy} {...strip} />}

      {items.map((item) => (
        <div key={item.id} data-ai-help-turn={item.kind} className={item.ask ? "mt-6 border-t border-[var(--mp-border)] pt-5" : "mt-5"}>
          {item.ask && <p ref={item === (pending ?? last) ? following : undefined} tabIndex={-1} dir="auto" className="mb-3 scroll-mt-4 text-[14px] font-semibold text-[var(--mp-fg)] outline-none [overflow-wrap:anywhere]"><span className="text-[var(--mp-fg-muted)]">{copy.you}</span> {item.ask}</p>}
          {"vote" in item && item.crisis ? (
            <div ref={item === last ? reply : undefined}><CrisisText text={item.text} /></div>
          ) : "vote" in item ? (
            <Answer turn={item} copy={copy} chat={chat} lang={lang} topic={topic} questionId={questionId} latest={item === last && !pending} onReport={onReport} onVote={(v) => thread.vote(item.id, v)} />
          ) : (
            <>
              <p aria-hidden className="text-[14px] text-[var(--mp-fg-muted)]">{waiting}{slow ? `. ${copy.slow}` : ""}</p>
              <Skeleton variant="text" lines={4} className="mt-3 max-w-[60ch] space-y-3" />
            </>
          )}
        </div>
      ))}
      {state.noStored && parts?.honest && <p className="mt-5 text-[15px] leading-relaxed text-[var(--mp-fg)]">{copy.noStored}</p>}

      {way === "chat" && !pending && last && !standIn && !last.crisis && (
        <div role="group" aria-label={copy.followUps} className="mt-6 flex flex-wrap gap-2">
          {followUpKinds(turns, state.lang).map((kind) => (
            <button key={kind} type="button" data-ai-help-chip={kind} className={CHIP} onClick={() => thread.ask({ kind, text: copy[kind] })}>{copy[kind]}</button>
          ))}
          {target && (
            <button type="button" data-ai-help-chip="language" lang={target} dir={answerDir(target)} className={CHIP} onClick={() => thread.ask({ kind: "language", text: LANGUAGE_CHIP[target], lang: target })}>
              <Languages className="h-4 w-4 shrink-0 text-[var(--mp-viridian)]" aria-hidden />
              {LANGUAGE_CHIP[target]}
            </button>
          )}
        </div>
      )}
      {failure && <div ref={trouble} tabIndex={-1} className="mt-4 outline-none"><Failure failure={failure} lang={lang} onRetry={thread.retry} /></div>}
      {/* Who cannot write can still call: the card chat keeps its field at a limit, here it is gone. */}
      {standIn && !pending && <div className={LINE_ON_CARD}><CrisisLine lang={lang} /></div>}
      {way === "chat" && !pending && (last || failure) && !standIn && <OwnQuestion copy={copy} thread={thread} draft={state.draft} />}

      {parts?.confirm && <ConfirmMail lang={lang} copy={copy} />}
      {parts?.offer === "sheet" && onSheet && <button type="button" aria-haspopup="dialog" className="mp-btn mp-btn--secondary mt-4 min-h-11" onClick={onSheet}>{copy.askMentor}</button>}
      {state.noStored && parts?.offer === "plans" && (
        <Link href="/pricing?gate=ai_chat" onClick={() => trackEvent("feature_use", { feature: "ai_chat_pro_upsell_click", questionId })} className="mt-1 inline-flex min-h-11 items-center text-[14px] font-semibold text-[var(--mp-viridian)] underline underline-offset-2">{copy.aboutPro}</Link>
      )}
      {/* Neither a field nor the mentor on this card: the same line as under a locked field. */}
      {(way === "none" || way === "confirm") && !pending && <div className={LINE_ON_CARD}><CrisisLine lang={lang} /></div>}
    </section>
  );
}

/** Two lines to scan: the choice, then the right answer. The option texts are the exam's own German. */
function ChoiceStrip({ copy, chosen, right }: { copy: AiHelpCopy; chosen: CardOption[]; right: string[] }) {
  return (
    <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 rounded-[var(--mp-r-button)] bg-[var(--mp-surface-sunken)] px-4 py-3 text-[14px] leading-snug">
      {chosen.length > 0 && (
        <>
          <dt className="whitespace-nowrap text-[var(--mp-fg-muted)]">{copy.yourChoice}</dt>
          <dd lang="de" dir="ltr" className="min-w-0 space-y-1 hyphens-auto font-medium text-[var(--mp-fg)] [overflow-wrap:anywhere]">
            {chosen.map((o) => {
              const Mark = o.correct ? Check : X;
              return (
                <span key={o.text} className="flex items-start gap-1.5">
                  <Mark className={`mt-0.5 h-4 w-4 shrink-0 ${o.correct ? "text-[var(--mp-success-text)]" : "text-[var(--mp-error-text)]"}`} role="img" aria-label={o.correct ? copy.markRight : copy.markWrong} />
                  <span className="min-w-0">{o.text}</span>
                </span>
              );
            })}
          </dd>
        </>
      )}
      <dt className="whitespace-nowrap text-[var(--mp-fg-muted)]">{copy.correct}</dt>
      <dd lang="de" dir="ltr" className="min-w-0 space-y-1 hyphens-auto font-medium text-[var(--mp-fg)] [overflow-wrap:anywhere]">
        {right.map((text) => (
          <span key={text} className="flex items-start gap-1.5">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--mp-success-text)]" aria-hidden />
            <span className="min-w-0">{text}</span>
          </span>
        ))}
      </dd>
    </dl>
  );
}

function Answer({ turn, copy, chat, lang, topic, questionId, latest, onReport, onVote }: {
  turn: HelpTurn; copy: AiHelpCopy; chat: ReturnType<typeof aiChatCopy>; lang: "de" | "en"; topic: string; questionId: number; latest: boolean; onReport: () => void; onVote: (vote: "yes" | "no") => void;
}) {
  return (
    <>
      {turn.stored && turn.lang !== lang && <p className="mb-3 text-[13px] text-[var(--mp-fg-muted)]">{copy.otherLang}</p>}
      <div lang={turn.lang} dir={answerDir(turn.lang)} className="min-w-0 max-w-[68ch] hyphens-auto text-[15px] leading-[1.7] text-[var(--mp-fg)] [overflow-wrap:anywhere]" style={{ fontFamily: "var(--mp-font-body)" }}>
        <ReactMarkdown components={MARKDOWN}>{turn.text}</ReactMarkdown>
      </div>
      {/* TR-30: every AI answer says it is AI and can be wrong, with a one-tap report. */}
      <p data-ai-trust className="mt-3 flex flex-wrap items-center gap-x-3 text-[13px] leading-snug text-[var(--mp-fg-muted)]">
        <span>{chat.trustLine}</span>
        <button type="button" aria-label={`${chat.report}. ${chat.reportAria}`} onClick={() => { trackEvent("feature_use", { feature: "ai_chat_report_click", questionId }); onReport(); }} className="inline-flex min-h-11 items-center gap-1 font-medium text-[var(--mp-cta-blue)] underline underline-offset-2">
          <Flag className="h-3.5 w-3.5" aria-hidden />
          {chat.report}
        </button>
      </p>
      {latest && (
        <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-2">
          <Vote copy={copy} vote={turn.vote} onVote={onVote} />
          {turn.text.length > 40 && <TurnIntoNoteButton kind="ai_explanation" lang={lang} sourceRef={{ question_id: questionId, message_id: String(turn.id) }} text={turn.text} topic={topic} size="sm" allowCustomize={false} className="min-h-11 [&_button]:min-h-11" />}
        </div>
      )}
    </>
  );
}

function Vote({ copy, vote, onVote }: { copy: AiHelpCopy; vote: HelpTurn["vote"]; onVote: (vote: "yes" | "no") => void }) {
  const thanks = useRef<HTMLSpanElement>(null);
  const tapped = useRef(false);
  // The buttons go with the vote; focus stays where the learner was.
  useEffect(() => { if (vote && tapped.current) thanks.current?.focus({ preventScroll: true }); }, [vote]);
  const cast = (v: "yes" | "no") => { tapped.current = true; onVote(v); };
  const button = "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-[var(--mp-r-button)] px-3 text-[14px] font-medium text-[var(--mp-fg)] transition-colors hover:bg-[var(--mp-surface-sunken)]";
  if (vote) return <span ref={thanks} tabIndex={-1} className="inline-flex min-h-11 items-center text-[14px] text-[var(--mp-fg-muted)] outline-none">{copy.thanks}</span>;
  return (
    <div role="group" aria-label={copy.helped} className="flex items-center gap-1">
      <span aria-hidden className="me-1 text-[14px] text-[var(--mp-fg-muted)]">{copy.helped}</span>
      <button type="button" data-ai-help-vote="yes" aria-label={copy.yesAria} className={button} onClick={() => cast("yes")}><ThumbsUp className="h-4 w-4 text-[var(--mp-viridian)]" aria-hidden />{copy.yes}</button>
      <button type="button" data-ai-help-vote="no" aria-label={copy.noAria} className={button} onClick={() => cast("no")}><ThumbsDown className="h-4 w-4 text-[var(--mp-fg-muted)]" aria-hidden />{copy.no}</button>
    </div>
  );
}

function OwnQuestion({ copy, thread, draft }: { copy: AiHelpCopy; thread: HelpThread; draft: string }) {
  const send = (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (text) thread.ask({ kind: "own", text });
  };
  return (
    <form onSubmit={send} className="mt-3 flex items-center gap-2">
      <input
        type="text"
        dir="auto"
        value={draft}
        maxLength={4000}
        onChange={(e) => thread.setDraft(e.target.value)}
        placeholder={copy.ownPlaceholder}
        aria-label={copy.ownAria}
        className="min-h-11 min-w-0 flex-1 rounded-[var(--mp-r-button)] border border-[var(--mp-border-control)] bg-[var(--mp-surface)] px-4 text-[16px] text-[var(--mp-fg)] placeholder:text-[var(--mp-fg-muted)] sm:text-[14px]"
      />
      <button type="submit" disabled={!draft.trim()} aria-label={copy.ownSend} className="mp-btn mp-btn--success min-h-11 w-11 shrink-0 !p-0"><Send className="h-4 w-4 rtl:-scale-x-100" aria-hidden /></button>
    </form>
  );
}

/** Same reasons and wording as the assistant tab (UX-PRA-28): a failure is a system message, never an answer. */
function Failure({ failure, lang, onRetry }: { failure: AiFailure; lang: "de" | "en"; onRetry: () => void }) {
  const clock = resetClock(failure.resetAt, aiHelpCopy(lang).locale);
  const line = failure.kind === "daily_limit" ? (clock ? t("a23_ai_err_daily_at", lang).replace("{time}", clock) : t("a23_ai_err_daily", lang))
    : t(({ offline: "a23_ai_err_offline", timeout: "a23_ai_err_timeout", burst: "a23_ai_err_burst", monthly_limit: "a23_ai_err_monthly", plan: "a23_ai_err_plan", server: "a23_ai_err_server", network: "a23_ai_err_network" } as const)[failure.kind], lang);
  return (
    <Alert variant={failure.retryable ? "error" : "warning"}>
      <span className="block">{line}</span>
      {failure.retryable && <button type="button" className="mp-btn mp-btn--secondary mt-2 min-h-11" onClick={onRetry}>{t("request_retry", lang)}</button>}
      {failure.kind === "plan" && <a href="/pricing?gate=ai_chat" className="mp-btn mp-btn--primary mt-2 min-h-11">{t("practice_see_plans", lang)}</a>}
    </Alert>
  );
}

/** SPEC 3.5: the line that confirms the mail and unlocks the welcome credits. Its number comes from the server's rule. */
function ConfirmMail({ lang, copy }: { lang: "de" | "en"; copy: AiHelpCopy }) {
  const { firstRunConfirm } = useUserTier();
  const userId = getStoredSession()?.user?.id ?? "";
  return <EmailConfirmLine userId={userId} lang={lang} lineText={firstRunConfirm ? firstRunConfirmLine(firstRunConfirm, lang) : copy.confirmMail} className="mt-4" />;
}
