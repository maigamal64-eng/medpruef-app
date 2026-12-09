"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState, type ReactNode } from "react";
import { Globe } from "lucide-react";
import { renderLang, useLang } from "@/lib/i18n";
import { trackFunnelEvent } from "@/lib/funnel-events";
import { HUB_COPY, HUB_LANG_NAMES, type HubLang } from "@/lib/seo/kenntnispruefung-oesterreich-copy";

/**
 * Language switch for /kenntnispruefung-oesterreich. Every language panel is
 * rendered on the server and stays in the HTML (the inactive ones carry
 * `hidden`), so crawlers read DE, EN and, once its flag is on, AR without
 * running JS. The switch only toggles which panel is visible; it never
 * navigates (same rule as /kenntnispruefung-wien).
 */
export default function HubLangSwitch({ panels, arEnabled }: { panels: Partial<Record<HubLang, ReactNode>>; arEnabled: boolean }) {
  const [lang, setLangState] = useState<HubLang>("de");
  const preferred = renderLang(useLang());
  useEffect(() => {
    // Account or browser preference: DE or EN. Arabic is only ever picked here.
    setLangState(preferred);
  }, [preferred]);
  const langs: HubLang[] = arEnabled ? ["de", "en", "ar"] : ["de", "en"];
  return (
    <main className="min-h-screen bg-[var(--mp-surface-sunken)] text-[var(--mp-fg)]">
      <header className="border-b border-[var(--mp-border-subtle)] bg-[var(--mp-surface-raised)]">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-4 lg:px-8">
          <Link href="/landing" className="flex items-center gap-2 font-display text-lg font-bold">
            <Image src="/brand/logomark.svg" width={28} height={28} alt="" aria-hidden />
            MedPrüf
          </Link>
          <div className="ml-auto flex items-center gap-1 rounded-lg border border-[var(--mp-border)] bg-[var(--mp-surface-raised)] p-0.5 text-xs" role="group" aria-label={HUB_COPY.langLabel[lang]}>
            <Globe className="ml-1 h-3.5 w-3.5 text-[var(--mp-fg-subtle)]" aria-hidden />
            {langs.map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => {
                  setLangState(l);
                  trackFunnelEvent("cta_click", { exam: "kenntnispruefung", cta: `hub_lang_${l}` });
                }}
                aria-pressed={lang === l}
                className={`min-h-11 rounded-md px-3 font-semibold sm:min-h-0 sm:py-1 ${lang === l ? "bg-[var(--mp-viridian)] text-white" : "text-[var(--mp-fg-muted)]"}`}
              >
                {HUB_LANG_NAMES[l]}
              </button>
            ))}
          </div>
        </div>
      </header>
      {langs.map((l) => (
        <div key={l} hidden={lang !== l} data-hub-lang={l}>
          {panels[l]}
        </div>
      ))}
    </main>
  );
}
