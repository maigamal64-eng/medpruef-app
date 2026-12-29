import type { MentorFact, ToolResult, ValidatedAnswer } from "./seam";
import type { MentorAnswerBlock, MentorLang } from "./contract";
import { alreadyFiledLine, longDate } from "./deadline-copy";
import { allowedKeysFromText, askedMonths } from "./validator";

/** One tool-issued deadline template (get_dates sittings[].deadline_template). */
export interface DeadlineLines {
  closing_line: string;
  sitting_line: string;
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

/** Deadline templates from the get_dates results of this turn, in tool order. */
export function deadlineLinesFromTools(results: ReadonlyArray<{ name: string; result: ToolResult }>): DeadlineLines[] {
  const out: DeadlineLines[] = [];
  for (const r of results) {
    if (r.name !== "get_dates" || r.result.isError) continue;
    try {
      const parsed = JSON.parse(r.result.content) as { sittings?: Array<{ deadline_template?: unknown }> };
      for (const s of parsed.sittings ?? []) {
        const t = s?.deadline_template as Partial<DeadlineLines> | null | undefined;
        if (t && typeof t.closing_line === "string" && typeof t.sitting_line === "string") out.push({ closing_line: t.closing_line, sitting_line: t.sitting_line });
      }
    } catch {
      /* a malformed result adds nothing */
    }
  }
  return out;
}

/**
 * Deadline first, enforced in code (eval 12 Oct: RU/UK/TR/FR answers put a prose
 * sentence before the tool's closing line). When exactly one tool-issued closing
 * line survived validation and it is not the first line of the answer, its block
 * moves to the front and the line (with its sitting line right after it) opens
 * that block. Only reorders validated text: nothing is added, changed or removed.
 */
export function hoistDeadlineLine(v: ValidatedAnswer, templates: readonly DeadlineLines[]): ValidatedAnswer {
  if (v.refused || templates.length === 0 || v.blocks.length === 0) return v;
  const found: Array<{ block: number; line: number; t: DeadlineLines }> = [];
  v.blocks.forEach((b, bi) => {
    if (b.replaced) return;
    b.text.split("\n").forEach((line, li) => {
      const t = templates.find((x) => norm(x.closing_line) === norm(line));
      if (t) found.push({ block: bi, line: li, t });
    });
  });
  if (new Set(found.map((f) => norm(f.t.closing_line))).size !== 1 || found.length !== 1) return v;
  const [{ block, line, t }] = found;
  const lines = v.blocks[block].text.split("\n");
  const firstText = lines.findIndex((l) => l.trim().length > 0);
  if (block === 0 && line === firstText) return v;
  const head = [lines[line]];
  const rest = lines.filter((_, i) => i !== line);
  const sittingAt = rest.findIndex((l) => norm(l) === norm(t.sitting_line));
  if (sittingAt >= 0) head.push(rest.splice(sittingAt, 1)[0]);
  const text = [...head, ...rest].join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const moved = { ...v.blocks[block], text };
  return { ...v, blocks: [moved, ...v.blocks.filter((_, i) => i !== block)] };
}

/** The filing university whose own deadline get_dates reported as unpublished in this turn, if any. */
export function deadlineGapUniversity(results: ReadonlyArray<{ name: string; result: ToolResult }>): "wien" | "graz" | "innsbruck" | null {
  return deadlineGap(results)?.university ?? null;
}

/** The deadline gap of this turn: university and exam key. */
export function deadlineGap(results: ReadonlyArray<{ name: string; result: ToolResult }>): { university: "wien" | "graz" | "innsbruck"; exam?: string } | null {
  for (const r of results) {
    if (r.name !== "get_dates" || r.result.isError) continue;
    try {
      const body = JSON.parse(r.result.content) as { deadline_gap_university?: unknown; deadline_gap_exam?: unknown };
      const u = body.deadline_gap_university;
      if (u === "wien" || u === "graz" || u === "innsbruck") return { university: u, ...(typeof body.deadline_gap_exam === "string" ? { exam: body.deadline_gap_exam } : {}) };
    } catch {
      /* a malformed result adds nothing */
    }
  }
  return null;
}

/** A sitting whose filing day differs from the registration day another publisher prints (get_dates other_published_date). */
export interface SecondDate {
  sittingId: string;
  filingDay: string;
  otherId: string;
  otherDay: string;
  date_line: string;
  confirm_line?: string;
}

export function secondDatesFromTools(results: ReadonlyArray<{ name: string; result: ToolResult }>): SecondDate[] {
  const out: SecondDate[] = [];
  for (const r of results) {
    if (r.name !== "get_dates" || r.result.isError) continue;
    try {
      const body = JSON.parse(r.result.content) as { sittings?: Array<{ fact_id?: string; registration_closes?: string; other_published_date?: { fact_id: string; registration_closes: string; date_line: string; confirm_line?: string } }> };
      for (const s of body.sittings ?? []) {
        const o = s.other_published_date;
        if (!o || !s.fact_id || !s.registration_closes || out.some((x) => x.sittingId === s.fact_id)) continue;
        out.push({ sittingId: s.fact_id, filingDay: s.registration_closes, otherId: o.fact_id, otherDay: o.registration_closes, date_line: o.date_line, confirm_line: o.confirm_line });
      }
    } catch {
      /* a malformed result adds nothing */
    }
  }
  return out;
}

/**
 * a-mentor-cut-1228: whoever reads the Vienna filing day also reads the registration day and that it is not settled
 * which one counts, also when the model left it out. Adds only the tool's own lines, right after the filing day.
 */
export function appendSecondDate(v: ValidatedAnswer, seconds: readonly SecondDate[], facts: readonly MentorFact[]): ValidatedAnswer {
  if (v.refused || seconds.length === 0) return v;
  const states = (text: string, iso: string) => allowedKeysFromText(text).has(`d:${iso}`);
  let out = v;
  for (const s of seconds) {
    const at = out.blocks.findIndex((b) => !b.replaced && b.fact_ids.includes(s.sittingId) && states(b.text, s.filingDay));
    if (at < 0) continue;
    const whole = out.blocks.filter((b) => !b.replaced).map((b) => b.text).join("\n");
    // One day for both: the day alone does not say that registration is a step of its own.
    const told = s.filingDay === s.otherDay ? norm(whole).includes(norm(s.date_line)) : states(whole, s.otherDay);
    const add = [...(told ? [] : [s.date_line]), ...(!s.confirm_line || norm(whole).includes(norm(s.confirm_line)) ? [] : [s.confirm_line])];
    if (add.length === 0) continue;
    const block = out.blocks[at];
    // Right after the filing day and its sitting line, so it never reads as the date of another sitting.
    const lines = block.text.split("\n");
    const day = lines.findIndex((l) => states(l, s.filingDay));
    const sitting = s.sittingId.split(".")[2];
    const end = day < 0 ? lines.length : day + (lines[day + 1] !== undefined && states(lines[day + 1], sitting) ? 2 : 1);
    const source = facts.find((f) => f.id === s.otherId);
    const cite = source && !out.citations.some((c) => c.fact_id === source.id)
      ? [{ fact_id: source.id, source_label: source.source_label, source_url: source.source_url, read_on: source.read_on, review_every_days: source.review_every_days }]
      : [];
    out = {
      ...out,
      blocks: out.blocks.map((b, i) => (i === at ? { ...block, text: [...lines.slice(0, end), ...add, ...lines.slice(end)].join("\n"), fact_ids: [...new Set([...block.fact_ids, s.otherId])] } : b)),
      citations: [...out.citations, ...cite],
    };
  }
  return out;
}

/** An earlier sitting whose filing day has passed while the registration day another publisher prints is still ahead. */
export interface OpenRegistration {
  sittingId: string;
  date: string;
  otherId: string;
  otherDay: string;
  /** The tool's own lines: sitting, registration day, open question. */
  lines: string[];
  /** The later sittings in the same tool result. */
  later: Array<{ date: string; filingDay: string }>;
}

export function openRegistrationsFromTools(results: ReadonlyArray<{ name: string; result: ToolResult }>): OpenRegistration[] {
  const out: OpenRegistration[] = [];
  for (const r of results) {
    if (r.name !== "get_dates" || r.result.isError) continue;
    try {
      const body = JSON.parse(r.result.content) as {
        sittings?: Array<{
          fact_id?: string;
          date?: string;
          registration_closes?: string | null;
          registration_status?: string;
          deadline_type?: string;
          deadline_template?: DeadlineLines | null;
          other_published_date?: { fact_id: string; registration_closes: string; registration_status?: string; date_line: string; confirm_line?: string };
        }>;
      };
      const rows = body.sittings ?? [];
      for (const s of rows) {
        const { fact_id: sittingId, date, other_published_date: o, deadline_template: t } = s;
        if (!sittingId || !date || !o || !t || s.deadline_type !== "filing_cutoff" || s.registration_status !== "closed" || o.registration_status !== "open") continue;
        if (out.some((x) => x.sittingId === sittingId)) continue;
        const later = rows.flatMap((x) => (x.date && x.date > date && x.registration_closes ? [{ date: x.date, filingDay: x.registration_closes }] : []));
        if (later.length === 0) continue;
        out.push({ sittingId, date, otherId: o.fact_id, otherDay: o.registration_closes, lines: [t.sitting_line, o.date_line, ...(o.confirm_line ? [o.confirm_line] : [])], later });
      }
    } catch {
      /* a malformed result adds nothing */
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** The learner asked for a later sitting by its month, or for the one after this sitting: this one was not asked for. */
function askedPast(question: string, o: OpenRegistration): boolean {
  const names = (iso: string) => askedMonths(question).some((m) => m.month === iso.slice(5, 7) && (m.year === null || m.year === iso.slice(0, 4)));
  return o.later.some((l) => names(l.date)) || (names(o.date) && /\b(?:after|nach|later|später\w*|spaeter\w*|danach)\b/iu.test(question));
}

/**
 * Live read 28 Dec 2026: asked for the registration deadline after the filing day of 14 December, the mentor named only
 * the May sitting. Whoever had already filed in Vienna could still register for February until 7 January and was not
 * told. The answer stays first as the model wrote it; after it comes a block that says whom it is for.
 */
export function appendOpenRegistration(v: ValidatedAnswer, open: readonly OpenRegistration[], facts: readonly MentorFact[], lang: MentorLang, question: string): ValidatedAnswer {
  if (v.refused || open.length === 0) return v;
  const states = (text: string, iso: string) => allowedKeysFromText(text).has(`d:${iso}`);
  let out = v;
  for (const o of open) {
    const blocks = out.blocks.filter((b) => !b.replaced);
    if (askedPast(question, o) || blocks.some((b) => states(b.text, o.otherDay))) continue;
    const at = out.blocks.findLastIndex((b) => !b.replaced && o.later.some((l) => states(b.text, l.filingDay)));
    if (at < 0) continue;
    const ids = [o.sittingId, o.otherId];
    const cites = ids.flatMap((id) => {
      const f = facts.find((x) => x.id === id);
      return f && !out.citations.some((c) => c.fact_id === id) ? [{ fact_id: f.id, source_label: f.source_label, source_url: f.source_url, read_on: f.read_on, review_every_days: f.review_every_days }] : [];
    });
    const block: MentorAnswerBlock = { text: [alreadyFiledLine(lang), ...o.lines].join("\n"), fact_ids: ids, date_type: "deadline", confirmed_dates: [longDate(o.date, lang), longDate(o.otherDay, lang)] };
    out = { ...out, blocks: [...out.blocks.slice(0, at + 1), block, ...out.blocks.slice(at + 1)], citations: [...out.citations, ...cites] };
  }
  return out;
}
