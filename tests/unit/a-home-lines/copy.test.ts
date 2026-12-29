/** a-home-lines-1224, spec test 2: the ten approved strings are untouched, and every fill is complete. */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { formatOfficialDate } from "@/lib/i18n-dates";
import { HOME_LINE_COPY, fillHomeLine, type HomeLineCopyKey } from "@/lib/home-lines/copy";
import { planHomeLine, type HomeLineId, type HomeLinePlan } from "@/lib/home-lines/rules";

const HASHES: Record<HomeLineCopyKey, { de: string; en: string }> = {
  g1: { de: "3fe8ed5ca39854c1907044a76e7290bb34cbefb39ca65f7bf310cf0d28e93ef4", en: "4e6e8e45e5221b36217d9b7f19e566c5b76342787d7f564ad99d4c3b635e684b" },
  g2: { de: "6c41f6892b77ea98f02714503e662ed4f7b3943027ce1eae095c50433c033eee", en: "dbc25ee88e72e6591324bbf1a78f344432923e847e7433fe12eee5d869ecfc0a" },
  h1_pro: { de: "27cdc6148d1b98682c02d1ed162e13bb7daff7975d2f2744f0c333f91482e7d4", en: "3ca12e95a276c4bdbf2c8b8079ef84e1fab1f54cf5115b22ab06b2392613a60e" },
  h1_free: { de: "cad6dff99fde7d92c51a4292f6a3bad3de208d8fa4c9a317631918868752ebe5", en: "beafff8ceff9cb05f41c5e1dacb0973fc58bbaa5993983a65588e3fd877ddc56" },
  h3: { de: "de879fd5f3d9abe4530886bb5be7c71a794a386c0730cd020ed054fbb243ef04", en: "d8fd90bd69781fdf7d57804beb4bdeee34910c4ede56839da578e8661ea07a7e" },
};
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const plan = (line: HomeLineId, day: string, examDate: string, hasAccess: boolean): HomeLinePlan => {
  const p = planHomeLine({ now: new Date(`${day}T10:00:00Z`), examDate, activeExam: null, hasAccess, enabled: [line] });
  if (!p) throw new Error(`${line} is not due`);
  return p;
};
const STP = "2027-02-03";
const PLANS: Array<[string, HomeLinePlan, { official: number; pricing: string | null }]> = [
  ["g1", plan("g1", "2026-12-29", STP, false), { official: 0, pricing: "g1-inapp-spt-anmeldung-innsbruck" }],
  ["g2 SIP5a", plan("g2", "2027-01-04", "2027-02-15", false), { official: 1, pricing: "g2-inapp-sip-anmeldung-offen" }],
  ["g2 SIP4a", plan("g2", "2027-01-04", "2027-02-19", false), { official: 1, pricing: "g2-inapp-sip-anmeldung-offen" }],
  ["h1 pro", plan("h1", "2027-01-08", STP, true), { official: 1, pricing: null }],
  ["h1 free", plan("h1", "2027-01-08", STP, false), { official: 1, pricing: "h1-inapp-spt-nach-anmeldung" }],
  ["h3 SIP5a", plan("h3", "2026-12-29", "2027-02-15", true), { official: 1, pricing: null }],
  ["h3 SIP4a", plan("h3", "2026-12-29", "2027-02-19", true), { official: 1, pricing: null }],
  ["h3 Innsbruck", plan("h3", "2026-12-29", STP, true), { official: 1, pricing: null }],
];
const text = (p: HomeLinePlan, lang: string) =>
  (fillHomeLine(p, lang) ?? []).map((x) => (x.kind === "text" ? x.text : x.kind === "official" ? x.host : "")).join("");

describe("approved strings", () => {
  it.each(Object.keys(HASHES) as HomeLineCopyKey[])("%s matches its approved hash", (key) => {
    expect(sha(HOME_LINE_COPY[key].de)).toBe(HASHES[key].de);
    expect(sha(HOME_LINE_COPY[key].en)).toBe(HASHES[key].en);
  });
  it("holds exactly the five approved lines", () => {
    expect(Object.keys(HOME_LINE_COPY).sort()).toEqual(Object.keys(HASHES).sort());
  });
});

