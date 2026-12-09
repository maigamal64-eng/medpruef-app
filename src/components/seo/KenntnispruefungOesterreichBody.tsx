import Link from "next/link";
import HubLink from "@/components/seo/HubLink";
import { getUpcomingOfficialFor } from "@/lib/exam-dates";
import { formatOfficialDate } from "@/lib/i18n-dates";
import { formatGuidanceDate } from "@/lib/guidance/facts";
import { publisherName } from "@/lib/publisher-names";
import { answerPath, visibleAnswerPages } from "@/lib/answer-pages/registry";
import {
  HUB_COPY,
  HUB_GUIDE_SLUGS,
  HUB_READ_ON,
  HUB_SOURCES,
  type HubLang,
  type HubSource,
} from "@/lib/seo/kenntnispruefung-oesterreich-copy";

/** Dates and guide titles exist in DE and EN; Arabic readers get the English forms. */
const DATE_LANG = { de: "de", en: "en", ar: "en" } as const;
const card = "my-3 rounded-2xl border border-[var(--mp-border)] bg-[var(--mp-surface-raised)] p-4 sm:p-5";
/** Wraps text of another language inside a panel (screen readers, bidi). */
function L({ lang, panel, children }: { lang: "de" | "en"; panel: HubLang; children: React.ReactNode }) {
  return panel === "ar" ? <span lang={lang} dir="ltr">{children}</span> : <>{children}</>;
}
const linkCls = "underline underline-offset-2";
const btn = "inline-flex min-h-11 items-center justify-center rounded-lg border border-[var(--mp-border)] px-4 py-2 text-sm font-semibold hover:border-[var(--mp-viridian)]";

/** "Stand <read date>, Quelle: <link>" for one official figure. */
function Stamp({ source, lang }: { source: HubSource; lang: HubLang }) {
  const dateLang = DATE_LANG[lang];
  return (
    <span className="mt-1 block text-xs text-[var(--mp-fg-subtle)]">
      {HUB_COPY.stamp[lang]}{" "}<L lang="en" panel={lang}>{formatGuidanceDate(HUB_READ_ON, dateLang)}</L>{", "}{HUB_COPY.sourceWord[lang]}{": "}
      <a href={HUB_SOURCES[source.key]} target="_blank" rel="noreferrer" className={linkCls}>{source.label[lang]}</a>
    </span>
  );
}

