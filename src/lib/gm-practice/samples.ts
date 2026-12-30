import { withLang } from "@/lib/guidance/public-links";
import { gmLang } from "./copy";

/**
 * Three forensic medicine questions a visitor may answer on /gerichtsmedizin
 * without an account (a-limit-free-1230): the subject has no question in the
 * free set, so the page used to end at the plans. Copied word for word from the
 * live rows named by id on 30 Dec 2026 (MedPrüf's own questions, each checked
 * twice); 115118 also names the exception of § 110 Abs. 2. When one of these rows is corrected, correct it here too.
 */
export interface GmSample {
  id: number;
  /** First 12 characters of the live row's content_hash when it was copied. */
  contentHash: string;
  question: string;
  options: readonly string[];
  /** Index of the right option. */
  correct: number;
  explanation: string;
  source: string;
  sourceUrl: string;
}

export const GM_SAMPLES: readonly GmSample[] = [
  {
    id: 115153,
    contentHash: "3a82d3549609",
    question: "Hellrote (kirschrote) Totenflecke bei einer Leiche aus einem Wohnungsbrand weisen am ehesten auf welche Vergiftung hin?",
    options: ["Opiatintoxikation", "Benzodiazepinintoxikation", "Methämoglobinbildner ohne Brandgeschehen", "Kohlenmonoxidvergiftung", "Paracetamolvergiftung"],
    correct: 3,
    explanation: "Kirschrote Totenflecke sind typisch für eine CO-Vergiftung. Gemeinsam mit Ruß in den Atemwegen und einem erhöhten COHb sprechen sie dafür, dass die Person zum Zeitpunkt des Brandes noch gelebt hat.",
    source: "Homicides Disguised as Fire Deaths. Acta Med Litu 2023",
    sourceUrl: "https://pmc.ncbi.nlm.nih.gov/articles/PMC10417010/",
  },
  {
    id: 115145,
    contentHash: "c9f75e1b816e",
    question: "Welcher Befund erlaubt bei der ärztlichen Leichenschau die sichere Feststellung des Todes?",
    options: ["Weite, lichtstarre Pupillen", "Ausgebildete Totenflecke", "Fehlender tastbarer Radialispuls", "Fehlende sichtbare Atembewegungen", "Kühle Haut an Händen und Füßen"],
    correct: 1,
    explanation: "Sichere Todeszeichen sind Totenflecke, Totenstarre und fortgeschrittene Leichenveränderungen. Pupillen, Puls, Atmung und Hauttemperatur sind unsichere Zeichen, die auch bei Scheintod, Hypothermie oder Intoxikation auffallen können.",
    source: "Madea B, Rothschild M. The post mortem external examination: determination of the cause and manner of death. Dtsch Arztebl Int 2010;107(33):575-88",
    sourceUrl: "https://pmc.ncbi.nlm.nih.gov/articles/PMC2936051/",
  },
  {
    id: 115118,
    contentHash: "394a36452225",
    question: "Ein Chirurg operiert lege artis, hat aber keine Einwilligung der entscheidungsfähigen Patientin eingeholt. Welcher Tatbestand kommt in Betracht?",
    options: ["Eigenmächtige Heilbehandlung nach § 110 StGB", "Keiner, weil die Operation lege artis war", "Unterlassung der Hilfeleistung nach § 95 StGB", "Tötung auf Verlangen nach § 77 StGB", "Ausschließlich ein Disziplinarvergehen ohne Strafbarkeit"],
    correct: 0,
    explanation: "§ 110 Abs. 1 StGB stellt die Behandlung ohne Einwilligung unter Strafe, auch wenn sie nach den Regeln der medizinischen Wissenschaft erfolgt. Die Einwilligung ist also unabhängig von der fachlichen Richtigkeit erforderlich. Eine Ausnahme regelt Abs. 2: wenn der Aufschub der Behandlung Leben oder Gesundheit ernstlich gefährden würde.",
    source: "StGB § 110 (Eigenmächtige Heilbehandlung)",
    sourceUrl: "https://www.jusline.at/gesetz/stgb/paragraf/110",
  },
];

/** The sample block in the learner's language, linked from the empty state of the quiz. */
export function gmSamplesHref(lang: string): string {
  return `${withLang("/gerichtsmedizin", gmLang(lang))}#beispielfragen`;
}
