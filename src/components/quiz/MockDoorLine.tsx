"use client";

/**
 * MockDoorLine (a-mock-door-1227): one quiet line in the flow of the page that names the
 * mock exam of the bank and links to its entry. Same strip as FirstQuestionPrimer; takes
 * no focus and lies on nothing. When it may show is decided by useMockDoor and the page.
 */
import { useEffect, useRef } from "react";
import Link from "next/link";
import { GraduationCap, X } from "lucide-react";
import { getExamLabel } from "@/lib/master-locale/exam-label";
import { MOCK_DOOR_COPY, type MockDoorLang } from "@/lib/mock-door/copy";
import type { MockDoorPlace } from "@/lib/mock-door/rules";

const LOOK_MS = 500;

/** Inside the window and nothing on top of its middle. */
function onScreen(el: Element | null): boolean {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  if (!r.width || r.top < 0 || r.bottom > window.innerHeight) return false;
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return top !== null && (el === top || el.contains(top));
}

export default function MockDoorLine({ lang, bank, place, alreadyShown, onShown, onOpen, onClose }: {
  lang: MockDoorLang;
  bank: string;
  place: MockDoorPlace;
  /** Counted before for this place: nothing is measured again. */
  alreadyShown: boolean;
  onShown: (place: MockDoorPlace) => void;
  onOpen: (place: MockDoorPlace) => void;
  onClose: (place: MockDoorPlace) => void;
}) {
  const text = useRef<HTMLParagraphElement>(null);
  const link = useRef<HTMLAnchorElement>(null);
  // "Shown" means seen: text and link uncovered on screen at two looks in a row.
  useEffect(() => {
    if (alreadyShown) return;
    let looks = 0;
    const timer = window.setInterval(() => {
      looks = document.visibilityState === "visible" && onScreen(text.current) && onScreen(link.current) ? looks + 1 : 0;
      if (looks >= 2) { window.clearInterval(timer); onShown(place); }
    }, LOOK_MS);
    return () => window.clearInterval(timer);
  }, [alreadyShown, onShown, place]);

  const c = MOCK_DOOR_COPY[lang];
  const [before, after] = c.line.split("{exam}");
  return (
    <section
      aria-label={c.region}
      data-testid="mock-door"
      data-place={place}
      lang={lang}
      dir={lang === "ar" ? "rtl" : "ltr"}
      className="mt-4 flex items-start gap-2 rounded-xl border border-[var(--mp-border)] bg-[var(--mp-surface-raised)] py-1 ps-3 pe-1 text-start"
    >
      <GraduationCap className="mt-3 h-4 w-4 flex-shrink-0 text-[var(--mp-fg-muted)]" aria-hidden />
      <div className="min-w-0 flex-1 pt-2">
        <p ref={text} className="text-[14px] text-[var(--mp-fg-muted)]">{before}<bdi>{getExamLabel(bank, "full", lang)}</bdi>{after}</p>
        <Link
          ref={link}
          href={`/exam?examSource=${encodeURIComponent(bank)}`}
          onClick={() => onOpen(place)}
          className="inline-flex min-h-11 items-center text-[14px] font-semibold text-[var(--mp-cta-blue)] underline underline-offset-4"
        >
          {c.cta}
        </Link>
      </div>
      <button type="button" onClick={() => onClose(place)} aria-label={c.close} className="mp-btn mp-btn--ghost min-h-11 min-w-11 flex-shrink-0 px-0">
        <X className="h-4 w-4" aria-hidden />
      </button>
    </section>
  );
}
