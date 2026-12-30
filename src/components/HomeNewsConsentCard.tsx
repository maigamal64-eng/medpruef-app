"use client";

/**
 * a-optin-live-0102: the one question on Home about news by email, for a
 * learner who never decided. The look and the approved text are those of the
 * Settings card (MarketingConsentCard); yes and no are the same button. Either
 * answer is stored and ends the question; closing it rests 30 days and it is
 * shown at most twice ever (server rules: src/lib/marketing-consent/ask.ts).
 *
 * It takes the session's Home slot only when no other card wants it
 * ("news_consent", the lowest priority), waits in the sitting week, and stays
 * away while an exam is running on this device or while Home already leads to
 * a plan (`suppressed`). The showing is stored before the card renders.
 */
import { useEffect, useId, useRef, useState } from "react";
import { Megaphone } from "lucide-react";
import { IconButton } from "@/components/ui/IconButton";
import { announce } from "@/lib/announce";
import { dismissSurface, isSurfaceDismissed, useAnnouncementSlot } from "@/lib/announcements/queue";
import { authFetch } from "@/lib/authFetch";
import { isExamActive } from "@/lib/examSession";
import { marketingConsentEnabled } from "@/lib/marketing-consent";
import { ASK_MIN_ANSWERED } from "@/lib/marketing-consent/ask";
import { consentLang, marketingConsentCopy } from "@/lib/marketing-consent/copy";
import { userScopedKey } from "@/lib/master-locale/storage-keys";
import { safeSessionStorage } from "@/lib/safe-storage";

const ASK_URL = "/api/user/marketing-consent/ask";

/** null when the server did not take it. */
async function postAsk(action: "shown" | "closed"): Promise<boolean | null> {
  try {
    const res = await authFetch(ASK_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }), skipAuthRedirect: true });
    return res.ok ? (await res.json().catch(() => null))?.ask === true : null;
  } catch { return null; }
}

export default function HomeNewsConsentCard({ userId, lang, email, totalAnswered, suppressed, className = "" }: {
  userId: string;
  lang: string;
  email: string | null;
  /** Answers on the account (the Home snapshot); null while it loads. */
  totalAnswered: number | null;
  /** Home already shows a way to a plan (paywall card, trial line), or does not know yet. */
  suppressed: boolean;
  className?: string;
}) {
  const c = marketingConsentCopy(lang);
  const id = useId();
  // One "no" from the server is enough for this browser session.
  const checkedKey = userScopedKey("medpruef_news_consent_checked", userId);
  const candidate = marketingConsentEnabled() && !userId.startsWith("guest_") && (totalAnswered ?? 0) >= ASK_MIN_ANSWERED;
  const [ask, setAsk] = useState(false);
  const [stored, setStored] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const posting = useRef(false);
  const answerRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (!candidate || isSurfaceDismissed("news_consent") || safeSessionStorage.getItem(checkedKey)) return;
    let live = true;
    void (async () => {
      let data: { ask?: unknown } | null = null;
      try {
        const res = await authFetch(ASK_URL, { cache: "no-store", skipAuthRedirect: true });
        if (!res.ok) return;
        data = await res.json().catch(() => null);
      } catch { return; }
      if (!live) return;
      if (data?.ask === true) setAsk(true);
      else safeSessionStorage.setItem(checkedKey, "1");
    })();
    return () => { live = false; };
  }, [candidate, checkedKey]);

  const wants = ask && !closed && (answer !== null || (candidate && !suppressed && !isExamActive(userId)));
  const granted = useAnnouncementSlot("news_consent", wants);

  // Stored first, so the limit of two showings holds on every device.
  useEffect(() => {
    if (!granted || stored || posting.current) return;
    posting.current = true;
    void postAsk("shown").then((ok) => { posting.current = false; if (ok) setStored(true); else setClosed(true); });
  }, [granted, stored]);

  useEffect(() => { if (answer) answerRef.current?.focus(); }, [answer]);

  if (!granted || !stored || !ask) return null;

  const decide = async (optIn: boolean) => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    let failed: string = c.outcome.failed;
    try {
      const res = await authFetch("/api/user/marketing-consent", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ optIn, source: "home" }),
        skipAuthRedirect: true,
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.optIn === optIn) {
        safeSessionStorage.setItem(checkedKey, "1");
        setAnswer(!optIn ? c.off : data.blocked === true ? c.onBlocked : data.blocked === false && email ? c.on(email) : c.outcome.saved_on);
        setBusy(false);
        return;
      }
      if (res.status === 429) failed = c.outcome.rate_limited;
    } catch { /* failed */ }
    setFailure(failed);
    announce(failed, "assertive");
    setBusy(false);
  };

  const close = () => {
    setClosed(true);
    dismissSurface("news_consent");
    // Once more when it did not arrive: the rest of 30 days holds on every device only if it is stored.
    void postAsk("closed").then((ok) => { if (ok === null) void postAsk("closed"); });
  };

  return (
    <section
      data-testid="home-news-consent"
      aria-labelledby={`${id}-title`}
      lang={consentLang(lang)}
      dir="ltr"
      className={`relative rounded-[var(--mp-r-card)] border border-[var(--mp-border)] bg-[var(--mp-surface-raised)] px-4 py-3 ${className}`}
    >
      {!answer && <IconButton label={c.ask.close} onClick={close} className="absolute top-1 end-1" />}
      <div className={`flex items-start gap-3 ${answer ? "" : "pe-8"}`}>
        <Megaphone className="w-5 h-5 mt-0.5 shrink-0 text-[var(--mp-fg-muted)]" aria-hidden />
        <div className="min-w-0 flex-1 flex flex-col gap-1">
          <h2 id={`${id}-title`} className="text-sm font-medium text-[var(--mp-fg)]">{answer ? c.title : c.switchLabel}</h2>
          {answer
            ? <p ref={answerRef} tabIndex={-1} data-testid="home-news-consent-answer" className="text-sm text-[var(--mp-fg-muted)] break-words outline-none">{answer}</p>
            : <p id={`${id}-body`} className="text-sm text-[var(--mp-fg-muted)]">{c.body}</p>}
        </div>
      </div>
      {!answer && (
        <div role="group" aria-labelledby={`${id}-title`} aria-describedby={`${id}-body`} className="mt-3 grid grid-cols-2 gap-3 sm:max-w-xs sm:ms-8">
          {([true, false] as const).map((optIn) => (
            <button key={String(optIn)} type="button" onClick={() => void decide(optIn)} aria-disabled={busy} aria-busy={busy} data-testid={optIn ? "home-news-consent-yes" : "home-news-consent-no"} className="mp-btn mp-btn--secondary min-h-11 w-full justify-center">
              {optIn ? c.ask.yes : c.ask.no}
            </button>
          ))}
        </div>
      )}
      {failure && <p data-testid="home-news-consent-failed" className="mt-2 text-sm text-[var(--mp-error-text)]">{failure}</p>}
    </section>
  );
}
