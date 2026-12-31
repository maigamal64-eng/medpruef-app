"use client";

/**
 * Client read of GET /api/near-exam/line (a-near-exam-pass-0102). Asks only
 * while a wall shows for a learner without paid access and /api/auth/me
 * reports the switch on. A failure, a 401 or the switch being off read as
 * { state: "none" }, so the wall keeps today's lines; so does an answer for
 * another account, bank or language than the one on screen.
 */
import { useEffect, useState } from "react";
import { authFetch } from "@/lib/authFetch";
import { getStoredSession } from "@/lib/auth";
import { useUserTier } from "@/lib/hooks/useUserTier";
import { nearExamLang } from "./copy";
import { NEAR_EXAM_NONE, parseNearExamLine, type NearExamGate, type NearExamLine } from "./contract";

export function useNearExamLine(active: boolean, gate: NearExamGate, bank: string, lang: string): NearExamLine {
  const { nearExamLine, isPaid } = useUserTier();
  const [answer, setAnswer] = useState<{ key: string; line: NearExamLine } | null>(null);
  const uid = typeof window === "undefined" ? null : getStoredSession()?.user.id ?? null;
  const ask = active && nearExamLine && !isPaid && bank !== "" && uid !== null && !uid.startsWith("guest_");
  const query = new URLSearchParams({ gate, bank, lang: nearExamLang(lang) }).toString();
  const key = ask ? `${uid}|${query}` : null;
  useEffect(() => {
    if (key === null) { setAnswer(null); return; }
    let alive = true;
    authFetch(`/api/near-exam/line?${query}`, { skipAuthRedirect: true, timeoutMs: 8_000 })
      .then(async (r) => (r.ok ? parseNearExamLine(await r.json().catch(() => null)) : NEAR_EXAM_NONE))
      .catch(() => NEAR_EXAM_NONE)
      .then((line) => { if (alive) setAnswer({ key, line }); });
    return () => { alive = false; };
  }, [key, query]);
  return key !== null && answer?.key === key ? answer.line : NEAR_EXAM_NONE;
}
