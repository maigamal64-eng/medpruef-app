import { answerPath, visibleAnswerPages } from "@/lib/answer-pages/registry";
import type { AnswerLang, Bilingual } from "@/lib/answer-pages/types";

/**
 * a-answers-b6-1127: in-body links from exam-formats pages that already rank to
 * answer pages Google has not crawled yet. Slugs are the German answer slugs under
 * /blog; the label is the page's own title. `lead` is a plain pointer phrase, never a fact.
 */
export interface ExamAnswerLink {
  slug: string;
  lead: Bilingual;
}

export const EXAM_ANSWER_HEADING: Bilingual = {
  de: "Antworten zu Fragen rund um diese Prüfung",
  en: "Answers to questions around this exam",
};

export const EXAM_ANSWER_LINKS: Record<string, readonly ExamAnswerLink[]> = {
  sip4a: [
    { slug: "sip4a-sip5a-bloecke-wiederholen-ganze-pruefung", lead: { de: "Nur einzelne Blöcke nicht bestanden?", en: "Failed only some blocks?" } },
    { slug: "nostrifizierung-pruefung-wiederholen-wie-oft", lead: { de: "Wie oft Sie eine Prüfung wiederholen dürfen:", en: "How often you may retake an exam:" } },
    { slug: "kenntnispruefung-vorbereitungskurs-oder-selbststudium-oesterreich", lead: { de: "Kurs oder Selbststudium mit Fragenbank:", en: "Course or self-study with a question bank:" } },
  ],
  stichprobentest: [
    { slug: "stichprobentest-offizielle-fragen-uebungsmaterial", lead: { de: "Offizielle Beispielfragen gesucht?", en: "Looking for official sample questions?" } },
    { slug: "stichprobentest-lernplan-zwoelf-wochen", lead: { de: "Ein Plan für die letzten zwölf Wochen:", en: "A plan for the last twelve weeks:" } },
    { slug: "kenntnispruefung-vorbereitungskurs-oder-selbststudium-oesterreich", lead: { de: "Kurs oder Selbststudium mit Fragenbank:", en: "Course or self-study with a question bank:" } },
    { slug: "nostrifizierung-graz-humanmedizin-unterlagen", lead: { de: "Antrag in Graz, die verlangten Unterlagen:", en: "Applying in Graz, the documents required:" } },
  ],
};

/** The links shown for `exam` in `lang`: only pages that are visible now, with their language-specific path. */
export function examAnswerLinkItems(exam: string, lang: AnswerLang, env: Record<string, string | undefined> = process.env): { slug: string; href: string; label: string; lead: string }[] {
  const visible = visibleAnswerPages(env);
  return (EXAM_ANSWER_LINKS[exam] ?? []).flatMap((link) => {
    const page = visible.find((p) => p.slug === link.slug);
    return page ? [{ slug: link.slug, href: answerPath(page, lang), label: page.title[lang], lead: link.lead[lang] }] : [];
  });
}
