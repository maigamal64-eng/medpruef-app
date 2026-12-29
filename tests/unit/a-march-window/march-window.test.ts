// The SIP4a and SIP5a registration window for 10 March 2027 (25 January to
// 8 February 2027) is confirmed on the MedUni Wien exam calendar, together with
// its condition: March is only possible for someone who sits neither in
// February nor in April. Every surface that shows the window has to say both.
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { OFFICIAL_SITTINGS, getNextOfficialDeadlineGroup, officialSittingsForAgents } from "@/lib/exam-dates";
import { describeDeadlineGroup, describeUpcomingGroup, registrationCondition } from "@/lib/i18n-dates";
import { getGuidanceWindows } from "@/lib/guidance/windows";
import { registrationRows } from "@/lib/study-plan-view";
import { candidateSittings } from "@/lib/sitting-link/candidates";
import { formPage } from "@/lib/sitting-link/page";
import { DeadlinePanel } from "@/components/guidance/GuidanceShell";
import { CalendarCard } from "@/components/exam-calendar/CalendarSurface";
import { selectCalendarEntries } from "@/lib/exam-calendar";
import UpcomingExams from "@/components/UpcomingExams";
import ExamSittingPicker from "@/components/ExamSittingPicker";
import PlanRegistration from "@/app/study-plan/_parts/PlanRegistration";
import { POST as a2a } from "@/app/api/a2a/route";

// Some components build JSX while they load; vitest uses the classic runtime.
await vi.hoisted(async () => { (globalThis as { React?: unknown }).React = await import("react"); });

const OPEN = new Date("2027-01-26T10:00:00Z");
const DE = "Laut MedUni Wien ist eine Anmeldung für März nur möglich, wenn Sie zur selben Prüfung weder im Februar noch im April antreten.";
const EN = "According to MedUni Vienna, you can only register for March if you sit the same exam neither in February nor in April.";
const march = OFFICIAL_SITTINGS.filter((s) => s.date === "2027-03-10");

afterEach(() => vi.useRealTimers());
const freeze = (now: Date) => vi.useFakeTimers({ now, toFake: ["Date"] });

