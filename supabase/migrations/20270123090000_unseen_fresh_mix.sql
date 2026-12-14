-- 20270123090000_unseen_fresh_mix.sql  (a-unseen-mix-build-1214, written 2026-12-14)
--
-- STATUS: NOT APPLIED. Applied only in a reviewed night (02:00 to 05:45 Cairo) by track-A;
-- see the handover night-section.md. Spec: reports/backlog-out/a-unseen-order-spec-1208/SPEC.md.
--
-- What it does: the all-topic "Neue Fragen" draw mixes about 30 percent rows created in
-- the last 30 days (random) into the usual ascending-id unseen order, so new batches
-- reach learners in their first sessions. The mix runs only for p_mode 'unseen',
-- p_fresh_mix true, no allow list (free tier unchanged) and p_offset 0. wrong and
-- review modes and every other call take the previous query byte for byte.
--
-- Safe two-step: the new trailing argument defaults to false, so applying this file
-- changes nothing visible; the route turns the mix on only behind
-- UNSEEN_FRESH_MIX_ENABLED (the route omits the argument while the flag is off, so a
-- route deployed before this file still works).
--
-- Signature: a new argument is a new signature. The 13-argument function is dropped
-- and the 14-argument one created in the same transaction (never two overloads: PostgREST
-- resolves them ambiguously). ACL restated: service_role only.
--
-- Body of the wrong and review branches and of the non-mix unseen query: the 13-argument
-- function of 20261014100000_study_rpc_perf.sql. The night checks that prod holds
-- exactly that body (md5 of pg_get_functiondef) before this runs; if prod differs, stop.
--
-- Index: plain CREATE INDEX (the runner wraps a transaction); SHARE lock on questions
-- while it builds (about 12k rows, seconds). lock_timeout 3s so question edits wait at most that.
--
-- Rollback: scripts/sql/track-a/a-unseen-mix/down.sql. Soft rollback: unset the route flag.

SET lock_timeout = '3s';

CREATE INDEX IF NOT EXISTS questions_created_at_idx
  ON public.questions USING btree (created_at DESC);

COMMENT ON INDEX public.questions_created_at_idx IS
  'a-unseen-mix-build-1214: range read of rows created in the last 30 days for the fresh part of the unseen draw.';

DROP FUNCTION IF EXISTS public.get_study_question_ids(uuid, text, text[], text[], text[], text[], text[], text, boolean, integer[], integer[], integer, integer);
DROP FUNCTION IF EXISTS public.get_study_question_ids(uuid, text, text[], text[], text[], text[], text[], text, boolean, integer[], integer[], integer, integer, boolean);

CREATE FUNCTION public.get_study_question_ids(p_user_id uuid, p_mode text, p_exam_types text[], p_topics text[] DEFAULT NULL::text[], p_tags text[] DEFAULT NULL::text[], p_exam_dates text[] DEFAULT NULL::text[], p_exam_year text[] DEFAULT NULL::text[], p_search text DEFAULT NULL::text, p_mcq_only boolean DEFAULT false, p_exclude_ids integer[] DEFAULT NULL::integer[], p_allowed_ids integer[] DEFAULT NULL::integer[], p_limit integer DEFAULT 20, p_offset integer DEFAULT 0, p_fresh_mix boolean DEFAULT false)
 RETURNS TABLE(question_id integer)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
DECLARE
  -- One exam type (every learner request today): repeat it as a plain
  -- equality so the planner can read (exam_type, is_active, id) in id
  -- order instead of walking questions_pkey. NULL for 0 or 2+ types,
  -- which keeps the previous behaviour.
  v_single_exam text := CASE WHEN cardinality(p_exam_types) = 1 THEN p_exam_types[1] END;
  v_limit integer := greatest(1, least(coalesce(p_limit, 20), 200));
  v_fresh_n integer;
