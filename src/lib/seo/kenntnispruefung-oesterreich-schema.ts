import { HUB_COPY, HUB_URL, type HubLang } from "@/lib/seo/kenntnispruefung-oesterreich-copy";

/** FAQPage JSON-LD for one language of the hub (no price, no date). */
export function buildFaqSchema(lang: HubLang) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    inLanguage: lang,
    url: HUB_URL,
    mainEntity: HUB_COPY.faq.map((f) => ({
      "@type": "Question",
      name: f.q[lang],
      acceptedAnswer: { "@type": "Answer", text: f.a[lang] },
    })),
  };
}
