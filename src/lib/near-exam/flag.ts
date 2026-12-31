/**
 * NEAR_EXAM_LINE_ENABLED (a-near-exam-pass-0102, server, default OFF): the
 * learner's own sitting with the plans up to it on the walls, and the one
 * line after the steps to cancel in Settings. Only the literal "true" turns
 * it on; runtime env, no redeploy. Off: /api/near-exam/line answers
 * { state: "none" } without a session or database read, /api/auth/me reports
 * false so no client asks, and /api/user/subscription carries no extra field.
 * Pure.
 */
type Env = Record<string, string | undefined>;

export function nearExamLineEnabled(env: Env = process.env): boolean {
  return env.NEAR_EXAM_LINE_ENABLED === "true";
}
