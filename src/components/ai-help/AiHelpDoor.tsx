"use client";

/**
 * assistant-1225 (SPEC 3.1): the row of the quiz footer while `ai_card_help` is on. The help stands left of
 * "Nächste Frage", same height, and is on the screen right after the answer. Switch off: the children alone,
 * exactly as before. The row sticks at every width through `[data-ai-help-row]` in globals.css.
 */
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { Lightbulb } from "lucide-react";
import { useAiHelp } from "@/lib/ai-help/useAiHelp";
import type { AiHelpOutcome, AiHelpWay } from "@/lib/ai-help/contract";
import { trackEvent } from "@/lib/tracker";
import { aiHelpCopy } from "./ai-help-copy";
import { doorShape, type DoorLabel } from "./ai-help-rules";
import { openCardHelp, readCardHelp, subscribeCardHelp } from "./card-channel";

export function AiHelpFooterRow({ questionId, lang, children }: { questionId: number; lang: string; children: ReactNode }) {
  const help = useAiHelp();
  // The card publishes only from an effect, so the server snapshot is always "no card".
  const published = useSyncExternalStore(subscribeCardHelp, readCardHelp, readCardHelp);
  if (!help.card) return <>{children}</>;
  const card = published?.questionId === questionId ? published : null;
  const shape = card ? doorShape({ card: help.card, way: help.way, outcome: card.outcome, opened: card.opened }) : null;
  return (
    <div data-ai-help-row className="flex items-stretch gap-2">
      {card && shape && <AiHelpDoor key={questionId} questionId={questionId} lang={lang} label={shape.label} dialog={shape.dialog} way={help.way} outcome={card.outcome} />}
      <div className="flex-[58]">{children}</div>
    </div>
  );
}

function AiHelpDoor({ questionId, lang, label, dialog, way, outcome }: { questionId: number; lang: string; label: DoorLabel; dialog: boolean; way: AiHelpWay; outcome: AiHelpOutcome }) {
  const copy = aiHelpCopy(lang);
  const ref = useRef<HTMLButtonElement>(null);
  const seen = useRef(false);
  // Seen: at least half of the door on the screen for one second, once per card.
  useEffect(() => {
    const el = ref.current;
    if (!el || seen.current || typeof IntersectionObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      clearTimeout(timer);
      if (!entry?.isIntersecting || seen.current) return;
      timer = setTimeout(() => { seen.current = true; observer.disconnect(); trackEvent("ai_help_seen", { way, outcome }); }, 1_000);
    }, { threshold: 0.5 });
    observer.observe(el);
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, [way, outcome]);
  const text = { why: copy.doorWhy, brief: copy.doorBrief, show: copy.doorShow }[label];
  const name = { why: copy.doorWhyAria, brief: copy.doorBriefAria, show: copy.doorShow }[label];
  return (
    <button
      ref={ref}
      type="button"
      data-ai-help-door={label}
      aria-label={name}
      aria-haspopup={dialog ? "dialog" : undefined}
      onClick={() => openCardHelp(questionId)}
      className="flex h-[52px] flex-[42] items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--mp-r-button)] border border-[var(--mp-border-control)] bg-[var(--mp-surface-raised)] px-1.5 text-[14px] font-semibold text-[var(--mp-viridian)] transition-colors hover:border-[var(--mp-viridian)] hover:bg-[var(--mp-surface-sunken)] min-[400px]:px-3 sm:text-[15px]"
    >
      <Lightbulb className="hidden h-[18px] w-[18px] shrink-0 min-[360px]:block" aria-hidden />
      {label === "show" ? (
        <>
          <span className="min-[480px]:hidden">{copy.doorShowShort}</span>
          <span className="hidden min-[480px]:inline">{text}</span>
        </>
      ) : text}
    </button>
  );
}
