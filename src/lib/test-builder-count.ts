/**
 * How many questions the test builder may promise. The only count it has is the active questions of the chosen
 * subjects. That is exact for "all questions" without an exam year; every other filter leaves fewer, unknown to
 * the browser, so the number becomes an upper limit and the "available" line is not shown.
 */
export type TestBuilderPool = { targetCount: number; subjectTotal: number; filter: string; examYear: string; bookmarkCount: number };

export function testBuilderCount(pool: TestBuilderPool): { count: number; exact: boolean; available: number | null } {
  const exact = pool.filter === "all" && pool.examYear === "";
  const caps = [pool.targetCount];
  if (pool.subjectTotal > 0) caps.push(pool.subjectTotal);
  if (pool.filter === "flagged") caps.push(pool.bookmarkCount);
  return { count: Math.min(...caps), exact, available: exact && pool.subjectTotal > 0 ? pool.subjectTotal : null };
}
