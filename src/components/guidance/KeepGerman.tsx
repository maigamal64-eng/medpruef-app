"use client";

import { useEffect } from "react";
import { getUiLang, renderLang, setLang } from "@/lib/i18n";
import { GUIDANCE_ROUTES } from "@/lib/guidance/routes";

const PATHS = new Set<string>(GUIDANCE_ROUTES.map((r) => r.path));

/**
 * True when a click goes from a page shown in German to a plain guide address that would
 * open in English for this reader (their stored or browser language is not German).
 * Links that name a language (?lang=) decide for themselves.
 */
export function carriesGerman(href: string | null, pageLang: "de" | "en", readerLang: "de" | "en"): boolean {
  if (!href || pageLang !== "de" || readerLang === "de" || !href.startsWith("/")) return false;
  const [path, query = ""] = href.split("#")[0].split("?");
  if (new URLSearchParams(query).has("lang")) return false;
  return PATHS.has(path) || path.startsWith("/pruefungskalender/");
}

/**
 * Our German links are plain addresses since a-plain-links-1230. Someone with an English
 * browser who opened a guide on ?lang=de and reads on would be moved to English by the next
 * page; following such a link IS the choice of German, so it is stored at the click (until
 * then the ?lang=de in every link did that). Opening the page alone stores nothing (a29).
 * Not needed on GuidanceShell and OrientationShell pages: their language toggle moves such a
 * reader to English on arrival (as before), nor on the format and calendar pages, which store it.
 */
export default function KeepGerman({ lang }: { lang: "de" | "en" }) {
  useEffect(() => {
    if (lang !== "de") return;
    const onClick = (event: MouseEvent) => {
      if (event.type === "auxclick" && event.button !== 1) return; // a right click opens a menu, not the page
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!link) return;
      try {
        if (carriesGerman(link.getAttribute("href"), lang, renderLang(getUiLang()))) setLang("de");
      } catch { /* no storage: the next page follows the browser language */ }
    };
    document.addEventListener("click", onClick, true);
    document.addEventListener("auxclick", onClick, true);
    return () => { document.removeEventListener("click", onClick, true); document.removeEventListener("auxclick", onClick, true); };
  }, [lang]);
  return null;
}
