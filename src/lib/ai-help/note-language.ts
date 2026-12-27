/**
 * assistant-1225 M5: is a study note clearly in another language than the one the learner chose?
 * Conservative like the mentor's check (answer-language.ts): German terms, bracketed and quoted text do
 * not count, and a doubtful note is never asked for again. Pure.
 */
import { answerLanguageMismatch, detectAnswerLang } from "@/lib/mentor/answer-language";
import type { MentorLang } from "@/lib/mentor/contract";

/** The readable text of parsed notes (titles and block texts, no tags or references). */
function noteText(notes: readonly unknown[]): string {
  const out: string[] = [];
  const add = (v: unknown) => { if (typeof v === "string") out.push(v); };
  for (const n of notes) {
    if (!n || typeof n !== "object") continue;
    const { title, blocks } = n as { title?: unknown; blocks?: unknown };
    add(title);
    for (const b of Array.isArray(blocks) ? blocks : []) {
      if (!b || typeof b !== "object") continue;
      const { front, back, text } = b as { front?: unknown; back?: unknown; text?: unknown };
      [front, back, text].forEach(add);
    }
  }
  return out.join("\n");
}

/** The language the notes are clearly written in when it is not the wanted one, else null. */
export function noteLanguageMismatch(notes: readonly unknown[], wanted: string): MentorLang | null {
  const text = noteText(notes);
  // The mentor's check does not know Serbian; clear German or English prose is still the wrong language.
  if (wanted === "sr") {
    const lang = detectAnswerLang(text);
    return lang === "de" || lang === "en" ? lang : null;
  }
  return answerLanguageMismatch(text, wanted as MentorLang);
}
