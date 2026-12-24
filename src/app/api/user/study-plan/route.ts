import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { requireUser, isPaidAccess } from "@/lib/auth-guard";
import { generateStudyPlan, unseenTotal, type TopicProgress } from "@/lib/studyPlan";
import { buildRollingStudyPlan } from "@/lib/study-p0";
import { EXAM_SOURCE_IDS, DEFAULT_EXAM_SOURCE } from "@/lib/topics";
import { getTopicCountsCached } from "@/lib/free-tier";
import { dueBefore } from "@/lib/due-rows-server";
import { simulationPresetFor, studyPlanTarget } from "@/lib/study-plan-target";
import { answersToday, viennaDay } from "@/lib/home-study-core";
import { isDbUnavailable } from "@/lib/db-unavailable";
import { dbUnavailableResponse, withDbUnavailable } from "@/lib/db-unavailable-route";
import { cramPartPlanEnabled } from "@/lib/cram-part-plan/flag";
import { cramDaysBucket, filterPartTopics, latestPartRun, partBlueprintWeights, resolveCramPart, type PartRunSummary } from "@/lib/cram-part-plan";
import { loadPartRuns } from "@/lib/cram-part-plan/server";
import { kafLive } from "@/lib/journey/view";
import { daysBetween } from "@/lib/master-learning/plan-target";
import { captureServerError } from "@/lib/sentry-capture";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * GET /api/user/study-plan
 *
 * Returns a generated study plan (Lernplan) for the authenticated user
 * based on:
 *   - users.exam_date      — target exam date
 *   - users.daily_goal     — daily question target
 *   - users.active_exam    — which exam's topic pool to build against
 *   - answer_history       — per-topic distinct answered/correct questions
 *   - user_topic_strength  — per-topic accuracy over all attempts
 *   - questions (per topic) — total questions available per topic
 *
 * a25 (LX-01-R, pick-plan-target A): without an exam date the plan targets
 * the next official sitting of the active bank, labelled provisional, and
 * users.exam_date is never written here. With a past date (LX-03-R) the plan
 * also targets the next sitting and the response carries `expired` plus up to
 * three `nextSittings` for a one-tap switch. The open-ended rolling plan
 * stays available for learners who chose "no date yet" (UX-STU-16).
 *
 * Query: `focus=weak` limits the plan to weak topics (LX-02 "Auf schwache
 * Themen eingrenzen"); ignored when there are none.
 *
 * Auth: requireUser — userId comes from the session header, not the body.
 */
async function handleGET(req: NextRequest) {
  const guard = await requireUser(req);
  if ("error" in guard) return guard.error;
  const userId = guard.userId;

  try {
    const sb = getServiceClient();

    // 1) Load the user row to pick up exam_date, daily_goal, active_exam
    const { data: userRow, error: userErr } = await sb
      .from("users")
      .select("exam_date, daily_goal, active_exam")
      .eq("id", userId)
      .maybeSingle();

    if (userErr) {
      console.error("[study-plan GET] user lookup error:", userErr);
      return NextResponse.json(
        { error: "Failed to load user" },
        { status: 500 }
      );
    }

    if (!userRow) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }


    const dailyGoal =
      typeof userRow.daily_goal === "number" && userRow.daily_goal > 0
        ? userRow.daily_goal
        : 20;

    const activeExam =
      typeof userRow.active_exam === "string" &&
      (EXAM_SOURCE_IDS as string[]).includes(userRow.active_exam)
        ? userRow.active_exam
        : DEFAULT_EXAM_SOURCE;

    // 2) Per-topic totals: the shared 1 h per-instance get_topic_counts cache
    // (a-stability). An error only when the read fails and nothing is cached.
    const { data: topicCounts, error: topicErr } = await getTopicCountsCached(sb, activeExam);

    // a-db-timeouts (ERR-05): the plan is built from the bank totals, so a
    // failed or empty read is a typed error, never a 200 with a partial plan.
    if (topicErr) {
      console.error("[study-plan GET] topic counts error:", topicErr);
      if (isDbUnavailable(topicErr)) return dbUnavailableResponse();
      return NextResponse.json(
        { error: "Failed to load topic counts", code: "TOPIC_COUNTS_FAILED" },
        { status: 500 }
      );
    }
    if (!topicCounts || topicCounts.length === 0) {
      console.error("[study-plan GET] topic counts empty for", activeExam);
      return NextResponse.json(
        { error: "Failed to load topic counts", code: "TOPIC_COUNTS_EMPTY" },
        { status: 500 }
      );
    }

    // 3) Per-topic progress for this user, scoped to the active exam.
    //
    // How many questions were seen comes from the distinct-question counts
    // /api/user/topic-progress shows on Home and the progress page.
    // `user_topic_strength` counts every attempt, so it only gives the
    // accuracy: read as "seen", repeating 20 questions five times would
    // close a topic of 100.
    const { data: progressRows, error: progressErr } = await sb.rpc("get_user_topic_progress", {
      p_user_id: userId,
      p_exam_type: activeExam,
    });
    if (progressErr) {
      console.error("[study-plan GET] topic progress error:", progressErr);
      return NextResponse.json({ error: "Failed to load progress" }, { status: 500 });
    }
    const { data: strengthRows, error: strengthErr } = await sb
      .from("user_topic_strength")
      .select("topic, answered, correct")
      .eq("user_id", userId)
      .eq("exam_type", activeExam);

    if (strengthErr) {
      console.error("[study-plan GET] topic strength error:", strengthErr);
      // Fall through to the accuracy of the distinct counts below.
    }

    type TopicRow = { topic: string; answered: number; correct: number };
    const byTopic = (rows: unknown) => new Map(((rows ?? []) as TopicRow[]).map((row) => [row.topic, row]));
    const seen = byTopic(progressRows);
    const attempts = byTopic(strengthRows);

    const availableTopics: TopicProgress[] = (
      (topicCounts || []) as { topic: string; count: number }[]
    ).map(tc => {
      const answered = Number(seen.get(tc.topic)?.answered) || 0;
      const correct = Number(seen.get(tc.topic)?.correct) || 0;
      const attempted = Number(attempts.get(tc.topic)?.answered) || 0;
      const ratio = attempted > 0
        ? (Number(attempts.get(tc.topic)?.correct) || 0) / attempted
        : answered > 0 ? correct / answered : 0;
      return {
        topic: tc.topic,
        total: Number(tc.count) || 0,
        answered,
        correct,
        accuracy: answered > 0 ? Math.round(ratio * 100) : 0,
      };
    });

    const examDate = typeof userRow.exam_date === "string" && /^\d{4}-\d{2}-\d{2}/.test(userRow.exam_date)
      ? userRow.exam_date.slice(0, 10)
      : null;
    // One calendar for the whole response: the learner's Vienna day. The pure
    // modules count UTC days, so they get noon UTC of that Vienna day.
    const now = new Date();
    const todayISO = viennaDay(now);
    const planNow = new Date(`${todayISO}T12:00:00Z`);
    const target = studyPlanTarget(activeExam, examDate, planNow);

    // Answers today (Vienna day) from the server counters, so the plan never
    // shows yesterday's total after midnight or on another device (UX-STU-19).
    const { data: gam } = await sb
      .from("user_gamification")
      .select("daily_questions_today, daily_reset_date")
      .eq("user_id", userId)
      .maybeSingle();
    const answeredToday = gam ? answersToday(gam.daily_questions_today, gam.daily_reset_date, todayISO) : null;

    // a-cram-part-plan (CRAM_PART_PLAN_ENABLED, default off): an own future
    // date that names exactly one SIP4a or SIP5a row limits the plan to that
    // part, weighted by the part preset's practice blueprint, with timed part
    // runs and drill days. Same-date or window_unconfirmed rows keep today's
    // plan. Flag off: nothing below changes.
    const cramOn = cramPartPlanEnabled();
    const cram = cramOn && examDate && !target.expired ? resolveCramPart({ examDate, activeExam }, now) : null;
    const poolTopics = cram ? filterPartTopics(availableTopics, cram.part) : availableTopics;

    const weakOnlyAsked = req.nextUrl.searchParams.get("focus") === "weak";
    const weakTopics = poolTopics.filter(t => t.answered > 0 && t.accuracy < 60);
    const focusWeak = weakOnlyAsked && weakTopics.length > 0;
    const planTopics = focusWeak ? weakTopics : poolTopics;

    // Part runs are Pro (mock exams): only paid callers (the reverse trial
    // included) get drill days, so no free account is pointed at a run.
    let partRuns: PartRunSummary[] = [];
    if (cram && isPaidAccess(guard)) {
      try {
        partRuns = await loadPartRuns(sb, userId, now, { presetIds: [cram.presetId] });
      } catch (err) {
        // The plan goes on without drill data; a stalled database still answers 503 above.
        if (isDbUnavailable(err)) return dbUnavailableResponse();
        captureServerError(err, { route: "/api/user/study-plan", phase: "part_runs" });
      }
    }

    const plan = generateStudyPlan({
      examDate: new Date(`${target.targetDate}T00:00:00Z`),
      dailyQuestionGoal: dailyGoal,
      availableTopics: planTopics,
      now: planNow,
      simulationPresetId: simulationPresetFor(activeExam, cram ? cram.part : "all"),
      lightDays: true,
      ...(cram
        ? {
            topicWeights: partBlueprintWeights(cram.part),
            cramSimulations: true,
            ...(isPaidAccess(guard) ? { drill: { presetId: cram.presetId, runs: partRuns } } : {}),
          }
        : {}),
    });
    const latest = cram ? latestPartRun(partRuns.filter(r => r.presetId === cram.presetId)) : null;

    let rollingPlan: ReturnType<typeof buildRollingStudyPlan> | undefined;
    if (!examDate) {
      const { count: dueReviews, error: dueErr } = await sb
        .from("user_question_progress")
        .select("question_id, questions!inner(exam_type, is_active)", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("questions.exam_type", activeExam)
        .eq("questions.is_active", true)
        .lt("next_review_at", dueBefore(now));
      if (dueErr) return NextResponse.json({ error: "Failed to load due reviews" }, { status: 500 });
      rollingPlan = buildRollingStudyPlan(availableTopics, dueReviews ?? 0);
    }

    return NextResponse.json({
      plan,
      hasExamDate: !!examDate,
      examDate,
      targetDate: target.targetDate,
      provisional: target.provisional,
      targetSource: target.source,
      expired: target.expired,
      nextSittings: target.nextSittings,
      dailyGoal,
      activeExam,
      todayISO,
      // Totals of the planned pool, so "reach X of Y" never mixes a weak-only plan with the whole bank.
      unseenTotal: unseenTotal(planTopics),
      bankTotal: planTopics.reduce((sum, t) => sum + t.total, 0),
      answeredToday,
      focus: focusWeak ? "weak" : "all",
      weakAvailable: weakTopics.length > 0,
      ...(rollingPlan ? { rollingPlan } : {}),
      ...(cramOn
        ? {
            cram: cram
              ? {
                  part: cram.part,
                  presetId: cram.presetId,
                  examKey: cram.examKey,
                  date: cram.date,
                  days: cramDaysBucket(daysBetween(todayISO, cram.date)),
                  kaf: kafLive() && cram.part === "sip4",
                  latestRun: latest ? { day: latest.day, weak: latest.weak.map(w => w.topic) } : null,
                }
              : { part: "all", days: cramDaysBucket(Math.max(0, daysBetween(todayISO, target.targetDate))) },
          }
        : {}),
    });
  } catch (err) {
    console.error("[study-plan GET]", err);
    return NextResponse.json({ error: "Internal error" }, { status: 500 });
  }
}

export const GET = withDbUnavailable(handleGET);
