"use client";

/**
 * One approved line on Home for a learner who named a February 2027 sitting
 * (a-home-lines-1224, HOME_LINE_*_ENABLED, default OFF): g1 and g2 while a
 * registration is open, h1 after the i-med close, h3 for paid access. The line
 * follows the official dates by itself, links the official page and puts the
 * pricing link last. One marketing surface at a time through the announcement
 * queue ("home_line"); "Ausblenden" hides this one line for 7 days on this
 * account, so the queue's own dismissal is not used. Show rules:
 * src/lib/home-lines/rules.ts; copy: src/lib/home-lines/copy.ts (Lektor
 * APPROVE, byte-exact).
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { useAnnouncementSlot } from "@/lib/announcements/queue";
import { fillHomeLine, homeLineLang } from "@/lib/home-lines/copy";
import { planHomeLine } from "@/lib/home-lines/rules";
import { countHomeLineOnce, hideHomeLine, isHomeLineHidden } from "@/lib/home-lines/seen";
import { useUserTier } from "@/lib/hooks/useUserTier";
import { tc } from "@/lib/i18n-cram";
import { safeSessionStorage, safeStorage } from "@/lib/safe-storage";
import { trackEvent } from "@/lib/tracker";

export default function HomeOfficialLine({ userId, lang, bank, examDate, suppressed, className = "" }: {
  userId: string;
  lang: string;
  /** The saved bank (users.active_exam). */
  bank: string | null;
  /** users.exam_date. */
  examDate: string | null;
  /** Another card on Home already leads to /pricing without asking the queue. */
  suppressed: boolean;
  className?: string;
}) {
  const { homeLines, isPaid } = useUserTier();
  const isGuest = !userId || userId.startsWith("guest_");
  const l = homeLineLang(lang);

  // The rule reads the clock: re-planned every 5 minutes and on return to the tab.
  const [clock, setClock] = useState(0);
  const bump = () => setClock((n) => n + 1);
  useEffect(() => {
    const timer = window.setInterval(bump, 5 * 60_000);
    const onVisible = () => { if (document.visibilityState === "visible") bump(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, []);
  // Every tier refresh brings a new array: the ids are the key. Not gated on isLoading, which turns true on each refresh.
  const enabledKey = homeLines.join(",");
  const plan = useMemo(
    () => (isGuest ? null : planHomeLine({ now: new Date(), examDate, activeExam: bank, hasAccess: isPaid, enabled: homeLines })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isGuest, enabledKey, bank, examDate, isPaid, clock],
  );
  const parts = useMemo(() => (plan ? fillHomeLine(plan, l) : null), [plan, l]);
  const line = plan?.line;
  const variant = plan?.variant;
  const hidden = line ? isHomeLineHidden(safeStorage, userId, line, Date.now()) : false;
  const granted = useAnnouncementSlot("home_line", Boolean(parts) && !suppressed && !hidden);

  useEffect(() => {
    if (!granted || !line || !countHomeLineOnce(safeSessionStorage, userId, line)) return;
    trackEvent("home_line_shown", { line, variant });
  }, [granted, line, variant, userId]);

  if (!granted || !line || !parts) return null;
  const pricing = parts.find((p) => p.kind === "pricing");

  return (
    <section
      data-testid="home-line"
      data-line={line}
      data-variant={variant}
      aria-labelledby="home-line-text"
      className={`rounded-[var(--mp-r-card)] border border-[var(--mp-border)] bg-[var(--mp-surface-raised)] px-4 py-3 ${className}`}
    >
      <div className="flex items-start gap-2.5">
        <CalendarClock className="w-4 h-4 mt-0.5 flex-shrink-0 text-[var(--mp-cta-blue)]" aria-hidden />
        <div className="min-w-0 flex-1">
          <p id="home-line-text" lang={l} dir="ltr" className="text-sm leading-snug text-[var(--mp-fg)]">
            {parts.map((p, i) => {
              if (p.kind === "text") return <span key={i}>{p.text}</span>;
              if (p.kind === "pricing") return null;
              return (
                <a
                  key={i}
                  href={p.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackEvent("cta_click", { surface: "home_line", cta: "official", slot: line })}
                  className="whitespace-nowrap font-semibold text-[var(--mp-cta-blue)] underline underline-offset-2"
                >
                  {p.host}
                </a>
              );
            })}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
            {pricing && (
              <Link
                href={pricing.href}
                lang={l}
                onClick={() => trackEvent("paywall_click", { target: "pricing", line })}
                className="inline-flex items-center min-h-11 text-sm font-semibold text-[var(--mp-cta-blue)] underline underline-offset-2"
              >
                {tc("m4_plan_cta", l)}
              </Link>
            )}
            <button
              type="button"
              onClick={() => { hideHomeLine(safeStorage, userId, line, Date.now()); bump(); }}
              className="inline-flex items-center min-h-11 text-xs font-medium text-[var(--mp-fg-muted)] hover:text-[var(--mp-fg)]"
            >
              {tc("rezgm_dismiss", lang)}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
