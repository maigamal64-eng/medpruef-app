"use client";

/**
 * The learner's one general support entry: the Intercom Support-Chat
 * (a-intercom-finalize-1023). It replaced the first-party feedback form
 * (FeedbackWidget, retired 23 Oct 2026). The in-quiz "Problem melden" flag
 * (/api/suggestions) and the /api/feedback route for the other cards stay.
 *
 * "Feedback und Hilfe" in the Mehr sheet and the Sidebar, and the Library's
 * own-note report, dispatch OPEN_SUPPORT_EVENT; IntercomMessenger listens and
 * opens the Messenger. The entries show only while the chat can open: the
 * Messenger flag is on AND the learner holds a signed session (the identify
 * route answers 401 otherwise), so no entry is ever a dead click.
 */

import { useEffect, useState } from "react";
import { getSessionToken } from "@/lib/auth";

export const OPEN_SUPPORT_EVENT = "medpruef:open-support";

/** Build-time Messenger flag (inlined by Next for the client bundle). */
export function supportChatEnabled(): boolean {
  return process.env.NEXT_PUBLIC_MEDPRUF_INTERCOM_ENABLED === "true";
}

/**
 * Practice and the exams end in a full-width action bar ("Nächste Frage", the
 * exam's own bar), which the floating Support-Chat button covered
 * (a-screens-cut-1228). There the learner opens the chat from the Mehr sheet,
 * the Sidebar or, on screens without a menu, from SupportChatEntry. In the
 * mentor it lay on the crisis line and hid the number 142 on small phones; the
 * mentor shows the Mehr sheet or the Sidebar at every width.
 */
export function floatingSupportHidden(pathname: string | null | undefined): boolean {
  return /^\/(quiz|exam)(\/|$)|^\/mentor(\/chat)?\/?$/.test(pathname ?? "");
}

/** Ask IntercomMessenger to open the Messenger. */
export function openSupportChat(): void {
  window.dispatchEvent(new CustomEvent(OPEN_SUPPORT_EVENT));
}

/**
 * True while the Support-Chat can open for this tab. Read in an effect (never
 * at render) so server and first client render agree.
 */
export function useSupportChatAvailable(): boolean {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    const sync = () => setSignedIn(Boolean(getSessionToken()));
    sync();
    window.addEventListener("medpruef:session-changed", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("medpruef:session-changed", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return supportChatEnabled() && signedIn;
}
