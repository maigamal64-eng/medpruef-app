/**
 * Round-end mistake review (a-round-end-review-1208): the pure rule.
 *
 * After a round with at least one miss, the round-end card leads with a link to
 * the mistakes page and "Start new quiz" steps back to secondary. A round with
 * no miss, or with nothing graded, keeps today's card. Behind
 * NEXT_PUBLIC_ROUND_END_REVIEW (build time, default OFF, only the literal "true").
 */

export function roundEndReviewEnabled(env?: Record<string, string | undefined>): boolean {
  if (env) return env.NEXT_PUBLIC_ROUND_END_REVIEW === "true";
  return process.env.NEXT_PUBLIC_ROUND_END_REVIEW === "true";
}

/** `graded` is the number of graded attempts in the round, `correct` how many were right. */
export function showRoundEndReview(opts: { enabled: boolean; graded: number; correct: number }): boolean {
  const { enabled, graded, correct } = opts;
  return enabled && graded > 0 && graded > correct;
}

/** The mistakes page link: the bank, plus the topic only when exactly one is selected. */
export function mistakesHref(examSource: string, topics: readonly string[]): string {
  return `/mistakes?examSource=${encodeURIComponent(examSource)}${topics.length === 1 ? `&topic=${encodeURIComponent(topics[0])}` : ""}`;
}
