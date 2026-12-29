"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { getSessionToken } from "@/lib/auth";
import { authFetch } from "@/lib/authFetch";
import { t, useLang } from "@/lib/i18n";
import { BILLING_SUPPORT_EMAIL } from "@/lib/billing-copy";
import { OPEN_SUPPORT_EVENT, floatingSupportHidden, supportChatEnabled } from "@/lib/support-chat";
import { Dialog } from "@/components/ui/Dialog";
import { hasSensitiveAnalyticsLocation } from "@/lib/telemetry-normalize";

type MessengerCommand = (method: string, settings?: Record<string, unknown> | (() => void)) => void;
type IntercomWindow = Window & { Intercom?: MessengerCommand };

/** A tap must never end in nothing: no onShow from the chat within this time brings up our mail address. */
export const CHAT_SHOW_WAIT_MS = 6000;

/** The chat's own window, big enough to see. Its hidden 1 px helper frame does not count. */
export function chatWindowVisible(): boolean {
  return Array.from(document.querySelectorAll("iframe")).some((f) => {
    if (!/intercom/i.test(`${f.name} ${f.title} ${f.id}`)) return false;
    const box = f.getBoundingClientRect();
    return box.width > 100 && box.height > 100 && getComputedStyle(f).visibility !== "hidden";
  });
}

/**
 * Loads only on request, after the server verifies the current signed session.
 * Opened by its own Support-Chat button and by OPEN_SUPPORT_EVENT ("Feedback
 * und Hilfe" in the Mehr sheet and the Sidebar, the Library note report). On
 * /quiz, /exam and the mentor the button is off (floatingSupportHidden) and a small dialog
 * the learner can close says that the chat is opening or not available.
 */
