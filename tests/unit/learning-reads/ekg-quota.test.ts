/**
 * ECG top-up of a SIP4 or full run. The pool is a random draw since the exam
 * search draws at random, so questions that do not fit can come first; they
 * must not use up the missing places (the exam then refused to start).
 */
import { describe, expect, it } from "vitest";
import { fillEkgQuota, isEkg } from "@/app/exam/_parts/ekg-quota";

const q = (id: number, topic: string, question = `Frage ${id}`) => ({ id, topic, question });
const run = [q(1, "Innere Medizin"), q(2, "Innere Medizin"), q(3, "Innere Medizin", "Welcher EKG-Befund passt?"), q(4, "Chirurgische Fächer")];

describe("ECG quota", () => {
  it("skips pool questions of other subjects, repeats and answer-only hits, and still fills the quota", () => {
    const pool = [q(20, "Notfall- und Intensivmedizin", "EKG A"), q(3, "Innere Medizin", "EKG"), q(21, "Innere Medizin", "Nächster Schritt?"), q(22, "Neurologie", "EKG B"), q(23, "Innere Medizin", "EKG C"), q(24, "Chirurgische Fächer", "Ekg D"), q(25, "Innere Medizin", "EKG E")];
    const filled = fillEkgQuota(run, pool, 3);
    expect(filled.filter(isEkg).map((x) => x.id).sort()).toEqual([23, 24, 3].sort());
    expect(filled.map((x) => x.topic)).toEqual(run.map((x) => x.topic));
    expect(new Set(filled.map((x) => x.id)).size).toBe(run.length);
  });
  it("takes a question the draw holds twice only once and leaves a full quota alone", () => {
    const twice = [q(23, "Innere Medizin", "EKG C"), q(23, "Innere Medizin", "EKG C")];
    expect(fillEkgQuota(run, twice, 3).filter(isEkg).map((x) => x.id)).toEqual([23, 3]);
    expect(fillEkgQuota(run, twice, 1)).toEqual(run);
  });
});
