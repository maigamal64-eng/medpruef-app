"use client";

/**
 * One calm upgrade card for a free learner whose practice ended at the free
 * wall (a-paywall-deadend-fix): the title, up to three short lines, "Tarife
 * ansehen" to /pricing with the bank, and an optional way home. Copy comes
 * from src/lib/i18n-free-wall.ts; no prices. With a near-exam line
 * (a-near-exam-pass-0102) the learner's sitting and the plans up to it take
 * the place of the plan-fit sentence, and the button carries the sitting.
 */
import Link from "next/link";
import { Lock } from "lucide-react";
import NearExamLines from "@/components/NearExamLines";
import type { WallCardText } from "@/lib/i18n-free-wall";
import type { NearExamLine, NearExamSurface } from "@/lib/near-exam/contract";

export interface FreeWallCardProps {
  text: WallCardText;
  pricingHref: string;
  /** Omitted on Home, where the card sits on the page it would link to. */
  homeHref?: string;
  testId: string;
  onPricingClick?: () => void;
  className?: string;
  near?: NearExamLine;
  nearSurface?: NearExamSurface;
  /** False while the sheet still covers the card. */
  nearVisible?: boolean;
}

export default function FreeWallCard({ text, pricingHref, homeHref, testId, onPricingClick, className, near, nearSurface = "wall_card", nearVisible }: FreeWallCardProps) {
  const line = near && near.state !== "none" ? near : null;
  const cta = line?.state === "sitting" ? line.cta : null;
  return (
    <div className={`mp-card p-5 text-left ${className ?? ""}`} data-testid={testId}>
      <div className="flex items-start gap-3">
        <span aria-hidden className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--mp-surface-sunken)] text-[var(--mp-fg-muted)]">
          <Lock size={16} />
        </span>
        <div className="min-w-0">
          <h2 className="mp-h3 break-words text-[var(--mp-fg)]">{text.title}</h2>
          {(line ? text.lines.filter((l) => l !== text.fits) : text.lines).map((l) => (
            <p key={l} className="mt-1 text-sm text-[var(--mp-fg-muted)]">{l}</p>
          ))}
          {near && <NearExamLines line={near} surface={nearSurface} gate="qbank_limit" visible={nearVisible} className="mt-2" />}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href={cta ? cta.href : pricingHref} className="mp-btn mp-btn--primary min-h-11" onClick={onPricingClick}>
          {cta ? cta.label : text.primary}
        </Link>
        {homeHref && (
          <Link href={homeHref} className="mp-btn mp-btn--secondary min-h-11">
            {text.secondary}
          </Link>
        )}
      </div>
    </div>
  );
}
