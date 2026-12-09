import type { Metadata } from "next";
import { HUB_COPY, HUB_URL } from "@/lib/seo/kenntnispruefung-oesterreich-copy";
import { buildFaqSchema } from "@/lib/seo/kenntnispruefung-oesterreich-schema";

/**
 * /kenntnispruefung-oesterreich: static title, description, canonical and the
 * FAQPage JSON-LD (exactly one block, German only, no price) live in the layout
 * so they are in the HTML of every variant.
 */
export const metadata: Metadata = {
  title: `${HUB_COPY.meta.title} | MedPrüf`,
  description: HUB_COPY.meta.description,
  keywords: HUB_COPY.meta.keywords,
  alternates: { canonical: HUB_URL },
  openGraph: {
    type: "article",
    url: HUB_URL,
    siteName: "MedPrüf",
    title: HUB_COPY.meta.title,
    description: HUB_COPY.meta.description,
    locale: "de_AT",
  },
  twitter: { card: "summary", title: HUB_COPY.meta.title, description: HUB_COPY.meta.description },
};

export default function KenntnispruefungOesterreichLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(buildFaqSchema("de")).replace(/</g, "\\u003c") }} />
      {children}
    </>
  );
}
