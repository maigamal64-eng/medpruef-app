/** ECG quota of a SIP4 or full run (EKG_QUOTA_TARGET): ECG questions are the ones with "EKG" in the stem. Pure. */
type EkgQuestion = { id: number; topic: string; question: string };

export const isEkg = (q: { question: string }): boolean => /ekg/i.test(q.question || "");

/**
 * Swaps ECG questions from `pool` into the run until it holds `target` of them.
 * Each one replaces a question of its own subject, so the subject counts stay.
 * The pool is a random draw: a question that does not fit (another subject,
 * already in the run, "EKG" only in the answer) is skipped, it never uses up
 * one of the missing places.
 */
export function fillEkgQuota<T extends EkgQuestion>(run: readonly T[], pool: readonly T[], target: number): T[] {
  const out = [...run];
  const inRun = new Set(out.map((q) => q.id));
  let present = out.filter(isEkg).length;
  for (const candidate of pool) {
    if (present >= target) break;
    if (inRun.has(candidate.id) || !isEkg(candidate)) continue;
    const at = out.findIndex((q) => q.topic === candidate.topic && !isEkg(q));
    if (at < 0) continue;
    out[at] = candidate;
    inRun.add(candidate.id);
    present += 1;
  }
  return out;
}
