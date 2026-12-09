import { describe, expect, it, vi } from "vitest";
import { safeSessionStorage } from "@/lib/safe-storage";
import { setSittingWeekStamp, sittingWeekStamped } from "@/lib/announcements/queue";
import { renderReminderConfirmation } from "@/lib/email/reminder-confirm-template";
import { resultPage } from "@/lib/reminders/link-page";
import { examReminderCopy } from "@/components/reminders/exam-reminder-copy";
import { CHANGELOG } from "@/lib/changelog";

describe("a-journey-engine-finish reviewer fixes", () => {
  it("the sitting-week stamp persists for the session and clears on a server 'no'", () => {
    setSittingWeekStamp(true);
    expect(sittingWeekStamped()).toBe(true);
    setSittingWeekStamp(false);
    expect(sittingWeekStamped()).toBe(false);
  });

  it("a stamp from an earlier day is ignored, and a throwing store reads as not stamped", () => {
    safeSessionStorage.setItem("medpruef_sitting_week", "2000-01-01");
    expect(sittingWeekStamped()).toBe(false);
    const spy = vi.spyOn(safeSessionStorage, "getItem").mockImplementation(() => { throw new Error("denied"); });
    try {
      expect(sittingWeekStamped()).toBe(false);
    } finally {
      spy.mockRestore();
      safeSessionStorage.removeItem("medpruef_sitting_week");
    }
  });

  it("consent mail promises only what the sender does (at most two, only while open)", () => {
    for (const lang of ["de", "en"] as const) {
      const { htmlBody } = renderReminderConfirmation("exam", lang, "https://medpruf.com/x");
      expect(htmlBody).not.toMatch(/14, 7, 3/);
      expect(htmlBody).toMatch(lang === "de" ? /höchstens zweimal pro Frist und nur solange die Anmeldung offen ist/ : /at most twice per deadline and only while registration is open/);
    }
  });

  // a-journey-on-int8: the Lektor wording of 17 Oct on every consent surface, and no old cadence left.
  it("confirm page, opt-in lead and the staged changelog entry carry the same promise", async () => {
    expect(await resultPage("de", "exam", "confirmed").text()).toContain("Danke. Wir erinnern Sie vor jedem Anmeldeschluss höchstens zweimal.");
    expect(await resultPage("en", "exam", "confirmed").text()).toContain("Thank you. We will remind you at most twice before each registration deadline.");
    expect(examReminderCopy("de").lead("SIP4a und SIP5a (Wien)")).toBe("Wir erinnern Sie per E-Mail an die offiziellen Anmeldefristen für SIP4a und SIP5a (Wien): höchstens zweimal pro Frist und nur solange die Anmeldung offen ist.");
    expect(examReminderCopy("en").lead("SIP4a and SIP5a (Vienna)")).toBe("We email you about the official registration deadlines for SIP4a and SIP5a (Vienna): at most twice per deadline and only while registration is open.");
    const entry = CHANGELOG.find((e) => e.title.de === "Anmeldefristen per E-Mail");
    expect(entry?.description.de).toContain("höchstens zweimal pro Frist, die erste Erinnerung nicht vor dem 2. Dezember 2026.");
    expect(entry?.description.en).toContain("at most twice per deadline, the first reminder not before 2 December 2026.");
    for (const text of [entry?.description.de, entry?.description.en]) expect(text).not.toMatch(/14, 7, 3/);
  });
});
