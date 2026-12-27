/**
 * Copy of the four Home lines (a-home-lines-1224). The ten strings are the
 * approved ones, byte-exact with their tokens (Lektor APPROVE 14 and 21 Dec
 * 2026: reports/growth-weekly/2026-12-14 and 2026-12-21, approved/copy.json);
 * tests/unit/a-home-lines/copy.test.ts pins each by hash. No date, link or
 * exam name is typed here: every token is filled from the learner's official
 * rows, and a line with a missing value is never shown. Pure.
 */
import { formatOfficialDate } from "@/lib/i18n-dates";
import { isoDayOf } from "@/lib/journey/moments";
import type { HomeLineId, HomeLinePlan } from "./rules";

export type HomeLineCopyKey = "g1" | "g2" | "h1_pro" | "h1_free" | "h3";
export type HomeLineLang = "de" | "en";

export const HOME_LINE_COPY: Readonly<Record<HomeLineCopyKey, Readonly<Record<HomeLineLang, string>>>> = {
  g1: {
    de: "Stichprobentest Innsbruck: Laut Medizinischer Universität Innsbruck endet die Anmeldefrist am {{IMED_REG_CLOSE}}. Die MedUni Wien nennt in ihrem Merkblatt für diesen Termin eine Einreichungsfrist bis {{MUW_FILING_CUTOFF}}: {{MUW_LINK}}. Bitte bestätigen Sie die Fristen bei der Universität, an der Sie Ihren Antrag eingereicht haben: {{IMED_LINK}}. Sobald Sie angemeldet sind, planen wir jede Woche bis zu Ihrem Termin. Welcher Plan bis dahin passt, zeigt Ihnen die Preisseite: {{PRICING_LINK}}",
    en: "Stichprobentest Innsbruck: according to the Medical University of Innsbruck, the registration deadline is {{IMED_REG_CLOSE}}. The MedUni Vienna Merkblatt gives a filing cutoff for this sitting of {{MUW_FILING_CUTOFF}}: {{MUW_LINK}}. Please confirm the deadlines with the university where you filed your application: {{IMED_LINK}}. Once you are registered, we plan every week up to your sitting. The pricing page shows which plan fits until then: {{PRICING_LINK}}",
  },
  g2: {
    de: "{{EXAM_NAME}}: Die Anmeldung ist offen. Laut Prüfungskalender der MedUni Wien endet sie am {{SIP_REG_CLOSE}}. Frist und offizielle Seite: {{SIP_LINK}}. Ihr Lernstand bleibt gespeichert. Welcher Plan bis zu Ihrem Termin passt, zeigt Ihnen die Preisseite: {{PRICING_LINK}}",
    en: "{{EXAM_NAME}}: registration is open. According to the MedUni Vienna exam calendar it closes on {{SIP_REG_CLOSE}}. Deadline and official page: {{SIP_LINK}}. Your progress stays saved. The pricing page shows which plan fits up to your sitting: {{PRICING_LINK}}",
  },
  h1_pro: {
    de: "Stichprobentest Innsbruck: Laut Medizinischer Universität Innsbruck ist Ihr Termin am {{SPT_DATE}} ({{IMED_LINK}}). Jetzt zählt das Üben unter Prüfungsbedingungen: die Prüfungssimulation mit Zeitlimit und Erklärungen in Ihrer Sprache. Ihr Lernstand bleibt gespeichert.",
    en: "Stichprobentest Innsbruck: according to the Medical University of Innsbruck, your sitting is on {{SPT_DATE}} ({{IMED_LINK}}). Now what counts is practising under exam conditions: the timed mock exam and explanations in your language. Your progress stays saved.",
  },
  h1_free: {
    de: "Stichprobentest Innsbruck: Laut Medizinischer Universität Innsbruck ist Ihr Termin am {{SPT_DATE}} ({{IMED_LINK}}). Jetzt zählt das Üben unter Prüfungsbedingungen. Die Prüfungssimulation mit Zeitlimit ist Teil von Pro. Ihr Lernstand bleibt gespeichert. Welcher Plan bis zu Ihrem Termin passt, zeigt Ihnen die Preisseite: {{PRICING_LINK}}",
    en: "Stichprobentest Innsbruck: according to the Medical University of Innsbruck, your sitting is on {{SPT_DATE}} ({{IMED_LINK}}). Now what counts is practising under exam conditions. The timed mock exam is part of Pro. Your progress stays saved. The pricing page shows which plan fits up to your sitting: {{PRICING_LINK}}",
  },
  h3: {
    de: "{{SITTING_NAME}}: Laut {{PUBLISHER_DE}} ist Ihr Termin am {{SITTING_DATE}} ({{SOURCE_LINK}}). Bis dahin hilft ein fester Rhythmus: jeden Tag ein kurzer Fragenblock und einmal pro Woche die Prüfungssimulation mit Zeitlimit. Ihr Lernstand bleibt gespeichert.",
    en: "{{SITTING_NAME}}: according to {{PUBLISHER_EN}}, your sitting is on {{SITTING_DATE}} ({{SOURCE_LINK}}). Until then a steady rhythm helps: a short block of questions every day and the timed mock exam once a week. Your progress stays saved.",
  },
};

