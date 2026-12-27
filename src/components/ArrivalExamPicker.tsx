"use client";

import { useId } from "react";
import { GraduationCap, HeartPulse, Pill } from "lucide-react";
import { EXAM_SOURCE_IDS, type ExamSourceId } from "@/lib/topics";
import { getExamLabel } from "@/lib/master-locale/exam-label";
import { arrivalExamCopy } from "@/lib/first-five/arrival-exam";

const icons = { kenntnispruefung: GraduationCap, kmp_innsbruck: HeartPulse, pharma: Pill };

/** Keep one choice for all landing links. Campaign preselection is handled by the parent. */
export default function ArrivalExamPicker({ lang, value, onChange, ready }: {
  lang: "de" | "en";
  value: ExamSourceId;
  onChange: (id: ExamSourceId) => void;
  ready: boolean;
}) {
  const name = useId();
  return (
    <fieldset disabled={!ready} data-testid="arrival-exam-picker" className="min-w-0">
      <legend className="font-display text-lg font-bold leading-tight sm:text-xl">{arrivalExamCopy(lang).title}</legend>
      <div className="mt-3 grid gap-2">
        {EXAM_SOURCE_IDS.map(id => {
          const Icon = icons[id];
          return (
            <label key={id} className="lp-bank">
              <Icon aria-hidden="true" size={20} strokeWidth={1.8} />
              <span className="min-w-0 break-words">{getExamLabel(id, "full", lang)}</span>
              <input type="radio" name={name} value={id} checked={value === id}
                aria-describedby={value === id ? name + "-scope" : undefined}
                onChange={() => onChange(id)} />
            </label>
          );
        })}
      </div>
      <p id={name + "-scope"} className="mt-3 text-[13px] leading-5 text-[var(--mp-fg-muted)]" aria-live="polite">
        {getExamLabel(value, "bridge", lang)}.
      </p>
    </fieldset>
  );
}
