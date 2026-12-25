import type { MentorLang } from "@/lib/mentor/contract";

/**
 * a-mentor-cut-1228. The numbers and the wording are those of the checked crisis reply
 * (src/lib/mentor/crisis-reply.ts, read on the official pages on 25 Dec 2026); a test holds the two together.
 */
const LINE: Readonly<Record<MentorLang, string>> = {
  de: "Wenn es Ihnen sehr schlecht geht: Die Telefonseelsorge hilft Ihnen sofort, kostenlos und rund um die Uhr.",
  en: "If you are feeling very bad: the crisis line Telefonseelsorge helps you right now, free of charge, day and night.",
  ar: "لو الإحساس صعب جدًا: خط الدعم النفسي Telefonseelsorge فيه مساعدة حالًا، مجاني وشغال 24 ساعة.",
  fr: "Si vous allez très mal : la ligne d'écoute Telefonseelsorge vous aide tout de suite, gratuitement, jour et nuit.",
  tr: "Kendinizi çok kötü hissediyorsanız: Telefonseelsorge (kriz hattı) hemen yardım eder; ücretsizdir ve gece gündüz açıktır.",
  ru: "Если вам очень плохо: телефон доверия Telefonseelsorge поможет вам сразу, бесплатно и круглосуточно.",
  uk: "Якщо вам дуже погано: телефон довіри Telefonseelsorge допоможе вам одразу, безкоштовно й цілодобово.",
};
export const CRISIS_LINE_NUMBERS = [{ number: "142", region: "AT" }, { number: "116123", region: "DE" }] as const;

const TEL = "inline-flex min-h-11 min-w-11 items-center justify-center font-semibold text-[var(--mp-cta-blue)] underline underline-offset-2";

function TelLink({ number }: { number: string }) {
  return <bdi dir="ltr"><a href={`tel:${number.replace(/\s/g, "")}`} className={TEL}>{number}</a></bdi>;
}

/** One small fixed line under a locked mentor field: who cannot write can still call. */
export default function CrisisLine({ lang }: { lang: MentorLang }) {
  const countries = new Intl.DisplayNames([lang], { type: "region" });
  return (
    <div data-crisis-line lang={lang} dir={lang === "ar" ? "rtl" : "ltr"} className="bg-[var(--mp-surface-raised)] px-3 pb-1 sm:px-4 lg:px-8">
      <div className="mx-auto w-full max-w-3xl text-[12px] leading-4 text-[var(--mp-fg-muted)]">
        <p>{LINE[lang]}</p>
        <p className="flex flex-wrap gap-x-5">
          {CRISIS_LINE_NUMBERS.map(({ number, region }) => <span key={number} className="inline-flex items-center gap-1"><TelLink number={number} />{countries.of(region)}</span>)}
        </p>
      </div>
    </div>
  );
}

const REPLY_NUMBERS = /([phone]|116123|142|144|112)/;

/** The fixed crisis reply, also restored from history: the only answer that names all five numbers. */
export function isCrisisReply(text: string | undefined): boolean {
  return !!text && ["142", "144", "112", "[phone]", "116123"].every((n) => text.includes(n));
}

/** The crisis reply with every number as a call link. */
export function CrisisText({ text }: { text: string }) {
  return (
    <div data-crisis-reply className="space-y-3 text-[14.5px] leading-relaxed text-[var(--mp-fg)]">
      {text.split("\n\n").map((paragraph, i) => (
        <p key={i} dir="auto" className="break-words">
          {paragraph.split(REPLY_NUMBERS).map((part, j) => (j % 2 === 1 ? <TelLink key={j} number={part} /> : part))}
        </p>
      ))}
    </div>
  );
}
