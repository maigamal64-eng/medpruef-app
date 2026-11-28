import { afterEach, describe, expect, it, vi } from "vitest";
import { EXAM_ANSWER_LINKS, examAnswerLinkItems } from "@/lib/exam-answer-links";
import { ANSWER_PAGES, answerPath, localAnswerHref } from "@/lib/answer-pages/registry";

afterEach(() => vi.unstubAllEnvs());

// The eight answer pages of batches 1 to 3 that Google had not crawled on 27 Nov 2026.
const WAITING = [
  "nostrifizierung-pruefung-wiederholen-wie-oft",
  "sip4a-sip5a-bloecke-wiederholen-ganze-pruefung",
  "stichprobentest-offizielle-fragen-uebungsmaterial",
  "stichprobentest-lernplan-zwoelf-wochen",
  "nostrifizierung-graz-humanmedizin-unterlagen",
  "nostrifizierung-wohnsitz-zustellungsbevollmaechtigter",
  "deutsch-c1-zertifikat-nostrifizierung-wie-alt",
  "kenntnispruefung-vorbereitungskurs-oder-selbststudium-oesterreich",
];
const VIENNA = "nostrifizierung-medizin-wien-ablauf-schritte";
const BANNED = /[–—!]/;


describe("a-answers-b6-1127 deliverable 1: in-body links to the waiting answer pages", () => {
  it("every waiting slug exists in the registry", () => {
    for (const slug of WAITING) expect(ANSWER_PAGES.some((p) => p.slug === slug), slug).toBe(true);
  });

  it("the two exam-formats pages link only to registry slugs and have no dash or exclamation mark", () => {
    for (const [exam, links] of Object.entries(EXAM_ANSWER_LINKS)) {
      for (const l of links) {
        expect(WAITING, `${exam}:${l.slug}`).toContain(l.slug);
        expect(`${l.lead.de} ${l.lead.en}`).not.toMatch(BANNED);
      }
    }
  });

  it("renders nothing while the answer pages are off", () => {
    expect(examAnswerLinkItems("sip4a", "de", { ANSWER_PAGES_ENABLED: "false" })).toEqual([]);
  });

  it.each(["sip4a", "stichprobentest"])("%s renders one resolving href per link in DE and EN", (exam) => {
    for (const lang of ["de", "en"] as const) {
      const found = examAnswerLinkItems(exam, lang, { ANSWER_PAGES_ENABLED: "true" }).map((i) => i.href);
      const expected = EXAM_ANSWER_LINKS[exam].map((l) => answerPath(ANSWER_PAGES.find((p) => p.slug === l.slug)!, lang));
      expect(found).toEqual(expected);
    }
  });

  it("the Vienna guide links six waiting pages from its own sections, and every href resolves", () => {
    const page = ANSWER_PAGES.find((p) => p.slug === VIENNA)!;
    const links = page.sections.flatMap((s) => (s.links ?? []).filter((l) => WAITING.includes(l.href.replace("/blog/", ""))));
    expect(links).toHaveLength(6);
    for (const l of links) {
      expect(ANSWER_PAGES.some((p) => `/blog/${p.slug}` === l.href), l.href).toBe(true);
      expect(localAnswerHref(l.href, "en")).toMatch(/^\/blog\//);
      expect(`${l.label.de} ${l.label.en}`).not.toMatch(BANNED);
    }
  });

  it("all eight waiting pages are linked from at least one of the three ranking pages", () => {
    const vienna = ANSWER_PAGES.find((p) => p.slug === VIENNA)!.sections.flatMap((s) => (s.links ?? []).map((l) => l.href.replace("/blog/", "")));
    const covered = new Set([...vienna, ...Object.values(EXAM_ANSWER_LINKS).flat().map((l) => l.slug)]);
    for (const slug of WAITING) expect(covered.has(slug), slug).toBe(true);
  });
});
