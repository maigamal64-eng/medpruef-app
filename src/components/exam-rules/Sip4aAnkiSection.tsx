import Link from "next/link";
import { SIP4A_ANKI_COPY } from "@/lib/sip4a-anki-copy";
import type { FormatLanguage } from "@/lib/exam-formats";

/** "SIP 4a and Anki" section of /exam-formats/sip4a (a-answers-b6-1127). Copy and its limits: src/lib/sip4a-anki-copy.ts. */
export default function Sip4aAnkiSection({ lang }: { lang: FormatLanguage }) {
  const copy = SIP4A_ANKI_COPY;
  return <section aria-labelledby="sip4a-anki" className="mt-10 max-w-3xl" data-sip4a-anki>
    <h2 id="sip4a-anki" className="mb-4 text-xl font-bold">{copy.heading[lang]}</h2>
    <div className="space-y-4 text-sm leading-relaxed">
      {copy.paragraphs.map((p, i) => <p key={i}>{p[lang]}</p>)}
    </div>
    <Link href={copy.ctaHref} className="mt-5 inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">{copy.cta[lang]}</Link>
  </section>;
}
