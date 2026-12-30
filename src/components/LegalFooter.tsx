"use client";

/**
 * LegalFooter — slim legal-links strip mounted on authenticated pages.
 *
 * Why this exists (review-2026-04-25-B13): the trust audit found that
 * only `/landing` had Impressum + Datenschutz + AGB links. Authenticated
 * surfaces (`/pricing`, `/faq`, `/about`, `/dashboard`, `/quiz`) had no
 * legal links at all — Austrian/German users expect Impressum on every
 * page (ECG §5).
 *
 * 4 inline links, neutral styling, fits below the bottom nav. Auto-hides
 * on `/landing` (which has its own full footer) and on `/login` (where
 * the user isn't authenticated yet — the marketing landing handles
 * legal there).
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLang } from "@/lib/i18n";
import { COMPANY, CONTACT } from "@/lib/content-truth";
import { orientationLinks, withLang } from "@/lib/guidance/public-links";

const HIDDEN_PATHS = new Set<string>([
  "/landing",
  "/login",
  "/onboarding",
  // The mentor chat is a fixed app screen; its "Chat und Daten" sheet carries
  // the legal links instead (a-mentor-mobile-2). /mentor/packages keeps the footer.
  "/mentor",
  "/mentor/chat",
]);

export interface LegalLink { href: string; label: { de: string; en: string } }

/** Legal labels exist in German and English; every other UI language reads English. */
export function legalLang(lang: string): "de" | "en" {
  return lang === "de" ? "de" : "en";
}

/** Impressum, Datenschutz, AGB and Kontakt: one owner for the footer and the mentor sheet. */
export const LEGAL_LINKS: readonly LegalLink[] = [
  { href: "/impressum", label: { de: "Impressum", en: "Imprint" } },
  { href: "/privacy", label: { de: "Datenschutz", en: "Privacy" } },
  { href: "/terms", label: { de: "AGB", en: "Terms" } },
  { href: `mailto:${CONTACT.email}`, label: { de: "Kontakt", en: "Contact" } },
];

const DE_KP_ROOT = "/kenntnispruefung-deutschland";

/** The Germany surface: the landing and everything under it. */
export function isGermanyPath(pathname: string | null | undefined): boolean {
  return !!pathname && (pathname === DE_KP_ROOT || pathname.startsWith(`${DE_KP_ROOT}/`));
}

/**
 * Footer links for a route. The Germany routes keep only the legal links: the Austrian orientation
 * links (Wien-Route, Graz und Innsbruck, Prüfungskalender) stay on every other page exactly as before.
 */
export function footerLinks(pathname: string | null | undefined, L: "de" | "en"): LegalLink[] {
  if (isGermanyPath(pathname)) return [...LEGAL_LINKS];
  return [
    ...LEGAL_LINKS.slice(0, 3),
    { href: "/wien-route", label: { de: "Prüfungsweg Wien", en: "Vienna exam pathway" } },
    ...orientationLinks(["/materials"]).map((l) => ({ ...l, href: withLang(l.href, L) })),
    LEGAL_LINKS[3],
  ];
}

/**
 * `renderedYear` is the year the server wrote into the HTML. A page built in
 * December is still served in January: reading the clock during the first
 * client render would then differ from that HTML and React would throw the
 * whole server page away (error 418). The current year follows after mount.
 */
export default function LegalFooter({ renderedYear }: { renderedYear: number }) {
  const pathname = usePathname();
  const lang = useLang();
  const [year, setYear] = useState(renderedYear);
  useEffect(() => { setYear(new Date().getFullYear()); }, []);

  // Hide on routes that already have a full footer or are pre-auth.
  if (pathname && HIDDEN_PATHS.has(pathname)) return null;

  // Also hide on /admin/* — admin chrome is desktop-first and has its
  // own footer in the AdminPageShell.
  if (pathname?.startsWith("/admin")) return null;

  const L = legalLang(lang);

  const links = footerLinks(pathname, L);

  return (
    <footer
      data-legal-footer=""
      className="px-4 py-3 text-[11px] text-[var(--mp-fg-subtle)] flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-[var(--mp-border)] mt-8"
      aria-label={{ de: "Rechtliche Links", en: "Legal links" }[L]}
    >
      <span className="text-[var(--mp-fg-muted)]">
        © {year} {COMPANY.one_line[L]}
      </span>
      <span aria-hidden>·</span>
      {links.map((l, i) => (
        <span key={l.href} className="contents">
          {l.href.startsWith("mailto:") ? (
            <a
              href={l.href}
              className="hover:text-[var(--mp-viridian)] underline-offset-2 hover:underline"
            >
              {l.label[L]}
            </a>
          ) : (
            <Link
              href={l.href}
              className="hover:text-[var(--mp-viridian)] underline-offset-2 hover:underline"
            >
              {l.label[L]}
            </Link>
          )}
          {i < links.length - 1 && <span aria-hidden>·</span>}
        </span>
      ))}
    </footer>
  );
}