/** Stichprobentest sittings, self-ageing: every date comes from OFFICIAL_SITTINGS, none is typed in copy. */
function Sittings({ lang, now }: { lang: HubLang; now: Date }) {
  const c = HUB_COPY;
  const dateLang = DATE_LANG[lang];
  const rows = getUpcomingOfficialFor({ exams: ["stichprobentest"], now });
  const byDate = new Map<string, typeof rows>();
  for (const r of rows) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);
  return (
    <div className={card} data-hub-sittings>
      {byDate.size === 0 ? (
        <p className="text-sm">{c.datesNone[lang]}</p>
      ) : (
        <ul className="space-y-3 text-sm">
          {[...byDate.entries()].map(([date, group]) => (
            <li key={date} data-hub-sitting={date}>
              <p className="font-semibold"><L lang="en" panel={lang}>{group[0].learner_label[dateLang]}{": "}{formatOfficialDate(date, dateLang)}</L></p>
              <ul className="mt-1 space-y-1 text-[var(--mp-fg-muted)]">
                {group.map((r) => (
                  <li key={`${r.publisher}-${r.deadline_type}`}>
                    {r.deadline_type === "filing_cutoff" ? c.deadlineFiling[lang] : c.deadlineRegistration[lang]}
                    {r.registration_closes ? <>{" "}<L lang="en" panel={lang}>{formatOfficialDate(r.registration_closes, dateLang)}</L></> : null}
                    {", "}<L lang="en" panel={lang}>{publisherName(r.publisher, dateLang)}</L>{". "}
                    {c.stamp[lang]}{" "}<L lang="en" panel={lang}>{formatGuidanceDate(r.read_on, dateLang)}</L>{", "}{c.sourceWord[lang]}{": "}
                    <a href={r.source_url} target="_blank" rel="noreferrer" className={linkCls}><L lang="en" panel={lang}>{publisherName(r.publisher, dateLang)}</L></a>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-[var(--mp-fg-muted)]">{c.datesNote[lang]}</p>
      <Link href={dateLang === "en" ? "/pruefungskalender?lang=en" : "/pruefungskalender"} className={`${btn} mt-3`}>{c.datesCalendar[lang]}</Link>
    </div>
  );
}

/** One language panel of /kenntnispruefung-oesterreich, rendered on the server. */
export default function KenntnispruefungOesterreichBody({ lang, now = new Date() }: { lang: HubLang; now?: Date }) {
  const c = HUB_COPY;
  const dateLang = DATE_LANG[lang];
  const dir = lang === "ar" ? "rtl" : "ltr";
  const guides = visibleAnswerPages().filter((p) => (HUB_GUIDE_SLUGS as readonly string[]).includes(p.slug));
  const withLang = (href: string) => (dateLang === "en" ? `${href}${href.includes("?") ? "&" : "?"}lang=en` : href);
  return (
    <div lang={lang} dir={dir} className="mx-auto max-w-4xl break-words px-4 py-8 lg:px-8" data-hub-panel={lang}>
      <p className="text-xs font-semibold uppercase tracking-wider text-[var(--mp-fg-subtle)]">{c.kicker[lang]}</p>
      <h1 className="font-display mt-2 text-3xl font-bold sm:text-4xl">{c.h1[lang]}</h1>

      <section aria-labelledby={`hub-answer-${lang}`} className="mt-6">
        <h2 id={`hub-answer-${lang}`} className="text-lg font-bold">{c.answerHeading[lang]}</h2>
        <div className={card}>
          <p className="text-[15px]" data-hub-answer>{c.answer[lang]}</p>
          <p className="mt-3 text-xs text-[var(--mp-fg-muted)]">{c.disclaimer[lang]}</p>
        </div>
      </section>

      <section aria-labelledby={`hub-branches-${lang}`} className="mt-8">
        <h2 id={`hub-branches-${lang}`} className="text-lg font-bold">{c.branchesHeading[lang]}</h2>
        <p className="mt-1 text-sm text-[var(--mp-fg-muted)]">{c.branchesNote[lang]}</p>
        <ul className="mt-3 grid gap-3" data-hub-branches>
          {c.branches.map((b, i) => (
            <li key={i} className={card + " !my-0"}>
              <p className="font-semibold">{b.who[lang]}</p>
              <p className="mt-1 text-sm">{b.route[lang]}</p>
              <Stamp source={b.source} lang={lang} />
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby={`hub-steps-${lang}`} className="mt-8">
        <h2 id={`hub-steps-${lang}`} className="text-lg font-bold">{c.stepsHeading[lang]}</h2>
        <ol className="mt-3 grid gap-3" data-hub-steps>
          {c.steps.map((s, i) => (
            <li key={i} className={card + " !my-0"}>
              <p className="font-semibold">{s.title[lang]}</p>
              <p className="mt-1 text-sm">{s.text[lang]}</p>
              <Stamp source={s.source} lang={lang} />
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby={`hub-stp-${lang}`} className="mt-8">
        <h2 id={`hub-stp-${lang}`} className="text-lg font-bold">{c.stpHeading[lang]}</h2>
        <div className={card}>
          <ul className="space-y-3 text-sm">
            {c.stpFacts.map((f, i) => (
              <li key={i}>{f.text[lang]}<Stamp source={f.source} lang={lang} /></li>
            ))}
          </ul>
        </div>
        <div className={card + " border-[var(--mp-viridian)]"} data-hub-always>
          <p className="font-semibold">{c.alwaysHeading[lang]}</p>
          <p className="mt-1 text-sm">{c.always.text[lang]}</p>
          <Stamp source={c.always.source} lang={lang} />
        </div>
        <h3 className="mt-4 font-semibold">{c.datesHeading[lang]}</h3>
        <Sittings lang={lang} now={now} />
      </section>

      <section aria-labelledby={`hub-contrast-${lang}`} className="mt-8">
        <h2 id={`hub-contrast-${lang}`} className="text-lg font-bold">{c.contrastHeading[lang]}</h2>
        <div className="mt-3 overflow-x-auto rounded-2xl border border-[var(--mp-border)] bg-[var(--mp-surface-raised)]">
          <table className="w-full min-w-[520px] text-start text-sm" data-hub-contrast>
            <thead>
              <tr className="border-b border-[var(--mp-border)] text-start">
                {c.contrastHead[lang].map((h, i) => <th key={i} scope="col" className="p-3 text-start font-semibold">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {c.contrastRows.map((r, i) => (
                <tr key={i} className="border-b border-[var(--mp-border)] align-top last:border-0">
                  <th scope="row" className="p-3 text-start font-semibold">{r.label[lang]}</th>
                  <td className="p-3">{r.at[lang]}</td>
                  <td className="p-3">{r.de[lang]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-sm">
          <a href={HUB_SOURCES.gesetz} target="_blank" rel="noreferrer" className={linkCls}>{c.contrastLink[lang]}</a>
          <Stamp source={c.contrastSource} lang={lang} />
        </p>
      </section>

      <section aria-labelledby={`hub-links-${lang}`} className="mt-8">
        <h2 id={`hub-links-${lang}`} className="text-lg font-bold">{c.linksHeading[lang]}</h2>
        <ul className="mt-2 space-y-1 text-sm" data-hub-official-links>
          {c.links.map((l) => (
            <li key={l.key}><a href={HUB_SOURCES[l.key]} target="_blank" rel="noreferrer" className={`${linkCls} inline-flex min-h-11 items-center sm:min-h-0`}>{l.label[lang]}</a></li>
          ))}
        </ul>
      </section>

      {guides.length > 0 && (
      <section aria-labelledby={`hub-guides-${lang}`} className="mt-8" data-hub-guides>
        <h2 id={`hub-guides-${lang}`} className="text-lg font-bold">{c.guidesHeading[lang]}</h2>
        <ul className="mt-2 space-y-1 text-sm">
          {guides.map((p) => (
            <li key={p.id}><Link href={answerPath(p, dateLang)} className={`${linkCls} inline-flex min-h-11 items-center sm:min-h-0`}><L lang={dateLang === "en" ? "en" : "de"} panel={lang}>{p.title[dateLang]}</L></Link></li>
          ))}
        </ul>
      </section>
      )}

      <section aria-labelledby={`hub-fit-${lang}`} className="mt-8">
        <h2 id={`hub-fit-${lang}`} className="text-lg font-bold">{c.fitHeading[lang]}</h2>
        <div className={card}>
          <p className="text-sm">{c.fit[lang]}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <HubLink href={withLang("/kenntnispruefung-wien")} cta="hub_to_wien" className={btn}>{c.fitWien[lang]}</HubLink>
            <HubLink href={withLang("/stichprobentest")} cta="hub_to_stichprobentest" className={btn}>{c.fitStp[lang]}</HubLink>
          </div>
          <p className="mt-3 text-sm text-[var(--mp-fg-muted)]">
            <Link href="/pricing" className={linkCls}>{c.fitPrice[lang]}</Link>
          </p>
        </div>
      </section>

      <section aria-labelledby={`hub-faq-${lang}`} className="mt-8">
        <h2 id={`hub-faq-${lang}`} className="text-lg font-bold">{c.faqHeading[lang]}</h2>
        <div className="mt-2" data-hub-faq>
          {c.faq.map((f, i) => (
            <div key={i} className="mb-4">
              <h3 className="font-semibold">{f.q[lang]}</h3>
              <p className="mt-1 text-sm">{f.a[lang]}</p>
              <Stamp source={f.source} lang={lang} />
            </div>
          ))}
        </div>
      </section>

      <p className="mt-8 text-xs text-[var(--mp-fg-subtle)]">
        {c.stamp[lang]}{" "}<L lang="en" panel={lang}>{formatGuidanceDate(HUB_READ_ON, dateLang)}</L>{". "}{c.footerNote[lang]}
      </p>
    </div>
  );
}
