"use client";

/** Three open questions on /gerichtsmedizin (a-limit-free-1230): no account, no quota, nothing stored. */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import AnswerSampleLink from "@/components/answer-pages/AnswerSampleLink";
import { trackFunnelEvent } from "@/lib/funnel-events";
import { GM_BANK } from "@/lib/gm-practice";
import { fill, gmCopy } from "@/lib/gm-practice/copy";
import { GM_SAMPLES } from "@/lib/gm-practice/samples";

export function GmSampleQuestions({ lang }: { lang: string }) {
  const c = gmCopy(lang);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const total = GM_SAMPLES.length;
  const sample = GM_SAMPLES[index];
  const answered = picked !== null;
  const last = index === total - 1;

  const pick = (option: number) => {
    if (answered) return;
    setPicked(option);
    trackFunnelEvent("cta_click", { surface: "gerichtsmedizin", cta: "sample_answer", exam: GM_BANK, value: String(index + 1) });
  };
  // Focus moves after the next question is on the page, so a screen reader reads that one.
  useEffect(() => { if (index > 0) heading.current?.focus(); }, [index]);
  const next = () => {
    setIndex(index + 1);
    setPicked(null);
  };

  return (
    <section id="beispielfragen" aria-labelledby="gm-samples-title" className="mp-card min-w-0 scroll-mt-20 p-5 sm:p-6" data-gm-samples>
      <h2 id="gm-samples-title" className="text-xl font-bold">{c.samplesTitle}</h2>
      <p className="mt-2 text-sm leading-relaxed text-[var(--mp-fg-muted)]">{[c.samplesBody, c.samplesLanguage].filter(Boolean).join(" ")}</p>
      <p className="mt-5 text-xs font-medium text-[var(--mp-fg-muted)]">{fill(c.sampleCount, { n: index + 1, total })}</p>
      <h3 ref={heading} tabIndex={-1} lang="de" className="mt-1 font-semibold leading-snug outline-none">{sample.question}</h3>
      <ul className="mt-3 space-y-2" lang="de">
        {sample.options.map((option, i) => {
          const state = !answered ? "open" : i === sample.correct ? "right" : i === picked ? "wrong" : "rest";
          return (
            <li key={option}>
              <button
                type="button"
                onClick={() => pick(i)}
                aria-disabled={answered}
                aria-pressed={i === picked}
                data-option-state={state}
                className={`flex min-h-11 w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left text-sm leading-relaxed ${
                  state === "right"
                    ? "border-[var(--mp-viridian)] bg-[var(--mp-success-bg)] font-semibold"
                    : state === "wrong"
                      ? "border-[var(--mp-error)]"
                      : "border-[var(--mp-border)]"
                } ${answered ? "cursor-default" : "hover:bg-[var(--mp-surface-sunken)]"}`}
              >
                <span aria-hidden className="shrink-0 font-semibold">{state === "right" ? "✓" : state === "wrong" ? "✕" : String.fromCharCode(65 + i)}</span>
                <span className="min-w-0 break-words">{option}{state === "right" || state === "wrong" ? <span className="sr-only"> ({state === "right" ? c.optionRight : c.optionWrong})</span> : null}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div aria-live="polite">
        {answered && (
          <div className="mt-4 text-sm leading-relaxed" data-gm-sample-result>
            <p className="font-semibold">{picked === sample.correct ? c.sampleRight : fill(c.sampleWrong, { answer: sample.options[sample.correct] })}</p>
            <p className="mt-2" lang="de">{sample.explanation}</p>
            <p className="mt-2 break-words text-xs text-[var(--mp-fg-muted)]">
              {c.source}: <a href={sample.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{sample.source}</a>
            </p>
          </div>
        )}
      </div>
      {answered && !last && <button type="button" onClick={next} className="mp-btn mp-btn--primary mt-4 min-h-11">{c.sampleNext}</button>}
      {answered && last && (
        <div className="mt-5 border-t border-[var(--mp-border)] pt-4 text-sm leading-relaxed" data-gm-samples-done>
          <p className="font-semibold">{c.sampleDone}</p>
          <AnswerSampleLink bank={GM_BANK} label={c.sampleFree} campaign="gm_samples" content="gerichtsmedizin" />
          <p className="mt-2 text-xs text-[var(--mp-fg-muted)]">{c.sampleFreeNote}</p>
          <p className="mt-3">
            {c.pagePro}{" "}
            <Link href="/pricing" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4" onClick={() => trackFunnelEvent("cta_click", { surface: "gerichtsmedizin", cta: "sample_plans", exam: GM_BANK })}>{c.samplePro}</Link>
          </p>
        </div>
      )}
    </section>
  );
}
