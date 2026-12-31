/**
 * Every sentence of a-near-exam-pass-0102 (Lektor:
 * reports/track-b-2026-10-11/handover/a-near-exam-pass-0102/lektor.md; change
 * a string only with a new Lektor APPROVE). No date, price, plan name, number
 * of days or total is typed here: code fills them from OFFICIAL_SITTINGS,
 * TIERS and sittingFit. German and English; any other language reads English.
 *
 * Not here because they already have an owner: the ask line and its button
 * (A1_ASK_LINE), the plan-fit sentence (sittingLinkCopy().fitLine) and
 * "noch 9 Tage" (daysLeftText).
 */
import { freeEmptyLang, type FreeEmptyLang } from "@/lib/free-empty-sitting/copy";

export type NearExamLang = FreeEmptyLang;
export const nearExamLang = freeEmptyLang;

interface NearExamCopy {
  /** 1 to 90 days away: the sitting and the days left. */
  sittingNear: string;
  /** More than 90 days away: the sitting, followed by the plan-fit sentence. */
  sittingFar: string;
  pass: string;
  monthlyOne: string;
  monthlyMany: string;
  /** The plan-fit sentence when the marked plan is not, or may not be, the lowest total the learner can book. */
  fitNeutral: string;
  fitRenews: string;
  /** The 6-month plan is stopped for the learner after the exam date (half-year-server.ts). */
  fitRenewsHalfYear: string;
  fitOneTime: string;
  ctaPlans: string;
  /** Settings, after the steps to cancel: the sitting lies after the end of the access. */
  cancelThenPass: string;
  /** Settings, after the steps to cancel: the access already reaches past the sitting. */
  cancelCovered: string;
}

export const NEAR_EXAM_COPY: Record<NearExamLang, NearExamCopy> = {
  de: {
    sittingNear: "Ihr Termin: {sitting}, {left}.",
    sittingFar: "Ihr Termin: {sitting}. {fit}",
    pass: "{plan}: {price} für {days} Tage, das reicht bis zu Ihrem Termin. Er verlängert sich alle {days} Tage, bis Sie kündigen.",
    monthlyOne: "{plan}: eine Zahlung alle {days} Tage, bis Sie kündigen. Bis zu Ihrem Termin ist das 1 Zahlung, insgesamt {total}.",
    monthlyMany: "{plan}: eine Zahlung alle {days} Tage, bis Sie kündigen. Bis zu Ihrem Termin sind das {n} Zahlungen, insgesamt {total}.",
    fitNeutral: "Dieser Tarif passt zu Ihrem Termin: {plan}. Bis zu Ihrem Termin insgesamt {total}.",
    fitRenews: "Dieser Tarif verlängert sich alle {days} Tage, bis Sie kündigen.",
    fitRenewsHalfYear: "Dieser Tarif verlängert sich alle {days} Tage, bis Sie kündigen. Ist Ihr Prüfungstermin vorbei, verlängert er sich nicht mehr.",
    fitOneTime: "Dieser Tarif ist eine Einmalzahlung und verlängert sich nicht.",
    ctaPlans: "Tarife bis zu Ihrem Termin ansehen",
    cancelThenPass: "Nach der Kündigung läuft Ihr Zugang bis {end}. Ab dann können Sie für Ihren Termin ({sitting}) den {plan} buchen: {price} für {days} Tage. Er verlängert sich alle {days} Tage, bis Sie kündigen.",
    cancelCovered: "Nach der Kündigung läuft Ihr Zugang bis {end}. Ihr Termin ({sitting}) liegt davor.",
  },
  en: {
    sittingNear: "Your sitting: {sitting}, {left}.",
    sittingFar: "Your sitting: {sitting}. {fit}",
    pass: "{plan}: {price} for {days} days, which reaches your sitting. It renews every {days} days until you cancel.",
    monthlyOne: "{plan}: one payment every {days} days until you cancel. Up to your sitting that is 1 payment, {total} in total.",
    monthlyMany: "{plan}: one payment every {days} days until you cancel. Up to your sitting that is {n} payments, {total} in total.",
    fitNeutral: "This plan fits your sitting: {plan}. Up to your sitting, {total} in total.",
    fitRenews: "This plan renews every {days} days until you cancel.",
    fitRenewsHalfYear: "This plan renews every {days} days until you cancel. Once your exam date has passed, it stops renewing.",
    fitOneTime: "This plan is a one-time payment and does not renew.",
    ctaPlans: "See the plans up to your sitting",
    cancelThenPass: "After cancellation, your access runs until {end}. From then on you can book the {plan} for your sitting ({sitting}): {price} for {days} days. It renews every {days} days until you cancel.",
    cancelCovered: "After cancellation, your access runs until {end}. Your sitting ({sitting}) is before that.",
  },
};
