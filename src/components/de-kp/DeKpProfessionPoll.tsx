"use client";

import { useEffect, useState } from "react";
import { getStoredSession } from "@/lib/auth";
import { useSignedIn } from "@/components/de-kp/DeKpCtas";
import { deKpCopy, type DeKpLang } from "@/lib/de-kp/copy";
import { trackProfessionAnswer, trackProfessionCarry } from "@/lib/de-kp/events";
import { PROFESSIONS, carryDue, loadProfession, loadSentMarker, saveProfession, saveSentMarker, type Profession } from "@/lib/de-kp/profession";

const BTN = "mp-btn mp-btn--secondary min-h-11 inline-flex items-center justify-center px-5";

function signedUserId(): string | null {
  try {
    const id = getStoredSession()?.user?.id;
    return id && !id.startsWith("guest_") ? id : null;
  } catch {
    return null;
  }
}

/** One optional tap on the Germany landing. Unanswered on first paint; storage is read in an effect. */
export function ProfessionPoll({ lang }: { lang: DeKpLang }) {
  const c = deKpCopy(lang).profession;
  const signedIn = useSignedIn();
  const [answer, setAnswer] = useState<Profession | null>(null);

  useEffect(() => {
    setAnswer(loadProfession()?.p ?? null);
  }, []);

  function choose(p: Profession) {
    setAnswer(p);
    saveProfession(p, lang);
    trackProfessionAnswer(lang, p);
    const uid = signedIn ? signedUserId() : null;
    if (uid) {
      trackProfessionCarry(lang, p);
      saveSentMarker(uid, p);
    }
  }

  const thanks = answer === "doctor" ? c.thanksDoctor : answer === "dentist" ? c.thanksDentist : answer === "pharmacist" ? c.thanksPharmacist : null;

  return (
    <section aria-labelledby="profession" className="mp-card p-4 space-y-3" data-testid="dekp-profession-poll">
      <h2 id="profession" className="font-display text-lg font-bold">{c.heading}</h2>
      <p id="profession-q" className="text-sm">{c.question}</p>
      <div role="group" aria-labelledby="profession-q" className="flex flex-col sm:flex-row gap-3">
        {PROFESSIONS.map((p) => (
          <button key={p} type="button" className={BTN} aria-pressed={answer === p} onClick={() => choose(p)} data-profession={p}>
            {c[p]}
          </button>
        ))}
      </div>
      {thanks && <p className="text-sm" role="status">{thanks}</p>}
      <p className="text-xs text-[var(--mp-fg-muted)]">{c.caption}</p>
    </section>
  );
}

/** Renders nothing. Once signed in with a stored answer and no matching marker, sends the signed event once. */
export function ProfessionCarry({ lang }: { lang: DeKpLang }) {
  useEffect(() => {
    try {
      const uid = signedUserId();
      const stored = loadProfession();
      if (!uid || !stored || !carryDue(uid, stored, loadSentMarker(uid))) return;
      trackProfessionCarry(stored.lang || lang, stored.p);
      saveSentMarker(uid, stored.p);
    } catch {
      /* measurement never blocks the page */
    }
  }, [lang]);
  return null;
}