describe("the March 2027 SIP window is confirmed, with its condition", () => {
  it("matches the official excerpt, one row per exam (page read again on 28 December 2026)", () => {
    const page = readFileSync("scripts/date-watch/baseline/muw-sip-kalender.txt", "utf8").split("\n");
    for (const exam of ["SIP4a", "SIP5a"]) {
      expect(page.filter((l) => l.startsWith(`${exam} | 10.03.2027`)).map((l) => l.trim())).toEqual([`${exam} | 10.03.2027 | 25.01. - 08.02.2027 | MC oder KAF |`]);
    }
    expect(page.join(" ")).toContain("eine Anmeldung für März nur möglich ist, wenn man weder im Februar noch im April antritt");
  });

  it("both rows carry the window, the condition and the day the source was read", () => {
    expect(march.map((s) => [s.exam_key, s.registration_opens, s.registration_closes, s.window_unconfirmed, s.registration_condition, s.read_on])).toEqual([
      ["sip4a", "2027-01-25", "2027-02-08", undefined, "march", "2026-12-28"],
      ["sip5a", "2027-01-25", "2027-02-08", undefined, "march", "2026-12-28"],
    ]);
    // No other sitting has a condition.
    expect(OFFICIAL_SITTINGS.filter((s) => s.registration_condition)).toEqual(march);
    expect(registrationCondition(march, "de")).toBe(DE);
    expect(registrationCondition(march, "ru")).toBe(EN);
    expect(registrationCondition(OFFICIAL_SITTINGS.filter((s) => s.date !== "2027-03-10"), "de")).toBe("");
  });

  it("guidance pages show it open with a countdown, the condition and the source", () => {
    const { next, unconfirmed } = getGuidanceWindows(["sip4a", "sip5a"], OPEN);
    expect(next.map((w) => [w.sitting.date, w.state])).toEqual([["2027-03-10", "open"], ["2027-03-10", "open"]]);
    expect(unconfirmed).toEqual([]);
    for (const [lang, line] of [["de", DE], ["en", EN]] as const) {
      const html = renderToStaticMarkup(createElement(DeadlinePanel, { exams: ["sip4a", "sip5a"], lang, now: OPEN }));
      expect(html.split(line)).toHaveLength(3);
      expect(html).toContain("data-countdown");
      expect(html).toContain(march[0].source_url);
    }
    // February carries no condition.
    expect(renderToStaticMarkup(createElement(DeadlinePanel, { exams: ["sip4a"], lang: "de", now: new Date("2027-01-10T10:00:00Z") }))).not.toContain(DE);
  });

  it("the Home line and the banner state the condition in both states", () => {
    const open = getNextOfficialDeadlineGroup({ exams: ["sip4a", "sip5a"], now: OPEN })!;
    expect(open.registration_closes).toBe("2027-02-08");
    expect(describeDeadlineGroup(open, "de", OPEN)).toMatch(new RegExp(`8\\. Februar 2027.*${DE}$`));
    expect(describeUpcomingGroup(open, "en")).toMatch(new RegExp(`${EN}$`));
    const feb = getNextOfficialDeadlineGroup({ exams: ["sip4a", "sip5a"], now: new Date("2027-01-10T10:00:00Z") })!;
    expect(describeDeadlineGroup(feb, "de", new Date("2027-01-10T10:00:00Z"))).not.toContain("März");
  });

  it("the public calendar card shows the window with the condition", () => {
    const entry = selectCalendarEntries({ now: OPEN, exam: "sip4a" }).find((e) => e.sitting.date === "2027-03-10")!;
    const html = renderToStaticMarkup(createElement(CalendarCard, { entry, lang: "de", now: OPEN } as never));
    expect(html).toContain("8. Februar 2027");
    expect(html).toContain(DE);
    // The stamp under the window names the day this version of the page was read.
    expect(entry.deadlines[0].source.verifiedOn).toBe("2026-12-28");
  });

  it("the exam cards and the sitting picker state it while the window is not over", () => {
    freeze(OPEN);
    expect(renderToStaticMarkup(createElement(UpcomingExams, { lang: "de", renderedAt: OPEN.toISOString() }))).toContain(DE);
    const pick = () => renderToStaticMarkup(createElement(ExamSittingPicker, { examType: "kenntnispruefung", value: "2027-03-10", onChange: () => {}, lang: "en" }));
    expect(pick()).toContain(EN);
    vi.setSystemTime(new Date("2027-02-20T10:00:00Z"));
    expect(pick()).not.toContain(EN);
  });

  it("the study plan states it until the deadline has passed", () => {
    const at = (day: string) => renderToStaticMarkup(createElement(PlanRegistration, { rows: registrationRows("kenntnispruefung", "2027-03-10", day, new Date(`${day}T10:00:00Z`)), lang: "de" }));
    expect(at("2027-02-01")).toContain(DE);
    expect(at("2027-02-20")).not.toContain(DE);
  });

  it("the one-tap sitting link lists it with the option", async () => {
    const html = await formPage({ lang: "de", token: "t", banks: candidateSittings("kenntnispruefung", OPEN), savedId: null, showReminder: false }).text();
    expect(html.split(DE)).toHaveLength(2);
  });

  it("agents get it with the row", async () => {
    const rows = officialSittingsForAgents({ now: OPEN }).filter((r) => r.date === "2027-03-10");
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r.note).toContain("neither in February nor in April");
    freeze(OPEN);
    const res = await a2a(new NextRequest("https://medpruf.com/api/a2a", {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "message/send", params: { message: { role: "user", parts: [{ kind: "text", text: "SIP4a deadline?" }] } } }),
    }));
    expect(await res.text()).toContain(EN);
  });
});
