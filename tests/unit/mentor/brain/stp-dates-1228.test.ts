/**
 * a-mentor-cut-1228: the Stichprobentest date on the days learners need it (registration in Innsbruck ends on
 * 7 January 2027). Real fact files and official rows, fixed clocks.
 */
import { describe, expect, it } from "vitest";
import { OFFICIAL_SITTINGS } from "@/lib/exam-dates";
import { alreadyFiledLine, deadlineTemplate } from "@/lib/mentor/deadline-copy";
import { appendOpenRegistration, appendSecondDate, openRegistrationsFromTools, secondDatesFromTools } from "@/lib/mentor/deadline-first";
import { MentorFactsLoader } from "@/lib/mentor/facts-loader";
import { createMentorBrain } from "@/lib/mentor/prompt/brain";
import { MENTOR_CORE_PROMPT } from "@/lib/mentor/prompt/system";
import type { ToolResult } from "@/lib/mentor/seam";
import { registrationStatus } from "@/lib/mentor/tools/run";
import { createRunMentorTurn } from "@/lib/mentor/turn";
import { collect, makeDeps, turnInput } from "../core/helpers";
import { ctx, fakeDb } from "./helpers";

const LANGS = ["de", "en", "ru", "uk", "tr", "fr", "ar"] as const;
const DAYS = {
  dec28: new Date("2026-12-28T09:00:00Z"),
  jan6: new Date("2027-01-06T09:00:00Z"),
  jan8: new Date("2027-01-08T09:00:00Z"),
  feb9: new Date("2027-02-09T09:00:00Z"),
};
type Row = { fact_id: string; date: string; registration_status: string; deadline_template: { closing_line: string; sitting_line: string }; other_published_date?: { fact_id: string; date_line: string; confirm_line: string } };
type Body = {
  needs_filing_university?: boolean;
  sitting_dates?: Array<{ fact_id: string; date: string; place: string; sitting_line: string }>;
  sittings: Row[];
  unconfirmed?: Array<{ fact_id: string; open_point_de?: string }>;
};
const loader = new MentorFactsLoader({ log: () => {} });
const brain = createMentorBrain({ facts: loader, db: () => fakeDb({}).db });
const dates = async (now: Date, filing_university: string, over: Record<string, unknown> = {}, lang: (typeof LANGS)[number] = "de") => {
  const r = await brain.runTool("get_dates", { exam_key: "stichprobentest", filing_university, ...over }, ctx({ now, lang }));
  return { r, body: JSON.parse(r.content) as Body };
};