export default function IntercomMessenger() {
  const pathname = usePathname();
  const lang = useLang();
  const [signedIn, setSignedIn] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState(false);
  const [statusClosed, setStatusClosed] = useState(false);
  // The page on which the chat stayed silent: the notice belongs to that page only.
  const [silentOn, setSilentOn] = useState<string | null>(null);
  const generation = useRef(0);
  const showTimer = useRef<number | undefined>(undefined);
  const sessionToken = useRef<string | null>(null);

  useEffect(() => {
    const sync = () => {
      sessionToken.current = getSessionToken();
      generation.current += 1;
      (window as IntercomWindow).Intercom?.("shutdown");
      setSignedIn(Boolean(getSessionToken()));
      setOpening(false);
      setError(false);
      window.clearTimeout(showTimer.current);
      setSilentOn(null);
    };
    sync();
    window.addEventListener("medpruef:session-changed", sync);
    // Another tab signed in or out. Every other storage write is not ours: in Safari's engine the chat's own
    // frame writes on this page while it opens, and a reset here shut the chat down (29 Dec 2026).
    const onStorage = () => { if (getSessionToken() !== sessionToken.current) sync(); };
    window.addEventListener("storage", onStorage);
    return () => {
      generation.current += 1;
      window.clearTimeout(showTimer.current);
      window.removeEventListener("medpruef:session-changed", sync);
      window.removeEventListener("storage", onStorage);
      (window as IntercomWindow).Intercom?.("shutdown");
    };
  }, []);

  // Re-subscribed every render so the handler always sees the current state.
  useEffect(() => {
    const onOpen = () => { void openMessenger(); };
    window.addEventListener(OPEN_SUPPORT_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SUPPORT_EVENT, onOpen);
  });

  async function openMessenger() {
    if (opening) return;
    if (hasSensitiveAnalyticsLocation(window.location)) return;
    setOpening(true);
    setError(false);
    setStatusClosed(false);
    window.clearTimeout(showTimer.current);
    setSilentOn(null);
    const token = getSessionToken();
    const current = generation.current;
    try {
      const response = await authFetch("/api/intercom/identify", { method: "POST", cache: "no-store", skipAuthRedirect: true });
      if (!response.ok) throw new Error("Identity unavailable");
      const identity = await response.json();
      if (!token || token !== getSessionToken() || current !== generation.current) return;
      if (!identity.app_id || !/^[a-z0-9]+$/i.test(identity.app_id) || typeof identity.intercom_user_jwt !== "string") throw new Error("Invalid identity");
      await loadMessenger(identity.app_id);
      if (token !== getSessionToken() || current !== generation.current) { (window as IntercomWindow).Intercom?.("shutdown"); return; }
      const messenger = (window as IntercomWindow).Intercom;
      messenger?.("shutdown");
      messenger?.("boot", { ...identity, hide_default_launcher: true });
      // The chat reports its own opening. If it stays silent, the learner gets the mail address; a late opening takes it away again.
      // Its word alone is not enough: in Safari's engine it reported an opening with no window on the page (28 Dec 2026).
      messenger?.("onShow", () => { window.setTimeout(() => { if (current === generation.current && chatWindowVisible()) setSilentOn(null); }, 1000); });
      showTimer.current = window.setTimeout(() => { if (current !== generation.current || chatWindowVisible()) return; setStatusClosed(false); setSilentOn(pathname); }, CHAT_SHOW_WAIT_MS);
      messenger?.("show");
    } catch {
      (window as IntercomWindow).Intercom?.("shutdown");
      if (current === generation.current) setError(true);
    } finally { if (current === generation.current) setOpening(false); }
  }

  if (typeof window !== "undefined" && hasSensitiveAnalyticsLocation(window.location)) return null;
  if (!supportChatEnabled() || !signedIn || ["/admin", "/login", "/landing", "/privacy", "/terms", "/impressum"].some((path) => pathname?.startsWith(path))) return null;
  const openingLabel = lang === "de" ? "Wird geöffnet…" : "Opening…";
  const chatLabel = lang === "de" ? "Support-Chat" : "Support chat";
  const mail = <a href={`mailto:${BILLING_SUPPORT_EMAIL}`} className="inline-block py-1 font-semibold underline underline-offset-2">{BILLING_SUPPORT_EMAIL}</a>;
  const notice = <>{t(error ? "support_chat_unavailable" : "support_chat_silent", lang)} {mail}.</>;
  const silent = silentOn !== null && silentOn === pathname;
  const failed = error || silent;
  // Never a modal for a silent chat: a window that opened without telling us must stay usable.
  // z-[70]: the exam choice and the loaders of /quiz are full-page layers at z-50.
  if (floatingSupportHidden(pathname) && silent && !error && !opening) return statusClosed ? null : <div className="fixed inset-x-4 top-[calc(16px+env(safe-area-inset-top))] z-[70] mx-auto flex max-w-[380px] items-start gap-1 rounded-lg bg-[var(--mp-surface-raised)] p-3 text-sm text-[var(--mp-fg)] shadow-lg">
    <p role="alert" className="min-w-0 flex-1 break-words">{notice}</p>
    <button type="button" onClick={() => setStatusClosed(true)} aria-label={t("support_chat_close_notice", lang)} className="-m-1 flex h-11 w-11 shrink-0 items-center justify-center text-base">×</button>
  </div>;
  if (floatingSupportHidden(pathname)) return <Dialog open={(opening || error) && !statusClosed} onOpenChange={() => setStatusClosed(true)} title={chatLabel}>
    <p role={error ? "alert" : "status"} className="text-sm text-[var(--mp-fg)]">{error ? notice : openingLabel}</p>
  </Dialog>;
  return <div className="fixed left-4 bottom-[calc(88px+env(safe-area-inset-bottom))] min-[1025px]:bottom-6 z-40 max-w-[220px]">
    <button type="button" onClick={() => void openMessenger()} disabled={opening} className="mp-btn mp-btn--secondary shadow-lg flex items-center gap-2" aria-label={lang === "de" ? "Support-Chat öffnen" : "Open support chat"}>
      <MessageCircle size={18} aria-hidden />{opening ? openingLabel : chatLabel}
    </button>
    {failed && !statusClosed && <div className="mt-2 flex items-start gap-1 rounded-lg bg-[var(--mp-surface-raised)] p-2 text-xs text-[var(--mp-fg)] shadow-lg">
      <p role="alert" className="min-w-0 break-words">{notice}</p>
      <button type="button" onClick={() => setStatusClosed(true)} aria-label={t("support_chat_close_notice", lang)} className="-m-1 flex h-11 w-11 shrink-0 items-center justify-center text-base">×</button>
    </div>}
  </div>;
}

let loader: Promise<void> | null = null;
function loadMessenger(appId: string): Promise<void> {
  if (loader) return loader;
  loader = new Promise<void>((resolve, reject) => {
    const win = window as IntercomWindow;
    if (!win.Intercom) {
      const queue: Array<Parameters<MessengerCommand>> = [];
      const stub = Object.assign((...args: Parameters<MessengerCommand>) => { queue.push(args); }, { q: queue });
      win.Intercom = stub;
    }
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://widget.intercom.io/widget/${appId}`;
    const timer = window.setTimeout(() => { script.remove(); reject(new Error("Messenger timed out")); }, 15_000);
    script.onload = () => { clearTimeout(timer); resolve(); };
    script.onerror = () => { clearTimeout(timer); script.remove(); reject(new Error("Messenger blocked")); };
    document.head.appendChild(script);
  }).catch((cause) => { loader = null; throw cause; });
  return loader;
}