/** Ids of the approved items; they travel as utm_campaign. */
export const HOME_LINE_ITEM_ID: Readonly<Record<HomeLineId, string>> = {
  g1: "g1-inapp-spt-anmeldung-innsbruck",
  g2: "g2-inapp-sip-anmeldung-offen",
  h1: "h1-inapp-spt-nach-anmeldung",
  h3: "h3-inapp-pro-rhythmus-termin",
};

/** German for the German interface, English for every other language. */
export function homeLineLang(lang: string | null | undefined): HomeLineLang {
  if (lang === "de") return "de";
  return "en";
}

export type LinePart =
  | { kind: "text"; text: string }
  | { kind: "official"; host: string; href: string }
  | { kind: "pricing"; href: string };

function officialLink(url: string | undefined): LinePart | null {
  if (!url?.startsWith("https://")) return null;
  try {
    return { kind: "official", host: new URL(url).hostname.replace(/^www\./, ""), href: url };
  } catch {
    return null;
  }
}

/** The approved line for this plan with every token filled, or null when a value is missing. */
export function fillHomeLine(plan: HomeLinePlan, lang: string): LinePart[] | null {
  const l = homeLineLang(lang);
  const { line, variant, row, merkblatt } = plan;
  const key: HomeLineCopyKey = line === "h1" ? (variant === "pro" ? "h1_pro" : "h1_free") : line;
  const text = (value: string | null | undefined): LinePart | null => (value ? { kind: "text", text: value } : null);
  const date = (iso: string | null | undefined): LinePart | null => {
    const day = isoDayOf(iso);
    return day ? text(formatOfficialDate(day, l)) : null;
  };
  const stp = row.exam_key === "stichprobentest";
  const examName = row.exam_key === "sip4a" ? "SIP4a" : row.exam_key === "sip5a" ? "SIP5a" : null;
  const rowLink = officialLink(row.source_url);
  const values: Record<string, LinePart | null> = {
    IMED_REG_CLOSE: date(row.registration_closes),
    IMED_LINK: rowLink,
    MUW_FILING_CUTOFF: date(merkblatt?.registration_closes),
    MUW_LINK: officialLink(merkblatt?.source_url),
    EXAM_NAME: text(examName),
    SIP_REG_CLOSE: date(row.registration_closes),
    SIP_LINK: rowLink,
    SPT_DATE: date(row.date),
    SITTING_NAME: text(stp ? row.learner_label[l] : examName),
    SITTING_DATE: date(row.date),
    PUBLISHER_DE: text(stp ? "Medizinischer Universität Innsbruck" : "Prüfungskalender der MedUni Wien"),
    PUBLISHER_EN: text(stp ? "the Medical University of Innsbruck" : "the MedUni Vienna exam calendar"),
    SOURCE_LINK: rowLink,
    PRICING_LINK: { kind: "pricing", href: `/pricing?utm_source=app&utm_medium=home-line&utm_campaign=${HOME_LINE_ITEM_ID[line]}` },
  };

  const out: LinePart[] = [];
  // Odd pieces are token names.
  for (const [i, piece] of HOME_LINE_COPY[key][l].split(/\{\{(\w+)\}\}/).entries()) {
    const part: LinePart | null = i % 2 ? values[piece] ?? null : { kind: "text", text: piece };
    if (!part) return null;
    const last = out.at(-1);
    if (part.kind === "text" && last?.kind === "text") last.text += part.text;
    else if (part.kind !== "text" || part.text) out.push(part);
  }
  return out.some((p) => p.kind === "text" && /\{\{|\}\}/.test(p.text)) ? null : out;
}
