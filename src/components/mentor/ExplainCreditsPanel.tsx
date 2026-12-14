"use client";

/**
 * a-explain-button-1214 (SPEC R18): what a free learner sees in the explain sheet when the mentor has
 * no credits for her. Replaces FirstRunCard (it leads with a package price) and the generic disabled
 * screen. Order: title, the email confirm line (only while that offer is on), the Pro line with a link
 * to the plans, the refer note (only while that program is on), the free path line, back to the
 * question. No price, no euro sign, no package name; pro_includes names no number.
 */
import Link from "next/link";
import { Coins } from "lucide-react";
import type { MentorUiLang } from "@/lib/i18n-mentor";
import { useUserTier } from "@/lib/hooks/useUserTier";
import EmailConfirmLine from "@/components/email-confirm/EmailConfirmLine";
import { firstRunConfirmLine } from "@/lib/first-five/confirm-card";
import { dualLang } from "@/lib/first-five/lang";
import { a39T } from "./a39-copy";
import { entryT } from "./entries/entry-copy";
import { ReferCreditsNote } from "./FirstRunCard";
import type { ExplainMoment, ExplainPanelKind } from "./explain-sheet-state";

export default function ExplainCreditsPanel({ lang, kind, moment, learnerId, referCredits, onBack }: {
  lang: MentorUiLang;
  kind: ExplainPanelKind;
  moment: ExplainMoment;
  learnerId?: string;
  referCredits?: number;
  onBack: () => void;
}) {
  const { firstRunConfirm } = useUserTier();
  return (
    <section data-explain-credits-panel={kind} className="w-full rounded-2xl border border-[var(--mp-border)] bg-[var(--mp-surface-raised)] p-4 text-start">
      <p className="flex items-start gap-2 text-[15px] font-semibold leading-snug text-[var(--mp-fg)]">
        <Coins className="mt-0.5 h-5 w-5 shrink-0 text-[var(--mp-viridian)]" aria-hidden />
        <span>{entryT("panel_title", lang)}</span>
      </p>
      {kind === "free_used"
        ? <p className="mt-3 text-[14px] leading-snug text-[var(--mp-fg)]">{entryT("free_used", lang)}</p>
        : firstRunConfirm && learnerId && <EmailConfirmLine userId={learnerId} lang={dualLang(lang)} lineText={firstRunConfirmLine(firstRunConfirm, lang)} className="mt-3 !px-3 !py-2" />}
      <p className="mt-3 text-[14px] leading-snug text-[var(--mp-fg)]">
        {entryT("pro_includes", lang)}{" "}
        <Link href="/pricing" className="inline-flex min-h-11 items-center font-semibold text-[var(--mp-viridian)] underline-offset-2 hover:underline">{entryT("see_plans", lang)}</Link>
      </p>
      <ReferCreditsNote credits={referCredits} lang={lang} />
      <p className="mt-3 text-[13px] leading-snug text-[var(--mp-fg-muted)]">{entryT(moment === "before_answer" ? "free_before" : "free_after", lang)}</p>
      <button type="button" data-explain-panel-back onClick={onBack} className="mp-btn mp-btn--primary mt-4 min-h-11">{a39T("back_to_question", lang)}</button>
    </section>
  );
}
