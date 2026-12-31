"use client";

/**
 * The near-exam lines on a wall (a-near-exam-pass-0102). Text only for a
 * known sitting: the wall's own plans button carries the sitting. The ask
 * adds its "Termin eintragen" link and leaves the way to the plans in place.
 * Logs near_exam_line_shown once per mount, i.e. once per wall view, so a wall
 * keeps it mounted while the line is "none" (it renders nothing then). A card
 * that waits behind an open sheet passes visible={false} until it is seen.
 */
import { useEffect, useRef } from "react";
import Link from "next/link";
import { trackEvent } from "@/lib/tracker";
import { nearExamClickLine, nearExamShown, type NearExamGate, type NearExamLine, type NearExamSurface } from "@/lib/near-exam/contract";

export default function NearExamLines({ line, surface, gate, visible = true, className = "", onAskClick }: {
  line: NearExamLine;
  surface: NearExamSurface;
  gate: NearExamGate;
  visible?: boolean;
  className?: string;
  onAskClick?: () => void;
}) {
  const sent = useRef(false);
  useEffect(() => {
    const shown = nearExamShown(line, surface);
    if (!shown || !visible || sent.current) return;
    sent.current = true;
    trackEvent("near_exam_line_shown", shown);
  }, [line, surface, visible]);
  if (line.state === "none") return null;
  return (
    <div className={`flex flex-col items-start gap-2 text-sm text-[var(--mp-fg)] ${className}`} data-testid="near-exam-lines" data-kind={line.kind}>
      {line.lines.map((l) => <p key={l} className="m-0">{l}</p>)}
      {line.state === "ask" && (
        <Link
          href={line.cta.href}
          className="inline-flex min-h-11 items-center font-semibold underline"
          onClick={() => { trackEvent("paywall_click", { target: "add_sitting", gate, ...nearExamClickLine(line) }); onAskClick?.(); }}
        >
          {line.cta.label}
        </Link>
      )}
    </div>
  );
}
