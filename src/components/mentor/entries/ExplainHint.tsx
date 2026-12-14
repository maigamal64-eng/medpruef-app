"use client";

/**
 * a-explain-button-1214 (SPEC R11): the inline coachmark under the stem button. Not a modal, not a
 * banner, not part of useAnnouncementGate. The parent decides when it is due (explain-hint.ts).
 */
import { entryT } from "./entry-copy";

export function ExplainHint({ visible, lang, onDismiss, className }: { visible: boolean; lang: string; onDismiss: () => void; className?: string }) {
  if (!visible) return null;
  return (
    <div data-explain-hint className={`rounded-[var(--mp-r-button)] border border-[var(--mp-border)] bg-[var(--mp-surface-raised)] px-3 py-2 ${className ?? ""}`}>
      <p className="text-[13px] leading-snug text-[var(--mp-fg-muted)]">{entryT("hint_line", lang)}</p>
      <button type="button" onClick={onDismiss} className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-[var(--mp-viridian)] underline-offset-2 hover:underline">
        {entryT("hint_ok", lang)}
      </button>
    </div>
  );
}

export default ExplainHint;
