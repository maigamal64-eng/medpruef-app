import AnswerSampleLink from "@/components/answer-pages/AnswerSampleLink";
import { bankForOfficialKey } from "@/lib/exam-dates";
import { formatDisplayDate, type FormatLanguage } from "@/lib/exam-formats";
import { nextSipWindow, type SipKey } from "@/lib/exam-calendar/sip-window";
import { registrationCondition } from "@/lib/i18n-dates";
import { FORMAT_COPY } from "@/lib/i18n-lb-formats";
import { sittingDatesFrozen } from "@/lib/sitting-pages";
import { SITTING_COPY } from "@/lib/sitting-pages/copy";

/**
 * Top of the exam calendar and of the SIP4a and SIP5a pages: the registration window of
 * the next SIP sittings and the free start (push plan, move 3). Every word comes from the
 * copy these pages already use; while the dates are frozen only the free start stays.
 */
export default function SipStart({ lang, now, exam, date }: { lang: FormatLanguage; now: Date; exam?: SipKey; date?: string }) {
  const c = SITTING_COPY[lang];
  const t = FORMAT_COPY[lang];
  const window = sittingDatesFrozen() ? null : nextSipWindow({ now, exam, date });
  const bank = bankForOfficialKey(exam ?? "sip4a");
  if (!bank) return null;
  const condition = window ? registrationCondition(window.sittings, lang) : "";
  // Sittings of one day share one line, each day with its official page.
  const unconfirmedDays = [...new Set(window?.unconfirmed.map((s) => s.date))].map((day) => window!.unconfirmed.filter((s) => s.date === day));
  return <section data-sip-start aria-label={c.registrationHeading} className="mp-card mb-8 min-w-0 max-w-3xl p-5 text-sm leading-relaxed">
    {window && <>
      {window.sittings.map((s) => <p key={`${s.exam_key}:${s.date}`} className="font-semibold">{s.learner_label[lang]}, <time dateTime={s.date}>{formatDisplayDate(s.date, lang)}</time></p>)}
      <p className="mt-2 text-base">{t.registration}: {t.opens} <strong><time dateTime={window.opens}>{formatDisplayDate(window.opens, lang)}</time></strong> {t.closes} <strong><time dateTime={window.closes}>{formatDisplayDate(window.closes, lang)}</time></strong></p>
      <p>{c.state[window.state]} <a href={window.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{c.official}</a></p>
      {condition && <p className="mt-2" data-registration-condition>{condition}</p>}
      {unconfirmedDays.map((day) => <p key={day[0].date} data-window-unknown className="mt-2"><strong>{day.map((s) => s.learner_label[lang]).join(", ")}, <time dateTime={day[0].date}>{formatDisplayDate(day[0].date, lang)}</time></strong>: {t.windowUnknown}. <a href={day[0].source_url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{c.official}</a></p>)}
    </>}
    <AnswerSampleLink bank={bank} label={c.sample} />
    <p className="mt-2 text-xs text-[var(--mp-fg-muted)]">{c.sampleNote}</p>
  </section>;
}
