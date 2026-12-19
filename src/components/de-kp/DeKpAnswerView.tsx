import Link from "next/link";
import AnswerShell from "@/components/answer-pages/AnswerShell";
import { formatAnswerDate } from "@/lib/de-kp/answers/date";
import { DE_KP_ANSWER_UI } from "@/lib/de-kp/answers/copy";
import { DE_KP_ANSWER_DATA, DE_KP_ANSWER_PAGES, deKpAnswerPath, deKpLinkWithUtm, findDeKpAnswerPage } from "@/lib/de-kp/answers/registry";
import { deKpArticleSchema, deKpFaqEntries, deKpFaqSchema, deKpTableSchema, jsonLdText } from "@/lib/de-kp/answers/schema";
import type { DeKpAnswerLang, DeKpAnswerPage, DeKpAnswerTable } from "@/lib/de-kp/answers/types";

const BASE = "https://medpruf.com";
const UTM = "de_kp_answers";
const FREE_CASES = "/kenntnispruefung-deutschland/faelle";
const LANDING = "/kenntnispruefung-deutschland";
const card = "not-prose my-3 rounded-2xl border border-[var(--mp-border)] bg-[var(--mp-surface-raised)] p-4 sm:p-5";

/** Links inside a Germany path get the tracking tail; https links open in a new tab. */
function SectionLink({ href, label, lang }: { href: string; label: string; lang: DeKpAnswerLang }) {
  if (href.startsWith("/")) {
    const [path] = href.split("?");
    return <Link href={deKpLinkWithUtm(path, lang, UTM)}>{label}</Link>;
  }
  return <a href={href} target="_blank" rel="noreferrer">{label}</a>;
}

/**
 * Table block (a-dekp-page4-1219): a real table with caption and header cells. From the sm breakpoint
 * up it is a normal table; below it each row stacks as a card with the header text in front of every
 * cell, so nothing scrolls sideways at 375 px. Light and dark through the --mp tokens.
 */
function AnswerTableView({ table, lang }: { table: DeKpAnswerTable; lang: DeKpAnswerLang }) {
  const ui = DE_KP_ANSWER_UI[lang];
  const th = "px-3 py-2 text-left text-xs font-semibold text-[var(--mp-fg-muted)]";
  return <div className="not-prose my-3" data-answer-table>
    <table role="table" className="block w-full border-collapse text-sm sm:table">
      <caption className="mb-2 block text-left text-sm text-[var(--mp-fg-muted)] sm:table-caption">{table.caption[lang]}</caption>
      <thead role="rowgroup" className="sr-only sm:not-sr-only sm:table-header-group">
        <tr role="row" className="border-b border-[var(--mp-border)]">
          {table.headers.map((h, i) => <th key={i} scope="col" role="columnheader" className={th}>{h[lang]}</th>)}
          <th scope="col" role="columnheader" className={th}>{table.source_label[lang]}</th>
        </tr>
      </thead>
      <tbody role="rowgroup" className="block sm:table-row-group">
        {table.rows.map((row) => <tr key={row.label} role="row" data-answer-table-row className="mb-3 block rounded-xl border border-[var(--mp-border)] bg-[var(--mp-surface-raised)] p-3 sm:mb-0 sm:table-row sm:rounded-none sm:border-0 sm:border-b sm:bg-transparent sm:p-0">
          <th scope="row" role="rowheader" className="block px-0 pb-1 text-left text-sm font-semibold text-[var(--mp-fg)] sm:table-cell sm:px-3 sm:py-2 sm:font-medium">{row.label}</th>
          {row.cells.map((cell, i) => <td key={i} role="cell" className="block px-0 py-0.5 text-[var(--mp-fg)] sm:table-cell sm:px-3 sm:py-2 sm:align-top">
            <span className="mr-1 text-xs text-[var(--mp-fg-muted)] sm:hidden">{table.headers[i + 1][lang]}:</span>{cell[lang]}
          </td>)}
          <td role="cell" className="block px-0 py-0.5 text-[var(--mp-fg-muted)] sm:table-cell sm:px-3 sm:py-2 sm:align-top">
            <span className="mr-1 text-xs sm:hidden">{table.source_label[lang]}:</span>
            {(() => {
              const stamp = `${row.claim ? ui.read : ui.pageChecked} ${formatAnswerDate(row.read_on, lang)}`;
              return row.source_url ? <a href={row.source_url} target="_blank" rel="noreferrer" aria-label={`${table.source_label[lang]} ${row.label}: ${stamp}`}>{stamp}</a> : stamp;
            })()}
          </td>
        </tr>)}
      </tbody>
    </table>
  </div>;
}

/**
 * Germany answer page (a-dekp-answers-1214): the sibling of AnswerPageView without the sitting
 * lead, the Austrian free sample, the self-test link and the reminder line. Links only to
 * Germany pages; the one call to action is the free case.
 */
