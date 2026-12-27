"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Coins, Gift } from "lucide-react";
import type { MentorPackageOffer } from "@/lib/mentor/contract";
import type { MentorUiLang } from "@/lib/i18n-mentor";
import { r3T } from "./r3-copy";
import { a39T } from "./a39-copy";
import { formatDate, formatEur } from "./view-model";
import { sampleAnswer, type SampleAnswer } from "./sample-answer";
import { SourceChips } from "./AnswerDetails";
import ReferralShareActions from "@/components/referrals/ReferralShareActions";
import { useReferralInvite } from "@/lib/hooks/useReferralInvite";
import { useUserTier } from "@/lib/hooks/useUserTier";
import { trackEvent } from "@/lib/tracker";
import EmailConfirmLine from "@/components/email-confirm/EmailConfirmLine";
import { firstRunConfirmLine } from "@/lib/first-five/confirm-card";
import { dualLang } from "@/lib/first-five/lang";

/** Cheapest renewing package by price; the first-run line quotes its row, never a typed price. */
export function entryOffer(offers: MentorPackageOffer[]): MentorPackageOffer | null {
  const subs = offers.filter((o) => o.kind === "subscription" && o.period_days);
  return subs.sort((a, b) => a.price_eur_cents - b.price_eur_cents)[0] ?? null;
}

export function firstRunLine(offers: MentorPackageOffer[], lang: MentorUiLang): string {
  const o = entryOffer(offers);
  return o ? a39T("first_run_price", lang, { price: formatEur(o.price_eur_cents, lang), credits: o.credits, days: o.period_days ?? 30 }) : a39T("first_run_soon", lang);
}

/**
 * a-mentor-open: the refer path next to buying, for the 0-credit state.
 * Rendered only when the usage response sends referral_credits (the program is
 * on and this account can open /referrals).
 * a-referral-surface: while REFERRAL_SURFACE_ENABLED is on (the invite route
 * answers enabled), the personal link is copied or shared in one tap here;
 * otherwise the note links to /referrals as before.
 */
export function ReferCreditsNote({ credits, lang }: { credits: number | undefined; lang: MentorUiLang }) {
  const { referralSurface } = useUserTier();
  const active = Boolean(credits && credits > 0) && referralSurface;
  const invite = useReferralInvite(active);
  const share = active && invite?.enabled && invite.link ? invite.link : null;
  useEffect(() => {
    if (share) trackEvent("referral_surface_shown", { surface: "mentor_zero" });
  }, [share]);
  if (!credits || credits <= 0) return null;
  return (
    <div data-mentor-refer className="mt-3 flex flex-col items-start gap-2 border-t border-[var(--mp-border)] pt-3">
      <p className="flex items-start gap-2 text-[13px] leading-snug text-[var(--mp-fg-muted)]"><Gift className="mt-0.5 h-4 w-4 shrink-0 text-[var(--mp-viridian)]" aria-hidden /><span>{a39T("refer_line", lang, { credits })}</span></p>
      {share
        ? <>
            <ReferralShareActions link={share} mentorCredits={invite?.mentorCredits ?? null} lang={lang} surface="mentor_zero" />
            <Link href="/referrals?from=mentor" className="mp-btn mp-btn--ghost min-h-11 text-[13px]">{a39T("refer_cta", lang)}</Link>
          </>
        : <Link href="/referrals?from=mentor" className="mp-btn mp-btn--secondary min-h-11">{a39T("refer_cta", lang)}</Link>}
    </div>
  );
}

/** The sample as question and answer; shared with the start page (assistant-1225, MentorStart). */
export function SampleAnswerBody({ sample, lang, learnerId, now }: { sample: SampleAnswer; lang: MentorUiLang; learnerId?: string; now?: Date }) {
  return (
    <>
      <p className="text-[12px] font-semibold uppercase tracking-wide text-[var(--mp-fg-subtle)]">{a39T("sample_label", lang, { date: formatDate(sample.readOn, lang) })}</p>
      <p dir="auto" className="ms-auto w-fit max-w-[90%] rounded-2xl rounded-ee-md bg-[var(--mp-oxford-blue)] px-3 py-2 text-[14px] text-white">{sample.question}</p>
      <div dir="auto" className="rounded-2xl border border-[var(--mp-border)] bg-[var(--mp-surface)] px-3 py-2 text-[14px] leading-relaxed text-[var(--mp-fg)]">
        <p className="font-semibold">{sample.lead}</p>
        <p className="mt-1">{sample.body}</p>
        <SourceChips citations={[sample.citation]} lang={lang} learnerId={learnerId} now={now} />
      </div>
      <p className="text-[12px] text-[var(--mp-fg-muted)]">{a39T("sample_note", lang)}</p>
    </>
  );
}

/**
 * MUX-19: state "none" is a first-run state. The price comes from the package
 * row, the sample answer is a static asset (no model call, no ledger write)
 * and the full disclaimer is shown once, here.
 */
export default function FirstRunCard({ offers, lang, learnerId, now, referCredits, prepared = false }: {
  offers: MentorPackageOffer[]; lang: MentorUiLang; learnerId?: string; now?: Date; referCredits?: number;
  /**
   * a-mentor-question-entry-v2: the learner came from a question with a drafted
   * message. Adds the prepared line above the price and hides the SIP4a sample
   * (off-topic here). False keeps today's card unchanged.
   */
  prepared?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // a-first-five-1104 (FIRST_RUN_CONFIRM_CARD_ENABLED + welcome grant on): an unverified account sees how to the free credits and can resend the link.
  const { firstRunConfirm } = useUserTier();
  const sample = prepared ? null : sampleAnswer(lang, now);
  return (
    <section data-mentor-first-run className="w-full max-w-md rounded-2xl border border-[var(--mp-border)] bg-[var(--mp-surface-raised)] p-4 text-start">
      {firstRunConfirm && learnerId && <EmailConfirmLine userId={learnerId} lang={dualLang(lang)} lineText={firstRunConfirmLine(firstRunConfirm, lang)} className="mb-3 !px-3 !py-2" />}
      {prepared && <p data-mentor-first-run-prepared className="mb-2 text-[14px] leading-snug text-[var(--mp-fg)]">{a39T("first_run_prepared", lang)}</p>}
      <p className="flex items-start gap-2 text-[15px] font-semibold leading-snug text-[var(--mp-fg)]"><Coins className="mt-0.5 h-5 w-5 shrink-0 text-[var(--mp-viridian)]" aria-hidden /><span>{firstRunLine(offers, lang)}</span></p>
      <p className="mt-2 text-[13px] text-[var(--mp-fg-muted)]">{a39T("proof", lang)}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href="/mentor/packages?from=first_run" className="mp-btn mp-btn--primary min-h-11">{a39T("see_packages", lang)}</Link>
        {sample && <button type="button" aria-expanded={open} aria-controls="mentor-sample-answer" className="mp-btn mp-btn--ghost min-h-11" onClick={() => setOpen((v) => !v)}>{a39T(open ? "hide_sample" : "see_sample", lang)}</button>}
      </div>
      <ReferCreditsNote credits={referCredits} lang={lang} />
      {sample && open && (
        <div id="mentor-sample-answer" className="mt-4 space-y-2 border-t border-[var(--mp-border)] pt-3">
          <SampleAnswerBody sample={sample} lang={lang} learnerId={learnerId} now={now} />
        </div>
      )}
      <p className="mt-3 text-[12px] leading-snug text-[var(--mp-fg-muted)]">{r3T("disclaimer", lang)} {r3T("dates", lang)}</p>
    </section>
  );
}
