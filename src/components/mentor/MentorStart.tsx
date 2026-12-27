"use client";

/**
 * assistant-1225 (SPEC section 5, `mentor_start_v3`): the first screen of the mentor's own page. One clear
 * next step, taken from what the learner just did: the last wrong answer leads as a card, a medical topic,
 * the exam date and "where do I begin" follow as quiet rows, then the Today card. Without credits: what the
 * mentor does, the way to the credits when it is open, a sample answer, inviting colleagues, the price last.
 * It sends nothing itself: `onPick` hands the starter to the chat screen's normal turn.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, BookOpen, CalendarDays, Lightbulb, ListChecks, type LucideIcon } from "lucide-react";
import EmailConfirmLine from "@/components/email-confirm/EmailConfirmLine";
import { aiHelpCopy } from "@/components/ai-help/ai-help-copy";
import { Skeleton } from "@/components/ui";
import type { AiHelpStart, AiHelpWay } from "@/lib/ai-help/contract";
import { refreshAiHelp } from "@/lib/ai-help/useAiHelp";
import { authFetch } from "@/lib/authFetch";
import { firstRunConfirmLine } from "@/lib/first-five/confirm-card";
import { dualLang } from "@/lib/first-five/lang";
import { useUserTier } from "@/lib/hooks/useUserTier";
import type { MentorUiLang } from "@/lib/i18n-mentor";
import type { MentorPackageOffer, MentorUsageResponse } from "@/lib/mentor/contract";
import type { MentorStarterWord } from "@/lib/mentor/telemetry";
import { a39T } from "./a39-copy";
import { ReferCreditsNote, SampleAnswerBody, firstRunLine } from "./FirstRunCard";
import { aboutLine, hasFullBank, startCopy, startersFor, type MentorStarter, type StartPhase } from "./mentor-start";
import { sampleAnswer } from "./sample-answer";
import TodayCard from "./TodayCard";

const ICON: Record<MentorStarterWord, LucideIcon> = { own_mistake: Lightbulb, topic: BookOpen, dates: CalendarDays, today: ListChecks };
const NOTHING: AiHelpStart = { lastWrong: null, exam: null };
/** The starters wait for the own mistake, so nothing moves under a finger; after this time they come without it. */
const START_READ_MS = 4_000;

export interface MentorStartProps {
  lang: MentorUiLang;
  phase: StartPhase;
  /** null until the balance is known. */
  usage: MentorUsageResponse | null;
  offers: MentorPackageOffer[];
  way: AiHelpWay;
  learnerId: string;
  /** The screen's own line for a used up balance, with its packages link. */
  exhausted: { reason: string; href: string } | null;
  canSend: boolean;
  onPick: (starter: MentorStarter) => void;
  onPlan: (text: string) => void;
  /** Called once the page stood on the screen for a second (its quiet placeholder does not count). */
  onShown?: () => void;
  /** Test seam; production reads GET /api/ai-help/start. */
  given?: AiHelpStart;
}

