import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// a-open-card-resume: a self-grade saved in one session is still there in the next.
// Throwaway PostgreSQL 16 cluster: the two functions come from the repo migrations, the base
// tables and the unique request id index from the a23 fixture (reduced production shapes).
// Never reads a connection URL or production env. Opt-in:
//   npx vitest run --config scripts/sql/track-a/a-open-card-resume/vitest.database.config.ts
const databaseEnabled = process.env.OPEN_CARD_RESUME_DATABASE_TESTS === "1";
const PORT = "55473";
let pgBin = "";
function discoverPgBin() {
  if (process.env.OPEN_CARD_RESUME_PG_BIN) return resolve(process.env.OPEN_CARD_RESUME_PG_BIN);
  for (const dir of ["/opt/homebrew/opt/postgresql@16/bin", "/usr/lib/postgresql/16/bin", ...(process.env.PATH ?? "").split(":")]) {
    if (["initdb", "pg_ctl", "psql"].every((name) => existsSync(join(dir, name)))) return dir;
  }
  throw new Error("PostgreSQL 16 binaries required. Set OPEN_CARD_RESUME_PG_BIN.");
}
const read = (path: string) => readFileSync(resolve(path), "utf8");
const U = "00000000-0000-4000-8000-0000000000f1";
const OTHER = "00000000-0000-4000-8000-0000000000f2";
const req = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;

let cluster = "";
let running = false;
const pgEnv = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("PG"))), LC_ALL: "C", LANG: "C", TZ: "UTC" } as unknown as NodeJS.ProcessEnv;
function binary(name: string, args: string[], input?: string) {
  const result = spawnSync(join(pgBin, name), args, { encoding: "utf8", env: pgEnv, input, timeout: 60_000 });
  if (result.error) throw result.error;
  return result;
}
/** Every call is its own psql process, so its own database connection. */
function sql(text: string) {
  const result = binary("psql", ["-X", "-h", cluster, "-p", PORT, "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-A", "-t", "-q"], text);
  if (result.status !== 0) throw new Error(`Local PostgreSQL proof failed (${result.status}): ${result.stderr}\n${result.stdout}`);
  return result.stdout.trim();
}
const backend = () => sql("SELECT pg_backend_pid();");
const grade = (question: number, known: boolean, n: number, user = U, free = false) =>
  JSON.parse(sql(`SET ROLE service_role; SELECT public.record_quiz_answer('${user}', ${question}, ${known}, '${known ? "self:known" : "self:unknown"}', 1000, ${free}, '${req(n)}');`).split("\n").pop()!) as { saved: boolean; duplicate: boolean };
const unseen = (user = U, extra = "") =>
  sql(`SET ROLE service_role; SELECT question_id FROM public.get_study_question_ids(p_user_id := '${user}', p_mode := 'unseen', p_exam_types := ARRAY['pharma'], p_topics := ARRAY['Pharmakologie'], p_limit := 20${extra});`).split("\n").filter(Boolean).map(Number);
const saved = () => sql(`SELECT question_id || ':' || user_answer || ':' || is_correct FROM public.answer_history WHERE user_id = '${U}' ORDER BY question_id;`).split("\n").filter(Boolean);

