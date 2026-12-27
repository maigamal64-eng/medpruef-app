import type { ReactNode } from "react";

/**
 * Words in the server HTML before the scripts have loaded (a-first-paint-1229).
 *
 * The server does not know the reader's language: it lives in the browser. So
 * until the page has read it, each text stands in the HTML in German and in
 * English, and CSS shows the one that <html lang> names. LANGUAGE_HEAD_SCRIPT
 * sets that attribute before the first paint, so nobody reads German first and
 * English after. Without JavaScript the German text shows.
 */
export type FirstPaintLang = "de" | "en";

/** `block` for whole paragraphs, so the spacing rules of the parent still apply. */
export function BothLanguages({ settled, lang, block = false, children }: {
  /** The reader's language is known: only that one is rendered. */
  settled: boolean;
  lang: FirstPaintLang;
  block?: boolean;
  children: (lang: FirstPaintLang) => ReactNode;
}) {
  if (settled) return <>{children(lang)}</>;
  const as = block ? " mp-first-block" : "";
  return (
    <>
      <span lang="de" className={`mp-first-de${as}`}>{children("de")}</span>
      <span lang="en" className={`mp-first-en${as}`}>{children("en")}</span>
    </>
  );
}

/**
 * On <html> while only the browser knows which view belongs on screen (a known
 * account, a refreshed step): parts marked data-first-wait stay invisible until
 * the scripts have decided, instead of showing the wrong view first.
 */
export const FIRST_WAIT_CLASS = "mp-first-wait";

/** The reader's light or dark design before the first paint; ThemeProvider sets the same value once it runs. */
export const FIRST_THEME_SCRIPT = `(function(){try{document.documentElement.setAttribute('data-theme',localStorage.getItem('medpruef_theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'));}catch(_){}})();`;

/**
 * A choice tapped before the scripts were ready is remembered and applied when
 * they are: the last tapped element that carries data-early-tap counts. Forms
 * are never sent this way.
 */
export const EARLY_TAP_SCRIPT = `(function(){try{window.__mpEarlyTap=null;document.addEventListener('click',function(e){var t=window.__mpEarlyTap!==false&&e.target&&e.target.closest&&e.target.closest('[data-early-tap]');if(t)window.__mpEarlyTap=t.getAttribute('data-early-tap');},true);}catch(_){}})();`;

/** The remembered choice, once; from here on the page listens itself. */
export function takeEarlyTap(): string | null {
  const w = window as unknown as { __mpEarlyTap?: string | null | false };
  const tap = w.__mpEarlyTap || null;
  w.__mpEarlyTap = false;
  return tap;
}

export function releaseFirstWait(): void {
  document.documentElement.classList.remove(FIRST_WAIT_CLASS);
}
