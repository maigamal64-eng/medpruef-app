/** a-home-lines-1224, spec test 1: which line is due on which Vienna day, from the real OFFICIAL_SITTINGS. */
import { describe, expect, it } from "vitest";
import { OFFICIAL_SITTINGS, type OfficialSitting } from "@/lib/exam-dates";
import { HOME_LINE_IDS, planHomeLine, type HomeLineId } from "@/lib/home-lines/rules";

const STP = "2027-02-03";
const SIP5A = "2027-02-15";
const SIP4A = "2027-02-19";
const at = (day: string, time = "10:00") => new Date(`${day}T${time}:00Z`);
const without = (...off: HomeLineId[]) => HOME_LINE_IDS.filter((id) => !off.includes(id));

function due(
  now: Date,
  examDate: string | null,
  hasAccess: boolean,
  enabled: readonly HomeLineId[] = HOME_LINE_IDS,
  sittings: readonly OfficialSitting[] = OFFICIAL_SITTINGS,
  activeExam: string | null = examDate === STP ? "kmp_innsbruck" : "kenntnispruefung",
): string | null {
  const plan = planHomeLine({ now, examDate, activeExam, hasAccess, enabled }, sittings);
  return plan && `${plan.line} ${plan.variant}`;
}

describe("Stichprobentest Innsbruck, February", () => {
  it.each([
    [at("2026-12-29"), "g1 all"],
    [at("2027-01-07"), "g1 all"],
    [at("2027-01-07", "22:59"), "g1 all"],
    [at("2027-01-07", "23:00"), "h1 free"],
    [at("2027-01-08"), "h1 free"],
    [at("2027-01-31"), "h1 free"],
    [at("2027-01-31", "22:59"), "h1 free"],
    [at("2027-01-31", "23:00"), null],
    [at("2027-02-01"), null],
    [at("2027-02-03"), null],
    [at("2027-02-04"), null],
  ])("free learner, %s", (now, expected) => expect(due(now, STP, false)).toBe(expected));

  it("a paid learner gets h1 pro", () => expect(due(at("2027-01-08"), STP, true)).toBe("h1 pro"));
  it("with g1 off, h3 stands in for paid access only", () => {
    expect(due(at("2026-12-29"), STP, true, without("g1"))).toBe("h3 all");
    expect(due(at("2026-12-29"), STP, false, without("g1"))).toBeNull();
  });
  it("with h1 off, h3 stands in for paid access only", () => {
    expect(due(at("2027-01-08"), STP, true, without("h1"))).toBe("h3 all");
    expect(due(at("2027-01-08"), STP, false, without("h1"))).toBeNull();
  });
  it("g1 carries the i-med row and the past MedUni Wien cutoff row", () => {
    const plan = planHomeLine({ now: at("2026-12-29"), examDate: STP, activeExam: "kmp_innsbruck", hasAccess: false, enabled: HOME_LINE_IDS });
    expect(plan?.row).toMatchObject({ date: STP, deadline_type: "registration", publisher: "Medizinische Universität Innsbruck" });
    expect(plan?.merkblatt).toMatchObject({ date: STP, deadline_type: "filing_cutoff", publisher: "MedUni Wien" });
  });
  it("the governing row of h1 and h3 is the i-med row, without a second row", () => {
    for (const enabled of [["h1"], ["h3"]] as const) {
      const plan = planHomeLine({ now: at("2027-01-10"), examDate: STP, activeExam: null, hasAccess: true, enabled });
      expect(plan?.row.publisher).toBe("Medizinische Universität Innsbruck");
      expect(plan?.merkblatt).toBeNull();
    }
  });
});

describe.each([["SIP5a", SIP5A], ["SIP4a", SIP4A]])("%s, February", (_name, date) => {
  it.each([
    ["2027-01-03", null],
    ["2027-01-04", "g2 all"],
    ["2027-01-18", "g2 all"],
    ["2027-01-19", null],
  ])("free learner, %s", (day, expected) => expect(due(at(day), date, false)).toBe(expected));
  it.each([
    ["2026-12-29", "h3 all"],
    ["2027-01-04", "g2 all"],
    ["2027-01-19", "h3 all"],
    ["2027-02-14", "h3 all"],
    ["2027-02-15", null],
    ["2027-02-19", null],
    ["2027-02-22", null],
  ])("paid learner, %s", (day, expected) => expect(due(at(day), date, true)).toBe(expected));
  it("with g2 off, paid access sees h3 and a free learner nothing", () => {
    expect(due(at("2027-01-05"), date, true, without("g2"))).toBe("h3 all");
    expect(due(at("2027-01-05"), date, false, without("g2"))).toBeNull();
  });
});

describe("no line", () => {
  it.each([null, "", "2027-02-10", "2027-03-10", "2027-04-27", "2027-05-04"])("sitting %s", (date) => {
    expect(due(at("2027-01-05"), date, true)).toBeNull();
    expect(due(at("2027-01-05"), date, false)).toBeNull();
  });
  it("nothing enabled", () => {
    expect(due(at("2026-12-29"), STP, true, [])).toBeNull();
  });
  it("a row the line needs is unconfirmed, incomplete or has no https source", () => {
    const patch = (date: string, type: string, over: Partial<OfficialSitting>) =>
      OFFICIAL_SITTINGS.map((s) => (s.date === date && s.deadline_type === type ? { ...s, ...over } : s));
    for (const over of [{ window_unconfirmed: true }, { source_url: "http://example.invalid/x" }, { source_url: "" }]) {
      expect(due(at("2026-12-29"), STP, true, HOME_LINE_IDS, patch(STP, "registration", over))).toBeNull();
      expect(due(at("2027-01-10"), STP, true, HOME_LINE_IDS, patch(STP, "registration", over))).toBeNull();
      expect(due(at("2027-01-05"), SIP5A, true, HOME_LINE_IDS, patch(SIP5A, "registration", over))).toBeNull();
      // Only g1 needs the MedUni Wien row.
      expect(due(at("2026-12-29"), STP, false, HOME_LINE_IDS, patch(STP, "filing_cutoff", over))).toBeNull();
      expect(due(at("2027-01-10"), STP, false, HOME_LINE_IDS, patch(STP, "filing_cutoff", over))).toBe("h1 free");
    }
    expect(due(at("2027-01-10"), STP, false, HOME_LINE_IDS, patch(STP, "registration", { registration_closes: null }))).toBeNull();
    expect(due(at("2027-01-05"), SIP5A, false, HOME_LINE_IDS, patch(SIP5A, "registration", { registration_opens: null }))).toBeNull();
  });
  it("SIP4a and SIP5a share the named date", () => {
    const shared = OFFICIAL_SITTINGS.map((s) => (s.date === SIP4A ? { ...s, date: SIP5A } : s));
    expect(due(at("2027-01-05"), SIP5A, true, HOME_LINE_IDS, shared)).toBeNull();
  });
});