describe.skipIf(!databaseEnabled)("a self-grade survives the session on isolated PostgreSQL 16", () => {
  beforeAll(() => {
    pgBin = discoverPgBin();
    expect(binary("initdb", ["--version"]).stdout).toMatch(/PostgreSQL\) 16\./);
    cluster = mkdtempSync(join(tmpdir(), "opencard-pg16-"));
    const dataDir = join(cluster, "data");
    expect(binary("initdb", ["-D", dataDir, "-U", "postgres", "-A", "trust", "--no-locale", "--encoding=UTF8"]).status).toBe(0);
    const started = binary("pg_ctl", ["-D", dataDir, "-l", join(cluster, "server.log"), "-o", `-k ${cluster} -p ${PORT} -h ''`, "-w", "start"]);
    expect(started.status, started.stderr).toBe(0);
    running = true;
    sql(read("scripts/sql/track-a/a23-practice/fixture.sql"));
    // The a23 fixture has only what the answer functions read; add what the study draw reads.
    sql(`ALTER TABLE public.questions ADD COLUMN question text NOT NULL DEFAULT 'Q', ADD COLUMN answer text NOT NULL DEFAULT 'A',
           ADD COLUMN exam_dates text[], ADD COLUMN tags text[] DEFAULT '{}', ADD COLUMN choices jsonb, ADD COLUMN created_at timestamptz DEFAULT now() - interval '100 days';
         CREATE TABLE public.user_events (id bigserial PRIMARY KEY, user_id text, created_at timestamptz DEFAULT now());`);
    sql(read("supabase/migrations/20261014100000_study_rpc_perf.sql"));
    sql(read("supabase/migrations/20261222090000_a23_graded_review.sql"));
    sql(`INSERT INTO public.users (id) VALUES ('${U}'), ('${OTHER}');
         INSERT INTO public.questions (id, topic, exam_type) SELECT g, 'Pharmakologie', 'pharma' FROM generate_series(1, 5) g;`);
  }, 180_000);
  afterAll(() => {
    if (running) binary("pg_ctl", ["-D", join(cluster, "data"), "-m", "immediate", "-w", "stop"]);
    if (cluster) rmSync(cluster, { recursive: true, force: true });
  });

  it("starts with all five cards unseen", () => {
    expect(unseen()).toEqual([1, 2, 3, 4, 5]);
  });

  it("both grades are there on a new connection, and unseen continues with the next card", () => {
    expect(grade(1, true, 1)).toMatchObject({ saved: true, duplicate: false });
    expect(grade(2, false, 2)).toMatchObject({ saved: true, duplicate: false });
    expect(backend()).not.toBe(backend());
    expect(saved()).toEqual(["1:self:known:true", "2:self:unknown:false"]);
    expect(unseen()).toEqual([3, 4, 5]);
    expect(unseen(OTHER)).toEqual([1, 2, 3, 4, 5]);
  });

  it("the same request id sent twice leaves one row", () => {
    const totals = () => sql(`SELECT total_questions_answered || ':' || total_xp FROM public.user_gamification WHERE user_id = '${U}';`);
    const before = totals();
    expect(before).toMatch(/^2:/);
    expect(grade(1, true, 1)).toMatchObject({ saved: true, duplicate: true });
    expect(sql(`SELECT count(*) FROM public.answer_history WHERE user_id = '${U}' AND client_request_id = '${req(1)}';`)).toBe("1");
    expect(saved()).toHaveLength(2);
    expect(totals()).toBe(before);
  });

  it("holds for a free learner, whose draw is limited to the free set", () => {
    expect(grade(1, false, 3, OTHER, true)).toMatchObject({ saved: true, duplicate: false });
    expect(unseen(OTHER, ", p_allowed_ids := ARRAY[1,2,3]")).toEqual([2, 3]);
  });

  it("still holds after the database restarts", () => {
    const restarted = binary("pg_ctl", ["-D", join(cluster, "data"), "-l", join(cluster, "server.log"), "-m", "fast", "-w", "restart"]);
    expect(restarted.status, restarted.stderr).toBe(0);
    expect(saved()).toEqual(["1:self:known:true", "2:self:unknown:false"]);
    expect(unseen()).toEqual([3, 4, 5]);
  });

  it("holds for the newest study draw too, with the fresh mix off and on", () => {
    sql(read("supabase/migrations/20270123090000_unseen_fresh_mix.sql"));
    expect(unseen()).toEqual([3, 4, 5]);
    sql("UPDATE public.questions SET created_at = now() - interval '2 days';");
    expect(unseen(U, ", p_fresh_mix := true").sort()).toEqual([3, 4, 5]);
  });
});
