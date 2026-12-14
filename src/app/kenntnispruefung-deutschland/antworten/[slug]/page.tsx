/**
 * Germany answer page route (a-dekp-answers-1214). Own path under the Germany surface and its
 * layout; notFound() and noindex while DE_KP_ENABLED is off. DE default, EN via ?lang=en.
 * Never reads the Austrian answer-page registry.
 */
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { deKpEnabled } from "@/lib/de-kp";
import { deKpLang } from "@/lib/de-kp/copy";
import { deKpAnswerPath, findDeKpAnswerPage } from "@/lib/de-kp/answers/registry";
import DeKpAnswerView from "@/components/de-kp/DeKpAnswerView";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ lang?: string | string[] }>;
}

const NOT_FOUND_META: Metadata = { title: "Seite nicht gefunden: MedPrüf", robots: { index: false, follow: false } };

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const page = findDeKpAnswerPage((await params).slug);
  if (!page || !deKpEnabled()) return NOT_FOUND_META;
  const lang = deKpLang((await searchParams).lang);
  const title = `${(page.seo_title ?? page.title)[lang]} | MedPrüf`;
  const de = `https://medpruf.com${deKpAnswerPath(page, "de")}`;
  const en = `https://medpruf.com${deKpAnswerPath(page, "en")}`;
  const description = page.description[lang];
  return {
    title,
    description,
    alternates: { canonical: lang === "en" ? en : de, languages: { de, en, "x-default": de } },
    robots: { index: true, follow: true },
    openGraph: {
      type: "article", url: lang === "en" ? en : de, siteName: "MedPrüf", title, description,
      locale: lang === "en" ? "en_GB" : "de_DE", images: [{ url: "/brand/og-image.png", width: 1200, height: 630 }],
    },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default async function DeKpAnswerRoute({ params, searchParams }: PageProps) {
  if (!deKpEnabled()) notFound();
  const page = findDeKpAnswerPage((await params).slug);
  if (!page) notFound();
  return <DeKpAnswerView page={page} lang={deKpLang((await searchParams).lang)} />;
}
