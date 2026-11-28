import { describe, expect, it } from "vitest";
import { SIP4A_ANKI_COPY } from "@/lib/sip4a-anki-copy";
import { EXAM_FORMAT_DATA } from "@/lib/exam-formats";

// No dashes, exclamation marks, years or dates, prices, "official" for our own content, AI/bot words or third-party deck names.
const BANNED = /[–—!]|€|\bEUR\b|\b20\d{2}\b|\b\d{1,2}\.\s?(?:Jan|Feb|M[aä]r|Apr|Mai|Jun|Jul|Aug|Sep|Okt|Nov|Dez)|MEDICUS|\bKI\b|\bbot\b|\bAI\b|ÖÄK|OeAeK/i;
const texts = [
  SIP4A_ANKI_COPY.heading, SIP4A_ANKI_COPY.cta, ...SIP4A_ANKI_COPY.paragraphs,
].flatMap((b) => [b.de, b.en]);

describe("a-answers-b6-1127 deliverable 2: SIP 4a and Anki section", () => {
  it.each(texts)("copy stays inside the SoT limits: %s", (t) => {
    expect(t).not.toMatch(BANNED);
  });

  it("only says 'official' to deny it", () => {
    const joined = SIP4A_ANKI_COPY.paragraphs.map((p) => p.de + " " + p.en).join(" ");
    expect(joined).toMatch(/keine offiziellen Prüfungsfragen/);
    expect(joined).toMatch(/not official exam questions/);
    expect(joined.match(/offiziell/gi)).toHaveLength(1);
    expect(joined.match(/official/gi)).toHaveLength(1);
  });

  it("the rules it points to exist on the SIP4a page and are the sourced ones", () => {
    const sip4a = EXAM_FORMAT_DATA.exams.find((e) => e.key === "sip4a")!;
    for (const id of ["sip.mc", "sip.kaf", "sip.pass", "sip.fidelity"]) expect(sip4a.ruleIds).toContain(id);
    const titles = EXAM_FORMAT_DATA.rules.filter((r) => r.id === "sip.pass").map((r) => r.title);
    expect(titles[0].de).toBe("Bestehen und Teilwiederholung");
    expect(titles[0].en).toBe("Passing and repeating parts");
    expect(SIP4A_ANKI_COPY.paragraphs[2].de).toContain("„Bestehen und Teilwiederholung“");
    expect(SIP4A_ANKI_COPY.paragraphs[2].en).toContain("“Passing and repeating parts”");
  });

  it("the call to action is an internal link with utm_source and utm_campaign", () => {
    const url = new URL(SIP4A_ANKI_COPY.ctaHref, "https://medpruf.com");
    expect(url.pathname).toBe("/kenntnispruefung-wien");
    expect(url.searchParams.get("utm_source")).toBe("exam_formats");
    expect(url.searchParams.get("utm_campaign")).toBe("sip4a_anki");
  });
});
