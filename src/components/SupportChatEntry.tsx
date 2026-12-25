"use client";

import { MessageCircle } from "lucide-react";
import { t, type Lang } from "@/lib/i18n";
import { openSupportChat, useSupportChatAvailable } from "@/lib/support-chat";

/**
 * "Feedback und Hilfe" for exam screens that show neither the Mehr sheet nor
 * the Sidebar (a-screens-cut-1228). In the page flow, so it covers nothing;
 * shows only while the Support-Chat can open.
 */
export default function SupportChatEntry({ lang, onBeforeOpen, className }: {
  lang: Lang;
  /** Closes the sheet or dialog that holds the entry. */
  onBeforeOpen?: () => void;
  className?: string;
}) {
  const available = useSupportChatAvailable();
  if (!available) return null;
  const open = () => {
    onBeforeOpen?.();
    // As in MoreSheet: let the sheet and its history entry settle first.
    window.setTimeout(openSupportChat, onBeforeOpen ? 250 : 0);
  };
  return (
    <button type="button" onClick={open} className={["mp-btn mp-btn--ghost min-h-11 w-full justify-center", className].filter(Boolean).join(" ")}>
      <MessageCircle className="w-4 h-4" aria-hidden />{t("nav_feedback_help", lang)}
    </button>
  );
}
