import type { MentorFact, ToolResult, ValidatedAnswer } from "./seam";
import { allowedKeysFromText } from "./validator";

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
