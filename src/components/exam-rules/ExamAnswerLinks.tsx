import Link from "next/link";
import { EXAM_ANSWER_HEADING, examAnswerLinkItems } from "@/lib/exam-answer-links";
import type { FormatLanguage } from "@/lib/exam-formats";

/** In-body links to answer pages that Google has not crawled yet (a-answers-b6-1127). Renders only while the answer pages are on. */
export default function ExamAnswerLinks({ exam, lang }: { exam: string; lang: FormatLanguage }) {
  const items = examAnswerLinkItems(exam, lang);
  if (!items.length) return null;
  return <section aria-labelledby="exam-answers" className="mt-10 max-w-3xl" data-exam-answer-links>
    <h2 id="exam-answers" className="mb-4 text-xl font-bold">{EXAM_ANSWER_HEADING[lang]}</h2>
    <ul className="space-y-3 text-sm leading-relaxed">
      {items.map((item) => <li key={item.slug}>{item.lead}{" "}
        <Link href={item.href} className="font-semibold underline underline-offset-4">{item.label}</Link>
      </li>)}
    </ul>
  </section>;
}
