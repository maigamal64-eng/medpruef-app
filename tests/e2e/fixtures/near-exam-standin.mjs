/**
 * Stand-in database for the near-exam walk (a-near-exam-pass-0102): answers the
 * users read of the guard and of /api/near-exam/line for six synthetic learners,
 * nothing else. Loopback only. node tests/e2e/fixtures/near-exam-standin.mjs 5499
 */
import { createServer } from "node:http";

const id = (n) => `00000000-0000-4000-8000-0000000001a${n}`;
const free = { role: "user", tier: "free", tier_expires_at: null, is_banned: false, session_invalidated_at: null, email_status: "valid", language_code: "de", onboarding_completed_at: "2026-01-01T00:00:00Z", referrals_enabled: false, daily_goal: 20, created_at: "2026-01-01T00:00:00Z" };
const USERS = Object.fromEntries([
  { id: id(1), ...free, active_exam: "kmp_innsbruck", exam_date: "2027-02-03" },
  { id: id(2), ...free, active_exam: "pharma", exam_date: "2027-01-18" },
  { id: id(3), ...free, active_exam: "kenntnispruefung", exam_date: "2027-03-10" },
  { id: id(4), ...free, active_exam: "kenntnispruefung", exam_date: "2027-04-27" },
  { id: id(5), ...free, active_exam: "kmp_innsbruck", exam_date: null },
  { id: id(6), ...free, tier: "pro", tier_expires_at: "2027-12-31T00:00:00Z", active_exam: "kmp_innsbruck", exam_date: "2027-02-03" },
].map((u) => [u.id, u]));

createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const user = url.pathname === "/rest/v1/users" ? USERS[(url.searchParams.get("id") ?? "").replace(/^eq\./, "")] : undefined;
  const single = String(req.headers.accept).includes("vnd.pgrst.object");
  res.writeHead(200, { "content-type": "application/json", "content-range": "0-0/1" });
  res.end(JSON.stringify(single ? user ?? null : user ? [user] : []));
}).listen(Number(process.argv[2] ?? 5499), "127.0.0.1");