export default function MentorStart({ lang, phase, usage, offers, way, learnerId, exhausted, canSend, onPick, onPlan, onShown, given }: MentorStartProps) {
  const copy = startCopy(lang);
  const [start, setStart] = useState<AiHelpStart | null>(given ?? null);
  const wanted = phase === "loading" || phase === "write";
  useEffect(() => {
    if (!wanted || start) return;
    let live = true;
    void (async () => {
      let next = NOTHING;
      try {
        const res = await authFetch("/api/ai-help/start", { timeoutMs: START_READ_MS, skipAuthRedirect: true });
        if (res.ok) next = { ...NOTHING, ...((await res.json()) as Partial<AiHelpStart>) };
      } catch { /* one starter less */ }
      if (live) setStart(next);
    })();
    return () => { live = false; };
  }, [wanted, start]);

  const shown = useRef(onShown);
  shown.current = onShown;
  const stands = phase !== "loading";
  useEffect(() => {
    if (!stands) return;
    const timer = setTimeout(() => shown.current?.(), 1_000);
    return () => clearTimeout(timer);
  }, [stands]);

  // The mail is confirmed in another tab: the other doors to the credits ask again when the learner comes back.
  useEffect(() => {
    if (way !== "confirm") return;
    const back = () => { if (document.visibilityState === "visible") void refreshAiHelp(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [way]);

  const v2 = usage ? usage.v2 === true : true;
  const starters = start ? startersFor({ lastWrong: start.lastWrong, exam: start.exam, v2, lang }) : [];
  const [lead, ...rest] = starters;
  const leads = lead?.kind === "own_mistake" || lead?.kind === "topic";
  return (
    <section data-mentor-start={phase} aria-labelledby="mentor-start-title" className="w-full max-w-2xl px-1.5 pb-2 pt-1 text-start sm:px-0 sm:pt-4">
      <h2 id="mentor-start-title" className="mp-h3 text-[var(--mp-fg)] sm:!text-[24px]">{copy.title}</h2>
      <p className="mt-1.5 max-w-[60ch] text-[14px] leading-snug text-[var(--mp-fg-muted)]">{aboutLine(lang, { v2, paid: hasFullBank(way) })}</p>

      {phase === "no_credits" && usage ? (
        <NoCredits lang={lang} usage={usage} offers={offers} way={way} learnerId={learnerId} exhausted={exhausted} />
      ) : phase === "paused" ? (
        <div className="mt-4 space-y-3"><TodayCard lang={lang} quiet /><Sample lang={lang} learnerId={learnerId} /></div>
      ) : phase === "loading" || !start ? (
        <div aria-busy="true" className="mt-4">
          <Skeleton className="h-36 w-full rounded-[var(--mp-r-card)]" />
          <Skeleton variant="text" lines={3} className="mt-5 space-y-6 px-1" />
        </div>
      ) : (
        <>
          <ul aria-label={copy.starters} className="mt-4">
            {leads && <li className="mb-2"><LeadStarter starter={lead} lang={lang} disabled={!canSend} onPick={onPick} /></li>}
            {(leads ? rest : starters).map((s) => {
              const Icon = ICON[s.kind];
              return (
                <li key={s.kind} className="border-b border-[var(--mp-border-subtle)] last:border-b-0">
                  <button type="button" data-mentor-starter={s.kind} disabled={!canSend} onClick={() => onPick(s)} className="flex min-h-12 w-full items-center gap-3 rounded-lg px-1.5 py-2.5 text-start text-[15px] leading-snug text-[var(--mp-fg)] transition-colors hover:bg-[var(--mp-surface-sunken)] disabled:opacity-60 motion-reduce:transition-none">
                    <Icon className="h-[18px] w-[18px] shrink-0 text-[var(--mp-fg-muted)]" aria-hidden />
                    <span className="min-w-0">{s.text}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-3"><TodayCard lang={lang} quiet onPlan={canSend ? onPlan : undefined} /></div>
        </>
      )}
    </section>
  );
}

/** The strongest element: what the learner just got wrong, or a topic of their exam. The whole card is the button. */
function LeadStarter({ starter, lang, disabled, onPick }: { starter: MentorStarter; lang: MentorUiLang; disabled: boolean; onPick: (starter: MentorStarter) => void }) {
  const copy = startCopy(lang);
  const own = starter.question;
  const Icon = ICON[starter.kind];
  return (
    <button type="button" data-mentor-starter={starter.kind} data-mentor-starter-lead disabled={disabled} onClick={() => onPick(starter)} className="mp-card mp-card--interactive block min-h-12 w-full p-4 text-start disabled:opacity-60">
      <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--mp-fg-muted)]"><Icon className="h-4 w-4 shrink-0 text-[var(--mp-viridian)]" aria-hidden />{own ? copy.ownLabel : copy.topicLabel}</span>
      {own ? (
        <>
          <span lang="de" dir="ltr" className="mt-1.5 line-clamp-2 text-[16px] font-medium leading-snug text-[var(--mp-fg)] [overflow-wrap:anywhere]">{own.stem}</span>
          {own.selected && <span className="mt-1 line-clamp-2 text-[14px] leading-snug text-[var(--mp-fg-muted)] [overflow-wrap:anywhere]">{a39T("your_choice", lang)}: <span lang="de" dir="ltr">{own.selected}</span></span>}
        </>
      ) : <span className="mt-1.5 block text-[16px] font-medium leading-snug text-[var(--mp-fg)]">{starter.text}</span>}
      <span className="mt-3 flex items-center gap-1.5 text-[15px] font-semibold text-[var(--mp-viridian)]">{own ? starter.text : copy.topicAction}<ArrowRight className="h-4 w-4 shrink-0 rtl:rotate-180" aria-hidden /></span>
    </button>
  );
}

/** The static sample answer (no model call, no credits): open for a newcomer, one tap away for everyone else. */
function Sample({ lang, learnerId, open: first = false }: { lang: MentorUiLang; learnerId: string; open?: boolean }) {
  const [open, setOpen] = useState(first);
  const sample = sampleAnswer(lang);
  if (!sample) return null;
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls="mentor-sample-answer" onClick={() => setOpen((v) => !v)} className="inline-flex min-h-11 items-center text-[14px] font-semibold text-[var(--mp-viridian)] underline underline-offset-2">{a39T(open ? "hide_sample" : "see_sample", lang)}</button>
      {open && <div id="mentor-sample-answer" className="mt-1 space-y-2"><SampleAnswerBody sample={sample} lang={lang} learnerId={learnerId} /></div>}
    </div>
  );
}

function NoCredits({ lang, usage, offers, way, learnerId, exhausted }: Pick<MentorStartProps, "lang" | "offers" | "way" | "learnerId" | "exhausted"> & { usage: MentorUsageResponse }) {
  const { firstRunConfirm } = useUserTier();
  const newcomer = usage.state === "none";
  // Prices arrive after the balance: say nothing until then, never "soon" to someone who can buy.
  const price = newcomer ? (offers.length > 0 || !usage.can_buy ? firstRunLine(offers, lang) : null) : exhausted?.reason ?? null;
  const href = newcomer ? "/mentor/packages?from=first_run" : usage.can_buy ? exhausted?.href : undefined;
  return (
    <div className="mt-4 space-y-4">
      {way === "confirm" && <EmailConfirmLine userId={learnerId} lang={dualLang(lang)} lineText={firstRunConfirm ? firstRunConfirmLine(firstRunConfirm, lang) : aiHelpCopy(lang).confirmMail} />}
      <Sample lang={lang} learnerId={learnerId} open={newcomer} />
      <TodayCard lang={lang} quiet />
      <ReferCreditsNote credits={usage.referral_credits} lang={lang} />
      <div data-mentor-start-price className="border-t border-[var(--mp-border)] pt-3 text-[13px] leading-snug text-[var(--mp-fg-muted)]">
        {price && <p>{price}</p>}
        {href && <Link href={href} className="inline-flex min-h-11 items-center underline underline-offset-2">{a39T("see_packages", lang)}</Link>}
      </div>
    </div>
  );
}
