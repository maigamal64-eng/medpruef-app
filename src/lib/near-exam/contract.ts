/**
 * What GET /api/near-exam/line answers and what the walls log about it
 * (a-near-exam-pass-0102). Client safe: no calendar, no prices.
 */
import type { PaywallGateKind } from "@/lib/paywall-copy";

/** The two walls that carry the line. */
export type NearExamGate = Extract<PaywallGateKind, "qbank_limit" | "mock_exam">;
export const NEAR_EXAM_GATES: readonly NearExamGate[] = ["qbank_limit", "mock_exam"];
export const isNearExamGate = (gate: unknown): gate is NearExamGate => (NEAR_EXAM_GATES as readonly unknown[]).includes(gate);

export const NEAR_EXAM_KINDS = ["near_pass", "fit", "ask"] as const;
export type NearExamKind = (typeof NEAR_EXAM_KINDS)[number];
/** Never the number of days itself: with the bank it would name the sitting. */
export const NEAR_EXAM_DAYS = ["1-30", "31-60", "61-90", "90+", "none"] as const;
export type NearExamDays = (typeof NEAR_EXAM_DAYS)[number];
export const NEAR_EXAM_SURFACES = ["quiz_sheet", "flashcards_sheet", "wall_card", "home_card", "mock_gate", "mock_sheet"] as const;
export type NearExamSurface = (typeof NEAR_EXAM_SURFACES)[number];

export type NearExamLine =
  | { state: "none" }
  | { state: "sitting" | "ask"; kind: NearExamKind; days: NearExamDays; lines: string[]; cta: { label: string; href: string } };

export const NEAR_EXAM_NONE: NearExamLine = { state: "none" };

export function daysBucket(days: number): NearExamDays {
  if (days <= 30) return "1-30";
  if (days <= 60) return "31-60";
  return days <= 90 ? "61-90" : "90+";
}

/** Parse of the route body on the client; anything unexpected reads as "none". */
export function parseNearExamLine(body: unknown): NearExamLine {
  if (!body || typeof body !== "object") return NEAR_EXAM_NONE;
  const b = body as Record<string, unknown>;
  const kind = NEAR_EXAM_KINDS.find((k) => k === b.kind);
  const days = NEAR_EXAM_DAYS.find((d) => d === b.days);
  if ((b.state !== "sitting" && b.state !== "ask") || !kind || !days || (b.state === "ask") !== (kind === "ask")) return NEAR_EXAM_NONE;
  const lines = Array.isArray(b.lines) ? b.lines.filter((l): l is string => typeof l === "string" && l.length > 0) : [];
  const cta = b.cta as { label?: unknown; href?: unknown } | undefined;
  if (lines.length === 0 || typeof cta?.label !== "string" || !cta.label || typeof cta.href !== "string" || !/^\/(?![\/\\])/.test(cta.href)) return NEAR_EXAM_NONE;
  return { state: b.state, kind, days, lines, cta: { label: cta.label, href: cta.href } };
}

/** The property a plans click gains while a line shows; nothing otherwise, so the event keeps its shape. */
export function nearExamClickLine(line: NearExamLine | undefined): { line?: NearExamKind } {
  return line && line.state !== "none" ? { line: line.kind } : {};
}

/** near_exam_line_shown: surface, bucket and kind, never a date or a price. */
export function nearExamShown(line: NearExamLine, surface: NearExamSurface): { surface: NearExamSurface; days: NearExamDays; kind: NearExamKind } | null {
  return line.state === "none" ? null : { surface, days: line.days, kind: line.kind };
}