export default function DeKpAnswerView({ page, lang }: { page: DeKpAnswerPage; lang: DeKpAnswerLang }) {
  const ui = DE_KP_ANSWER_UI[lang];
  const url = `${BASE}${deKpAnswerPath(page, lang)}`;
  const faq = deKpFaqEntries(page, lang);
  const article = deKpArticleSchema(page, lang, url);
  const notConfirmed = new Set(page.claims.filter((c) => c.status === "not_confirmed").map((c) => c.id));
  const sourceIds = [...new Set(page.claims.map((c) => c.source_id).filter((id) => id in DE_KP_ANSWER_DATA.sources))];
  const related = page.related.map((slug) => findDeKpAnswerPage(slug)).filter((p): p is DeKpAnswerPage => !!p);
  const others = DE_KP_ANSWER_PAGES.filter((p) => p.id !== page.id && !page.related.includes(p.slug));
  const otherGuides = others.filter((p) => p.article);
  const otherAnswers = others.filter((p) => !p.article);
  const free = <section aria-labelledby="answer-free" data-answer-free-block>
    <h2 id="answer-free">{ui.freeHeading}</h2>
    <div className={card}>
      <p className="text-sm text-[var(--mp-fg-muted)]">{ui.freeText}</p>
      <Link href={deKpLinkWithUtm(FREE_CASES, lang, UTM)} className="mp-btn mp-btn--secondary mt-3 inline-flex min-h-11 items-center justify-center !no-underline" data-answer-free-cta>{ui.freeCta}</Link>
    </div>
  </section>;
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(deKpFaqSchema(page, lang, url, faq)) }} />
    {article && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(article) }} />}
    <AnswerShell lang={lang} title={page.title[lang]} kicker={page.article ? ui.articleKicker : ui.kicker} backHref={`${LANDING}${lang === "en" ? "?lang=en" : ""}`}>
      <div lang={lang} className="break-words" data-answer-page={page.id} data-exam="de-kp-answer">
        <section aria-labelledby="answer-short">
          <h2 id="answer-short">{page.article ? ui.articleAnswerHeading : ui.answerHeading}</h2>
          <p className="!text-[15px] !text-[var(--mp-fg)]">{page.answer[lang]}</p>
        </section>
        {page.sections.map((section, i) => <section key={i}>
          <h2>{section.heading[lang]}</h2>
          {section.claims.some((id) => notConfirmed.has(id)) && <p className="not-prose mb-2 inline-block rounded-full border border-[var(--mp-border)] px-2 py-0.5 text-xs text-[var(--mp-fg-muted)]">{ui.notConfirmed}</p>}
          {section.paragraphs.map((p, j) => <p key={j}>{p[lang]}</p>)}
          {section.table && <>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(deKpTableSchema(section.table, lang, url)) }} />
            <AnswerTableView table={section.table} lang={lang} />
          </>}
          {section.steps && <ol className="mb-3 list-decimal pl-5">{section.steps.map((s, j) => <li key={j}>{s[lang]}</li>)}</ol>}
          {section.links && <ul>{section.links.map((l) => <li key={l.href}><SectionLink href={l.href} label={l.label[lang]} lang={lang} /></li>)}</ul>}
        </section>)}
        {free}
        <section aria-labelledby="answer-faq">
          <h2 id="answer-faq">{ui.faqHeading}</h2>
          {faq.map((item) => <div key={item.q} className="mb-4">
            <h3>{item.q}</h3>
            <p>{item.a}</p>
          </div>)}
        </section>
        <section aria-labelledby="answer-related">
          <h2 id="answer-related">{ui.relatedHeading}</h2>
          <ul>
            <li><Link href={deKpLinkWithUtm(LANDING, lang, UTM)}>{ui.landingLink}</Link></li>
            {related.map((p) => <li key={p.id}><Link href={deKpAnswerPath(p, lang, UTM)}>{p.title[lang]}</Link></li>)}
          </ul>
          {otherGuides.length > 0 && <>
            <h3>{ui.guidesHeading}</h3>
            <ul data-answer-guides>{otherGuides.map((p) => <li key={p.id}><Link href={deKpAnswerPath(p, lang, UTM)}>{p.title[lang]}</Link></li>)}</ul>
          </>}
          {otherAnswers.length > 0 && <>
            <h3>{ui.allAnswers}</h3>
            <ul>{otherAnswers.map((p) => <li key={p.id}><Link href={deKpAnswerPath(p, lang, UTM)}>{p.title[lang]}</Link></li>)}</ul>
          </>}
        </section>
        {sourceIds.length > 0 && <section aria-labelledby="answer-sources">
          <h2 id="answer-sources">{ui.sourcesHeading}</h2>
          <ul>{sourceIds.map((id) => {
            const s = DE_KP_ANSWER_DATA.sources[id];
            return <li key={id}><a href={s.url} target="_blank" rel="noreferrer">{s.label}</a>{", "}{ui.read}{" "}{formatAnswerDate(s.read_on, lang)}</li>;
          })}</ul>
        </section>}
        <p className="text-xs text-[var(--mp-fg-subtle)]">{ui.checked}{" "}{formatAnswerDate(page.checked_on, lang)}</p>
      </div>
    </AnswerShell>
  </>;
}