BEGIN
  -- Fresh mix (a-unseen-mix-build-1214, SPEC a-unseen-order-spec-1208): only for an
  -- unseen draw from the first page with no allow list. Everything else, and the
  -- mix with p_fresh_mix false (the default), runs the unchanged query below.
  IF p_mode = 'unseen' AND coalesce(p_fresh_mix, false)
     AND (p_allowed_ids IS NULL OR cardinality(p_allowed_ids) = 0)
     AND coalesce(p_offset, 0) = 0 THEN
    -- Share 0.30 with probabilistic rounding (a one-question draw is fresh 30 percent of the time).
    v_fresh_n := floor(v_limit * 0.30 + random())::integer;
    RETURN QUERY
    WITH fresh AS (
      SELECT q.id AS qid
      FROM questions q
      WHERE q.is_active = true
        AND q.created_at >= now() - interval '30 days'
        AND q.exam_type = ANY(p_exam_types)
        AND (v_single_exam IS NULL OR q.exam_type = v_single_exam)
        AND (p_topics IS NULL OR cardinality(p_topics) = 0 OR q.topic = ANY(p_topics))
        AND (p_tags IS NULL OR cardinality(p_tags) = 0 OR q.tags @> p_tags)
        AND (p_exam_dates IS NULL OR cardinality(p_exam_dates) = 0 OR q.exam_dates && p_exam_dates)
        AND (p_exam_year IS NULL OR cardinality(p_exam_year) = 0 OR q.exam_dates && p_exam_year)
        AND (p_search IS NULL OR p_search = '' OR q.question ILIKE ('%' || replace(replace(p_search, '%', ' '), ',', ' ') || '%') OR q.answer ILIKE ('%' || replace(replace(p_search, '%', ' '), ',', ' ') || '%'))
        AND (NOT p_mcq_only OR q.choices IS NOT NULL)
        AND (p_exclude_ids IS NULL OR cardinality(p_exclude_ids) = 0 OR NOT (q.id = ANY(p_exclude_ids)))
        AND (p_allowed_ids IS NULL OR cardinality(p_allowed_ids) = 0 OR q.id = ANY(p_allowed_ids))
        AND NOT EXISTS (SELECT 1 FROM answer_history ah WHERE ah.user_id = p_user_id AND ah.question_id = q.id)
      ORDER BY random()
      LIMIT v_fresh_n
    ),
    fresh_ranked AS (
      SELECT f.qid, (row_number() OVER (ORDER BY random()) - 0.5) / count(*) OVER () AS pos FROM fresh f
    ),
    rest AS (
      SELECT q.id AS qid
      FROM questions q
      WHERE q.is_active = true
        AND q.exam_type = ANY(p_exam_types)
        AND (v_single_exam IS NULL OR q.exam_type = v_single_exam)
        AND (p_topics IS NULL OR cardinality(p_topics) = 0 OR q.topic = ANY(p_topics))
        AND (p_tags IS NULL OR cardinality(p_tags) = 0 OR q.tags @> p_tags)
        AND (p_exam_dates IS NULL OR cardinality(p_exam_dates) = 0 OR q.exam_dates && p_exam_dates)
        AND (p_exam_year IS NULL OR cardinality(p_exam_year) = 0 OR q.exam_dates && p_exam_year)
        AND (p_search IS NULL OR p_search = '' OR q.question ILIKE ('%' || replace(replace(p_search, '%', ' '), ',', ' ') || '%') OR q.answer ILIKE ('%' || replace(replace(p_search, '%', ' '), ',', ' ') || '%'))
        AND (NOT p_mcq_only OR q.choices IS NOT NULL)
        AND (p_exclude_ids IS NULL OR cardinality(p_exclude_ids) = 0 OR NOT (q.id = ANY(p_exclude_ids)))
        AND (p_allowed_ids IS NULL OR cardinality(p_allowed_ids) = 0 OR q.id = ANY(p_allowed_ids))
        AND NOT EXISTS (SELECT 1 FROM answer_history ah WHERE ah.user_id = p_user_id AND ah.question_id = q.id)
        AND NOT EXISTS (SELECT 1 FROM fresh f WHERE f.qid = q.id)
      ORDER BY q.id ASC
      LIMIT v_limit - (SELECT count(*) FROM fresh)
    ),
    rest_ranked AS (
      SELECT r.qid, (row_number() OVER (ORDER BY r.qid) - 0.5) / count(*) OVER () AS pos FROM rest r
    )
    SELECT u.qid
    FROM (SELECT qid, pos FROM fresh_ranked UNION ALL SELECT qid, pos FROM rest_ranked) u
    ORDER BY u.pos, random();
  ELSIF p_mode = 'unseen' THEN
    RETURN QUERY SELECT q.id
  FROM questions q
  WHERE q.is_active = true
    AND q.exam_type = ANY(p_exam_types)
    AND (v_single_exam IS NULL OR q.exam_type = v_single_exam)
    AND (p_topics IS NULL OR cardinality(p_topics) = 0 OR q.topic = ANY(p_topics))
    AND (p_tags IS NULL OR cardinality(p_tags) = 0 OR q.tags @> p_tags)
    AND (p_exam_dates IS NULL OR cardinality(p_exam_dates) = 0 OR q.exam_dates && p_exam_dates)
    AND (p_exam_year IS NULL OR cardinality(p_exam_year) = 0 OR q.exam_dates && p_exam_year)
    AND (p_search IS NULL OR p_search = '' OR q.question ILIKE ('%' || replace(replace(p_search, '%', ' '), ',', ' ') || '%') OR q.answer ILIKE ('%' || replace(replace(p_search, '%', ' '), ',', ' ') || '%'))
    AND (NOT p_mcq_only OR q.choices IS NOT NULL)
    AND (p_exclude_ids IS NULL OR cardinality(p_exclude_ids) = 0 OR NOT (q.id = ANY(p_exclude_ids)))
    AND (p_allowed_ids IS NULL OR cardinality(p_allowed_ids) = 0 OR q.id = ANY(p_allowed_ids))
    AND NOT EXISTS (SELECT 1 FROM answer_history ah WHERE ah.user_id = p_user_id AND ah.question_id = q.id)
  ORDER BY q.id ASC
  LIMIT greatest(1, least(coalesce(p_limit, 20), 200))
  OFFSET greatest(0, coalesce(p_offset, 0));
  ELSIF p_mode = 'wrong' THEN
    RETURN QUERY SELECT q.id
  FROM questions q
  WHERE q.is_active = true
    AND q.exam_type = ANY(p_exam_types)
    AND (v_single_exam IS NULL OR q.exam_type = v_single_exam)
    AND (p_topics IS NULL OR cardinality(p_topics) = 0 OR q.topic = ANY(p_topics))
    AND (p_tags IS NULL OR cardinality(p_tags) = 0 OR q.tags @> p_tags)
    AND (p_exam_dates IS NULL OR cardinality(p_exam_dates) = 0 OR q.exam_dates && p_exam_dates)
    AND (p_exam_year IS NULL OR cardinality(p_exam_year) = 0 OR q.exam_dates && p_exam_year)
    AND (p_search IS NULL OR p_search = '' OR q.question ILIKE ('%' || replace(replace(p_search, '%', ' '), ',', ' ') || '%') OR q.answer ILIKE ('%' || replace(replace(p_search, '%', ' '), ',', ' ') || '%'))
    AND (NOT p_mcq_only OR q.choices IS NOT NULL)
    AND (p_exclude_ids IS NULL OR cardinality(p_exclude_ids) = 0 OR NOT (q.id = ANY(p_exclude_ids)))
    AND (p_allowed_ids IS NULL OR cardinality(p_allowed_ids) = 0 OR q.id = ANY(p_allowed_ids))
    AND EXISTS (SELECT 1 FROM answer_history ah WHERE ah.user_id = p_user_id AND ah.question_id = q.id AND NOT ah.is_correct)
  ORDER BY q.id ASC
  LIMIT greatest(1, least(coalesce(p_limit, 20), 200))
  OFFSET greatest(0, coalesce(p_offset, 0));
  ELSIF p_mode = 'review' THEN
    RETURN QUERY SELECT q.id
  FROM questions q
  WHERE q.is_active = true
    AND q.exam_type = ANY(p_exam_types)
    AND (v_single_exam IS NULL OR q.exam_type = v_single_exam)
    AND (p_topics IS NULL OR cardinality(p_topics) = 0 OR q.topic = ANY(p_topics))
    AND (p_tags IS NULL OR cardinality(p_tags) = 0 OR q.tags @> p_tags)
    AND (p_exam_dates IS NULL OR cardinality(p_exam_dates) = 0 OR q.exam_dates && p_exam_dates)
    AND (p_exam_year IS NULL OR cardinality(p_exam_year) = 0 OR q.exam_dates && p_exam_year)
    AND (p_search IS NULL OR p_search = '' OR q.question ILIKE ('%' || replace(replace(p_search, '%', ' '), ',', ' ') || '%') OR q.answer ILIKE ('%' || replace(replace(p_search, '%', ' '), ',', ' ') || '%'))
    AND (NOT p_mcq_only OR q.choices IS NOT NULL)
    AND (p_exclude_ids IS NULL OR cardinality(p_exclude_ids) = 0 OR NOT (q.id = ANY(p_exclude_ids)))
    AND (p_allowed_ids IS NULL OR cardinality(p_allowed_ids) = 0 OR q.id = ANY(p_allowed_ids))
    AND EXISTS (SELECT 1 FROM user_question_progress up WHERE up.user_id = p_user_id AND up.question_id = q.id AND up.next_review_at <= now())
  ORDER BY q.id ASC
  LIMIT greatest(1, least(coalesce(p_limit, 20), 200))
  OFFSET greatest(0, coalesce(p_offset, 0));
 END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_study_question_ids(
  uuid, text, text[], text[], text[], text[], text[], text, boolean, integer[], integer[], integer, integer, boolean
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_study_question_ids(
  uuid, text, text[], text[], text[], text[], text[], text, boolean, integer[], integer[], integer, integer, boolean
) TO service_role;

RESET lock_timeout;