describe("next sitting, no filing university named", () => {
  it.each([
    ["dec28", "2027-02-03", "Innsbruck", "3. Februar 2027"],
    ["jan6", "2027-02-03", "Innsbruck", "3. Februar 2027"],
    ["jan8", "2027-02-03", "Innsbruck", "3. Februar 2027"],
    ["feb9", "2027-05-04", "Wien", "4. Mai 2027"],
  ] as const)("%s: gives %s in %s and no deadline", async (day, date, place, words) => {
    const { r, body } = await dates(DAYS[day], "all");
    const next = body.sitting_dates![0];
    expect(next).toMatchObject({ date, place });
    expect(next.sitting_line).toContain(words);
    expect(next.sitting_line).toContain(place);
    expect(body.needs_filing_university).toBe(true);
    // No deadline without the university.
    for (const s of OFFICIAL_SITTINGS.filter((x) => x.exam_key === "stichprobentest")) expect(r.content).not.toContain(s.registration_closes!);
    const v = brain.validate(`@@LANG de\n@@BLOCK facts=${next.fact_id}\n${next.sitting_line}`, await loader.byIds(r.factIds, DAYS[day]), r.factIds);
    expect(v.replaced).toBe(false);
    expect(v.blocks[0].text).toBe(next.sitting_line);
    expect(v.blocks[0].date_type).toBe("sitting");
    expect(v.citations[0].source_url).toMatch(/^https:\/\/www\.i-med\.ac\.at\//);
  });

  it("a deadline cited from a date-only row is removed", async () => {
    const { r, body } = await dates(DAYS.dec28, "all");
    const v = brain.validate(`@@LANG de\n@@BLOCK facts=${body.sitting_dates![0].fact_id}\nAnmeldung bis 7. Januar 2027.`, await loader.byIds(r.factIds, DAYS.dec28), r.factIds);
    expect(v.blocks.map((b) => b.text).join(" ")).not.toContain("7. Januar");
  });

  it("does not lapse: the date is there in July although every read is older than its review limit", async () => {
    const { body } = await dates(new Date("2027-07-20T09:00:00Z"), "all");
    expect(body.sitting_dates!.map((s) => s.date)).toEqual(["2027-09-22"]);
  });

  it("a named month keeps only that sitting", async () => {
    const { body } = await dates(DAYS.dec28, "all", { month: "2027-05" });
    expect(body.sitting_dates!.map((s) => s.date)).toEqual(["2027-05-04"]);
  });

  it.each(["2027-06", "2026-05", "2028-02"])("%s: no sitting in the asked month is said, not guessed", async (month) => {
    const { body } = await dates(DAYS.dec28, "all", { month });
    expect((body as unknown as { month_note?: string }).month_note).toMatch(/^No upcoming sitting/);
  });

  it("search_facts gives the same rows when the dated fact has lapsed", async () => {
    const now = new Date("2027-01-20T09:00:00Z");
    const r = await brain.runTool("search_facts", { query_de: "Stichprobentest Termin", exam_key: "stichprobentest", topic: "dates" }, ctx({ now }));
    const body = JSON.parse(r.content) as { facts: Array<{ fact_id: string; text_de: string }>; unconfirmed?: Array<{ fact_id: string }> };
    expect(body.facts[0].text_de).toContain("2027-02-03");
    expect(r.factIds).toContain(body.facts[0].fact_id);
    expect((body.unconfirmed ?? []).map((u) => u.fact_id)).not.toContain("stichprobentest.dates.2027-sittings");
  });

  it("the prompt sends the date question to get_dates and asks for the university only for a deadline", () => {
    expect(MENTOR_CORE_PROMPT).toMatch(/When and where a Stichprobentest sitting takes place[^\n]*get_dates[^\n]*sitting_dates/);
  });
});

describe("a learner who filed in Vienna", () => {
  it.each(LANGS)("%s: the filing day never reads as registration", async (lang) => {
    const { body } = await dates(DAYS.dec28, "wien", {}, lang);
    const line = body.sittings[0].deadline_template.closing_line;
    expect(line).not.toMatch(/Anmeldung|[Rr]egistration|Регистрация|Реєстрація|Kayıt|Inscription|التسجيل/);
    if (lang === "de") {
      expect(line).toContain("Antrag einreichen bis 14. Dezember 2026");
      expect(line).not.toContain("geschlossen");
    }
  });

  it.each([
    ["dec28", "7. Januar 2027, noch 10 Tage (offen)"],
    ["jan6", "7. Januar 2027, noch 1 Tag (offen)"],
    ["jan8", "7. Januar 2027 (geschlossen)"],
  ] as const)("%s: carries the second date and the open question", async (day, words) => {
    const { r, body } = await dates(DAYS[day], "wien");
    const row = body.sittings[0];
    expect(row.date).toBe("2027-02-03");
    expect(row.other_published_date!.date_line).toContain(words);
    expect(row.other_published_date!.confirm_line).toMatch(/nicht offiziell geklärt[^\n]*MedUni Wien/);
    // The three lines pass the checker as the model copies them.
    const status = r.factIds.find((id) => id.startsWith("status."))!;
    const lines = [row.deadline_template.closing_line, row.deadline_template.sitting_line, row.other_published_date!.date_line, row.other_published_date!.confirm_line];
    const v = brain.validate(`@@LANG de\n@@BLOCK facts=${row.fact_id},${status}\n${lines.join("\n")}`, await loader.byIds(r.factIds, DAYS[day]), r.factIds);
    expect(v.replaced).toBe(false);
    expect(v.blocks[0].text).toBe(lines.join("\n"));
    expect(v.citations.map((c) => c.source_url).join(" ")).toMatch(/meduniwien.*i-med|i-med.*meduniwien/);
  });

  it("9 February: the May sitting is next, both publishers name the same day: registration is still named, nothing is called open", async () => {
    const { body } = await dates(DAYS.feb9, "wien");
    expect(body.sittings[0].date).toBe("2027-05-04");
    expect(body.sittings[0].other_published_date!.date_line).toContain("Anmeldung laut Terminliste");
    expect(body.sittings[0].other_published_date!.date_line).toContain("17. März 2027");
    expect(body.sittings[0].other_published_date!.confirm_line).toBeUndefined();
  });

  it.each(LANGS)("%s: no sitting is left out silently", async (lang) => {
    for (const now of [DAYS.dec28, new Date("2027-01-20T09:00:00Z")]) {
      const { body } = await dates(now, "wien", {}, lang);
      const rest = (body as unknown as { sittings_not_shown?: string[] }).sittings_not_shown ?? [];
      expect([...body.sittings.map((s) => s.date), ...rest]).toEqual(["2027-02-03", "2027-05-04", "2027-09-22"]);
    }
  });

  it("two sittings in one answer: each gets its own registration day, right after its filing day", async () => {
    const { r, body } = await dates(DAYS.dec28, "wien");
    const [feb, , sep] = body.sittings;
    const facts = await loader.byIds(r.factIds, DAYS.dec28);
    const status = r.factIds.find((id) => id.startsWith("status."))!;
    const v = brain.validate(`@@LANG de\n@@BLOCK facts=${feb.fact_id},${sep.fact_id},${status}\n${feb.deadline_template.closing_line}\n${sep.deadline_template.closing_line}`, facts, r.factIds);
    const lines = appendSecondDate(v, secondDatesFromTools([{ name: "get_dates", result: r as ToolResult }]), facts).blocks[0].text.split("\n");
    expect(lines[1]).toBe(feb.other_published_date!.date_line);
    expect(lines[lines.length - 1]).toBe(sep.other_published_date!.date_line);
  });

  it.each(Object.entries(DAYS).concat([["mar1", new Date("2027-03-01T09:00:00Z")]]))("%s: the open point reaches the model first, whatever has lapsed", async (_day, now) => {
    const { body } = await dates(now, "wien");
    expect(body.unconfirmed![0].fact_id).toBe("stichprobentest.dates.which-deadline-applies");
    expect(body.unconfirmed![0].open_point_de).toMatch(/lassen Sie die Frist dort bestätigen/);
  });

  it("a model that leaves the second date out does not lose it", async () => {
    for (const lang of LANGS) {
      const { r, body } = await dates(DAYS.dec28, "wien", {}, lang);
      const row = body.sittings[0];
      const facts = await loader.byIds(r.factIds, DAYS.dec28);
      const second = secondDatesFromTools([{ name: "get_dates", result: r as ToolResult }]);
      const short = brain.validate(`@@LANG ${lang}\n@@BLOCK facts=${row.fact_id}\n${row.deadline_template.closing_line}\n${row.deadline_template.sitting_line}`, facts, r.factIds);
      const full = appendSecondDate(short, second, facts);
      const text = full.blocks.map((b) => b.text).join("\n");
      expect(text).toContain(row.other_published_date!.date_line);
      expect(text).toContain(row.other_published_date!.confirm_line);
      expect(full.citations.map((c) => c.fact_id)).toContain(row.other_published_date!.fact_id);
      expect(appendSecondDate(full, second, facts)).toEqual(full);
      expect(text).not.toMatch(/[–—]/);
    }
  });

  it("an answer about something else stays as it is", async () => {
    const { r } = await dates(DAYS.dec28, "wien");
    const v = brain.validate("@@LANG de\n@@BLOCK facts=stichprobentest.pass_rule.field-sixty\nEin Fachbereich ist ab 60 Prozent positiv.", await loader.byIds(["stichprobentest.pass_rule.field-sixty"], DAYS.dec28), ["stichprobentest.pass_rule.field-sixty"]);
    expect(appendSecondDate(v, secondDatesFromTools([{ name: "get_dates", result: r as ToolResult }]), await loader.byIds(r.factIds, DAYS.dec28))).toEqual(v);
  });
});

describe("the filing day for February has passed, its registration day has not (live read 28 Dec 2026)", () => {
  const answer = async (now: Date, uni: string, lang: (typeof LANGS)[number], pick: number, question = "", over: Record<string, unknown> = {}) => {
    const { r, body } = await dates(now, uni, over, lang);
    const facts = await loader.byIds(r.factIds, now);
    const row = body.sittings[pick];
    const status = r.factIds.find((id) => id.startsWith("status."))!;
    const v = brain.validate(`@@LANG ${lang}\n@@BLOCK facts=${row.fact_id},${status}\n${row.deadline_template.closing_line}\n${row.deadline_template.sitting_line}`, facts, r.factIds);
    const open = openRegistrationsFromTools([{ name: "get_dates", result: r as ToolResult }]);
    return { v, open, facts, body, out: appendOpenRegistration(v, open, facts, lang, question) };
  };

  it.each(LANGS)("%s: an answer that names only May keeps its first line; February follows for whoever already filed", async (lang) => {
    const { v, open, facts, body, out } = await answer(DAYS.dec28, "wien", lang, 1);
    const feb = body.sittings[0];
    expect(out.blocks).toHaveLength(v.blocks.length + 1);
    expect(out.blocks[0]).toEqual(v.blocks[0]);
    const extra = out.blocks[1];
    expect(extra.text.split("\n")).toEqual([alreadyFiledLine(lang), feb.deadline_template.sitting_line, feb.other_published_date!.date_line, feb.other_published_date!.confirm_line]);
    expect(extra.confirmed_dates).toHaveLength(2);
    for (const d of extra.confirmed_dates!) expect(extra.text).toContain(d);
    expect(extra.text).not.toMatch(/[–—]/);
    expect(out.citations.map((c) => c.fact_id)).toEqual(expect.arrayContaining([feb.fact_id, feb.other_published_date!.fact_id]));
    expect(appendOpenRegistration(out, open, facts, lang, "")).toEqual(out);
  });

  it("7 January still counts, 8 January no longer", async () => {
    expect((await answer(new Date("2027-01-07T09:00:00Z"), "wien", "de", 1)).out.blocks[1].text).toContain("7. Januar 2027");
    const after = await answer(DAYS.jan8, "wien", "de", 1);
    expect(after.open).toEqual([]);
    expect(after.out).toBe(after.v);
  });

  it.each(["Bis wann muss ich mich in Wien anmelden?", "Bis wann muss ich mich für Februar anmelden?", "Ich habe am 10. Dezember eingereicht, bis wann anmelden?"])("added: %s", async (q) => {
    expect((await answer(DAYS.dec28, "wien", "de", 1, q)).out.blocks).toHaveLength(2);
  });

  it.each(["Bis wann muss ich mich für den Stichprobentest im Mai anmelden?", "Wann ist die Frist für den Termin nach Februar?", "What is the deadline for the sitting in September 2027?"])("a later sitting was asked for, nothing is added: %s", async (q) => {
    const a = await answer(DAYS.dec28, "wien", "de", 1, q);
    expect(a.out).toEqual(a.v);
  });

  it("the whole turn delivers it: scripted May answer, real tool, real facts", async () => {
    const { body } = await dates(DAYS.dec28, "wien");
    const [feb, may] = body.sittings;
    const env = makeDeps([
      { text: "", toolUses: [{ id: "a", name: "get_dates", input: { exam_key: "stichprobentest", filing_university: "wien" } }] },
      { text: `@@LANG de\n@@BLOCK facts=${may.fact_id}\n${may.deadline_template.closing_line}\n${may.deadline_template.sitting_line}` },
    ], { grantMicro: 200_000 });
    const deps = { ...env.deps, brain, facts: loader, clock: { now: () => DAYS.dec28 } } as typeof env.deps;
    const input = turnInput();
    const events = await collect(createRunMentorTurn({ alert: () => {} })(deps, { ...input, request: { ...input.request, message: "Bis wann muss ich mich in Wien anmelden?", lang: "de", mode: "facts", filing_university: "wien" } }));
    const final = events.find((e) => e.type === "final") as unknown as { answer_blocks: Array<{ text: string }> };
    expect(final.answer_blocks[0].text).toContain("17. März 2027");
    expect(final.answer_blocks.map((b) => b.text).join("\n")).toContain(feb.other_published_date!.date_line);
  });

  it("before 14 December, for February itself, for a named month and for Innsbruck nothing is added", async () => {
    for (const a of [await answer(new Date("2026-12-10T09:00:00Z"), "wien", "de", 1), await answer(DAYS.dec28, "wien", "de", 0), await answer(DAYS.dec28, "wien", "de", 0, "", { month: "2027-05" }), await answer(DAYS.dec28, "innsbruck", "de", 1)])
      expect(a.out).toEqual(a.v);
  });

  it("the prompt keeps the test place apart from the filing university and names the status that counts", () => {
    expect(MENTOR_CORE_PROMPT).toContain("never write that it is taken where the application was filed");
    expect(MENTOR_CORE_PROMPT).toContain("whose other_published_date.registration_status is open");
  });
});

describe("a learner who filed in Innsbruck", () => {
  it.each([["dec28", "open"], ["jan6", "open"], ["jan8", "closed"]] as const)("%s: registration is %s", async (day, status) => {
    const { body } = await dates(DAYS[day], "innsbruck");
    expect(body.sittings[0]).toMatchObject({ date: "2027-02-03", registration_status: status });
    expect(body.sittings[0].deadline_template.closing_line).toContain("Anmeldung Stichprobentest Innsbruck: bis 7. Januar 2027");
    expect(body.sittings[0].deadline_template.closing_line).toContain(status === "open" ? "(offen)" : "(geschlossen)");
  });
  it("7 January itself is still open", async () => {
    const { body } = await dates(new Date("2027-01-07T22:30:00Z"), "innsbruck");
    expect(body.sittings[0].registration_status).toBe("open");
  });
});

it("a registration row keeps its wording in every language", () => {
  const row = OFFICIAL_SITTINGS.find((s) => s.exam_key === "stichprobentest" && s.deadline_type === "registration")!;
  expect(deadlineTemplate(row, "de", registrationStatus(row, DAYS.dec28))!.closing_line).toBe("**Anmeldung Stichprobentest Innsbruck: bis 7. Januar 2027, noch 10 Tage (offen).**");
  expect(deadlineTemplate(row, "en", registrationStatus(row, DAYS.dec28))!.closing_line).toBe("**Registration Stichprobentest Innsbruck: until January 7, 2027, 10 days left (open).**");
});