describe.each(PLANS)("%s", (_name, p, want) => {
  it.each(["de", "en"])("fills every token (%s)", (lang) => {
    const parts = fillHomeLine(p, lang)!;
    expect(JSON.stringify(parts)).not.toMatch(/\{\{|\}\}|Invalid Date|undefined|null/);
    expect(text(p, lang)).not.toMatch(/[–—]/);
    const official = parts.flatMap((x) => (x.kind === "official" ? [x] : []));
    expect(official).toHaveLength(want.official);
    expect(official.map((x) => x.href)).toEqual(want.official ? [p.row.source_url] : []);
    for (const x of official) expect(x.host).toBe(new URL(x.href).hostname.replace(/^www\./, ""));
    const pricing = parts.flatMap((x) => (x.kind === "pricing" ? [x.href] : []));
    expect(pricing).toEqual(want.pricing ? [`/pricing?utm_source=app&utm_medium=home-line&utm_campaign=${want.pricing}`] : []);
    // Price last: nothing follows the pricing link.
    if (want.pricing) expect(parts.at(-1)?.kind).toBe("pricing");
  });
  it.each(["de", "en"])("every date is a date of its rows (%s)", (lang) => {
    const allowed = [p.row.date, p.row.registration_closes]
      .flatMap((d) => (d ? [formatOfficialDate(d, lang)] : []));
    const shown = text(p, lang).match(/\d{1,2}\.? [A-Za-zÀ-ž]+ \d{4}/g) ?? [];
    if (p.line === "g1") expect(shown).toEqual([]);
    else expect(shown.length).toBeGreaterThan(0);
    for (const d of shown) expect(allowed).toContain(d);
  });
});

describe("the filled words", () => {
  it("g1 repeats no date of the deadline card above it, asks to confirm, and points to the plan", () => {
    const g1 = PLANS[0][1];
    for (const lang of ["de", "en"]) expect(text(g1, lang)).not.toMatch(/\d|i-med|meduniwien/);
    expect(text(g1, "de")).toContain("Bitte bestätigen Sie die Fristen für Ihren Termin bei der Universität, an der Sie Ihren Antrag eingereicht haben.");
    expect(text(g1, "en")).toContain("please confirm the deadlines for your sitting with the university where you filed your application.");
  });
  it("names the exam and the publisher of the learner's own row", () => {
    expect(text(PLANS[1][1], "de")).toMatch(/^SIP5a: Die Anmeldung ist offen/);
    expect(text(PLANS[2][1], "en")).toMatch(/^SIP4a: registration is open/);
    expect(text(PLANS[5][1], "de")).toMatch(/^SIP5a: Laut Prüfungskalender der MedUni Wien ist Ihr Termin am 15\. Februar 2027 \(meduniwien\.ac\.at\)/);
    expect(text(PLANS[7][1], "en")).toMatch(/^Stichprobentest Innsbruck: according to the Medical University of Innsbruck, your sitting is on 3 February 2027 \(i-med\.ac\.at\)/);
  });
  it("any other interface language gets the English line", () => {
    for (const lang of ["ar", "ru", "uk", "tr"]) expect(fillHomeLine(PLANS[0][1], lang)).toEqual(fillHomeLine(PLANS[0][1], "en"));
  });
});

describe("a missing value gives no line", () => {
  const [g2, h1] = [PLANS[1][1], PLANS[4][1]];
  it.each([
    ["g2 without a close", { ...g2, row: { ...g2.row, registration_closes: null } }],
    ["g2 with a malformed close", { ...g2, row: { ...g2.row, registration_closes: "soon" } }],
    ["h1 without a source", { ...h1, row: { ...h1.row, source_url: "" } }],
    ["h1 with a source that is not https", { ...h1, row: { ...h1.row, source_url: "http://example.invalid" } }],
  ] as Array<[string, HomeLinePlan]>)("%s", (_n, broken) => {
    expect(fillHomeLine(broken, "de")).toBeNull();
    expect(fillHomeLine(broken, "en")).toBeNull();
  });
});
