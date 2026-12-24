/** The /api/questions request for the next question of a quiz round. Pure. */
import type { QuizConfig } from "@/components/QuizSetup";

export function buildQueryParams(config: QuizConfig, userId: string, excludeIds?: number[], practiceMode?: string): URLSearchParams {
  const p = new URLSearchParams({ limit: "1", examSource: config.examSource });
  if (userId) p.set("userId", userId);
  if (config.topics.length === 1) p.set("topic", config.topics[0]);
  else if (config.topics.length > 1) p.set("topics", config.topics.join(","));
  if (config.tags.length > 0) p.set("tags", config.tags.join(","));
  if (config.examDateFrom) p.set("examDateFrom", config.examDateFrom);
  if (config.examDateTo) p.set("examDateTo", config.examDateTo);
  if (excludeIds && excludeIds.length > 0) {
    p.set("excludeIds", excludeIds.join(","));
  }

  // Phase C filter: builder-set filter takes precedence over URL practiceMode.
  // Mapping: all=default, unused→practiceMode=unseen, incorrect→practiceMode=wrong,
  // flagged→pass bookmark ids as the ids param (no practiceMode change).
  if (config.filter && config.filter !== "all") {
    if (config.filter === "unused") {
      p.set("practiceMode", "unseen");
    } else if (config.filter === "incorrect") {
      p.set("practiceMode", "wrong");
    } else if (config.filter === "flagged" && config.flaggedIds && config.flaggedIds.length > 0) {
      // Serve only flagged IDs, minus already-seen ones in this session.
      const unseenFlagged = config.flaggedIds.filter(
        (id) => !(excludeIds ?? []).includes(id)
      );
      if (unseenFlagged.length > 0) {
        p.set("ids", unseenFlagged.join(","));
        // A round shorter than the saved list draws from all of it, so the next
        // round does not start with the same questions.
        if (config.flaggedIds.length > config.targetCount) p.set("draw", "random");
        // Clear the practiceMode param if set to avoid conflicting server logic.
        p.delete("practiceMode");
      }
      // If all flagged Qs are already seen, the `ids` param stays unset and the
      // quiz runner will naturally return null (no more questions in the pool).
    }
  } else if (config.filter !== "all" && practiceMode && practiceMode !== "all") {
    // Fallback to URL-level practiceMode for non-builder paths.
    p.set("practiceMode", practiceMode);
  }

  // Phase C: exam-year tag filter (YYYY, expands to all 12 months server-side).
  if (config.examYear) p.set("examYear", config.examYear);

  // UX-PRA-55: every mistakes round practises open mistakes, oldest miss first.
  // Without `open` the server answers with all questions ever missed by id, so
  // each new round would start with the same ones, corrected or not.
  if (p.get("practiceMode") === "wrong") p.set("open", "1");

  return p;
}
