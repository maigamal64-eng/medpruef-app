import FindYourPath from "@/components/FindYourPath";
import { EARLY_TAP_SCRIPT, FIRST_THEME_SCRIPT, FIRST_WAIT_CLASS } from "@/components/FirstPaint";
import { FYP_STATE_KEY } from "./fyp-state";

/**
 * A refreshed later step lives in the address or in this tab's storage, which the
 * server HTML (always step 1) cannot know: then the panel waits for the scripts.
 */
const RESUME_SCRIPT = `(function(){try{var q=new URLSearchParams(location.search).get('step'),s=JSON.parse(sessionStorage.getItem('${FYP_STATE_KEY}')||'null');if(s&&s.route&&(q?q!=='1':s.step))document.documentElement.classList.add('${FIRST_WAIT_CLASS}');}catch(_){}})();`;

/**
 * /find-your-path: the public, anon-safe guided orientation flow.
 *
 * Reachable from the landing CTA ("Not sure where to start? Find your
 * path") and by any first-run / confused user. No auth required: the
 * whole flow + the "Your Path" output run client-side (see
 * FindYourPath.tsx). The first question stands in the server HTML in both
 * languages (src/components/FirstPaint.tsx), so it is readable before the
 * scripts have loaded and never switches language in front of the reader.
 */
export default function FindYourPathPage() {
  return (
    <>
      <script suppressHydrationWarning dangerouslySetInnerHTML={{ __html: FIRST_THEME_SCRIPT + EARLY_TAP_SCRIPT + RESUME_SCRIPT }} />
      <FindYourPath />
    </>
  );
}
