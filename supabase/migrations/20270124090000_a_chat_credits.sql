-- a-chat-credits ([name], 30 Dec 2026), UNAPPLIED. Paying learners: one mentor
-- MESSAGE (all its calls, tool rounds and retries) takes at most the credits
-- held when it started; the house pays the rest and the ledger books both in
-- full. Used only while MENTOR_PAID_MODEL_ENABLED is on; without it nothing
-- calls these functions and every existing row and function works as before.
--
-- Requires 20261022100000_mentor_ledger.sql. Rollback:
-- scripts/sql/track-a/a-chat-credits/down.sql. Proof: npm run test:db:chat-credits.
--
-- Why new functions: mentor_settle books one call either to the learner or to
-- the house, never split, and mentor_reserve holds a call's full maximum cost
-- (about 35 credits a call on the paid model), so 5 credits could never start
-- a message. The existing functions are not touched.
--
--   ai_mentor_reservation.full_ceiling_micro  NULL on every existing kind of
--     row. On a message row (call_index 0) ceiling_micro is what the learner's
--     wallet holds (the cap) and full_ceiling_micro the maximum cost of all
--     calls made so far, so a crashed message is still booked in full.
--   mentor_reserve_message  call 0: holds the cap through mentor_reserve (same
--     lock, replay check, sweep and balance check). Later calls: no new hold,
--     the message is never cut for lack of credits; the call is recorded
--     before it runs.
--   mentor_settle_message   closes the message in one transaction. The learner
--     pays min(hold, cost of the calls that are theirs); the rest is
--     house_cost. Never adds debt.
--   trigger                 a swept message row books what its hold did not
--     cover (the sweep itself books ceiling_micro, as for every row).
--
-- Marks of the house's part (ai_usage_ledger.source, kind house_cost):
--   mentor_over_cap    the part of a learner's answer above the cap
--   mentor_paid_house  a paid-model call the learner never pays (refusal,
--                      failure, retried attempt)
-- Every other house_cost row keeps source mentor_call. ai_spend_month,
-- ai_spend_month_split and the daily rollup sum by kind, so both count in full.

SET lock_timeout = '3s';

ALTER TABLE public.ai_mentor_reservation ADD COLUMN IF NOT EXISTS full_ceiling_micro bigint;

CREATE OR REPLACE FUNCTION public.mentor_reserve_message(
  p_user uuid,
  p_request uuid,
  p_call_index smallint,
  p_ceiling_micro bigint,
  p_cap_micro bigint
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_out    jsonb;
  v_res    public.ai_mentor_reservation%ROWTYPE;
  v_wallet public.ai_credit_wallet%ROWTYPE;
  v_new    integer;
BEGIN
  IF p_user IS NULL OR p_request IS NULL OR p_call_index IS NULL OR p_ceiling_micro IS NULL OR p_cap_micro IS NULL
     OR p_ceiling_micro <= 0 OR p_cap_micro <= 0 OR p_call_index < 0 OR p_call_index > 15 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_args', 'remaining_micro', NULL);
  END IF;

  IF p_call_index = 0 THEN
    v_out := public.mentor_reserve(p_user, p_request, p_call_index, p_cap_micro);
    IF (v_out->>'ok')::boolean AND (v_out->>'duplicate') IS DISTINCT FROM 'true' THEN
      UPDATE public.ai_mentor_reservation SET full_ceiling_micro = p_ceiling_micro
       WHERE request_id = p_request AND call_index = 0;
    END IF;
    RETURN v_out;
  END IF;

  -- Lock order as everywhere: wallet, then reservation.
  SELECT * INTO v_wallet FROM public.ai_credit_wallet WHERE user_id = p_user FOR UPDATE;
  SELECT * INTO v_res FROM public.ai_mentor_reservation
   WHERE request_id = p_request AND call_index = 0 FOR UPDATE;
  IF NOT FOUND OR v_res.user_id <> p_user OR v_res.full_ceiling_micro IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_args', 'remaining_micro', NULL);
  END IF;
  IF v_res.status <> 'open' THEN
    RETURN jsonb_build_object('ok', false, 'duplicate', true, 'reason', 'already_closed', 'remaining_micro', NULL);
  END IF;

  INSERT INTO public.ai_usage_ledger (user_id, kind, hold_micro, source, source_id, request_id, call_index, note)
  VALUES (p_user, 'reserve', 0, 'mentor_call',
          p_request::text || ':' || p_call_index::text || ':reserve', p_request, p_call_index,
          'ceiling_micro=' || p_ceiling_micro::text)
  ON CONFLICT (source, source_id) DO NOTHING;
  GET DIAGNOSTICS v_new = ROW_COUNT;
  IF v_new = 1 THEN
    UPDATE public.ai_mentor_reservation SET full_ceiling_micro = full_ceiling_micro + p_ceiling_micro
     WHERE request_id = p_request AND call_index = 0;
  END IF;

  v_out := jsonb_build_object('ok', true, 'remaining_micro',
    public._mentor_available(p_user, now()) - v_wallet.reserved_micro - v_wallet.debt_micro);
  RETURN CASE WHEN v_new = 1 THEN v_out ELSE v_out || jsonb_build_object('duplicate', true) END;
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('ok', false, 'reason', 'db_error', 'sqlstate', SQLSTATE, 'remaining_micro', NULL);
END;
$$;

-- p_calls: [{"call_index":0,"actual_micro":12345,"bill_user":true,"usage":{...}}, ...],
-- every call of the message that reached the model.
CREATE OR REPLACE FUNCTION public.mentor_settle_message(p_request uuid, p_calls jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user  uuid;
  v_res   public.ai_mentor_reservation%ROWTYPE;
  v_valid boolean;
  v_total bigint;
  v_due   bigint;
  v_paid  bigint;
  v_left  bigint;
  v_share bigint;
  v_call  record;
BEGIN
  IF p_request IS NULL OR p_calls IS NULL OR jsonb_typeof(p_calls) <> 'array' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_args');
  END IF;
  SELECT count(*) > 0 AND count(DISTINCT c.call_index) = count(*)
           AND bool_and(COALESCE(c.call_index BETWEEN 0 AND 15 AND c.actual_micro >= 0 AND c.bill_user IS NOT NULL, false)),
         COALESCE(sum(c.actual_micro), 0)::bigint,
         COALESCE(sum(c.actual_micro) FILTER (WHERE c.bill_user), 0)::bigint
    INTO v_valid, v_total, v_due
    FROM jsonb_to_recordset(p_calls) AS c(call_index smallint, actual_micro bigint, bill_user boolean);
  IF v_valid IS NOT TRUE THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_args');
  END IF;

  SELECT r.user_id INTO v_user FROM public.ai_mentor_reservation r WHERE r.request_id = p_request AND r.call_index = 0;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  PERFORM 1 FROM public.ai_credit_wallet WHERE user_id = v_user FOR UPDATE;
  SELECT * INTO v_res FROM public.ai_mentor_reservation WHERE request_id = p_request AND call_index = 0 FOR UPDATE;
  IF v_res.full_ceiling_micro IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_args');
  END IF;
  IF v_res.status <> 'open' THEN
    -- Already closed: nothing new is booked, the recorded split is returned for the receipt.
    RETURN (SELECT jsonb_build_object('ok', true, 'duplicate', true, 'status', v_res.status,
                     'user_micro', COALESCE(sum(l.cost_micro) FILTER (WHERE l.kind = 'settle'), 0)::bigint,
                     'house_micro', COALESCE(sum(l.cost_micro) FILTER (WHERE l.kind = 'house_cost'), 0)::bigint)
              FROM public.ai_usage_ledger l
             WHERE l.user_id = v_user AND l.created_at >= v_res.created_at AND l.request_id = p_request);
  END IF;

  -- The hold is the most this message may take. A part no live lot covers any
  -- more (a refund while the answer was written) is the house's, never debt.
  v_due  := LEAST(v_due, v_res.ceiling_micro);
  v_paid := v_due - public._mentor_consume(v_user, v_due, v_res.created_at);

  UPDATE public.ai_credit_wallet
     SET reserved_micro = GREATEST(reserved_micro - v_res.ceiling_micro, 0), updated_at = now()
   WHERE user_id = v_user;
  UPDATE public.ai_mentor_reservation
     SET status = 'settled', actual_micro = v_total,
         billed_to = CASE WHEN v_paid > 0 THEN 'user' ELSE 'house' END, settled_at = now()
   WHERE request_id = p_request AND call_index = 0;

  v_left := v_paid;
  FOR v_call IN
    SELECT c.call_index, c.actual_micro, c.bill_user, COALESCE(c.usage, '{}'::jsonb) AS usage
      FROM jsonb_to_recordset(p_calls) AS c(call_index smallint, actual_micro bigint, bill_user boolean, usage jsonb)
     ORDER BY c.call_index
  LOOP
    v_share := CASE WHEN v_call.bill_user THEN LEAST(v_call.actual_micro, v_left) ELSE 0 END;
    v_left  := v_left - v_share;
    -- The learner's part. hold_micro releases exactly what is charged, so an
    -- overrun check (cost above the hold) never fires on it.
    IF v_share > 0 OR (v_call.bill_user AND v_call.actual_micro = 0) THEN
      INSERT INTO public.ai_usage_ledger
        (user_id, kind, delta_micro_usd, hold_micro, cost_micro, source, source_id, request_id, call_index,
         model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens)
      VALUES
        (v_user, 'settle', -v_share, -v_share, v_share, 'mentor_call',
         p_request::text || ':' || v_call.call_index::text || ':settle', p_request, v_call.call_index,
         NULLIF(v_call.usage->>'model', ''),
         NULLIF(v_call.usage->>'input_tokens', '')::integer,
         NULLIF(v_call.usage->>'output_tokens', '')::integer,
         NULLIF(v_call.usage->>'cache_read_input_tokens', '')::integer,
         NULLIF(v_call.usage->>'cache_creation_input_tokens', '')::integer);
    END IF;
    -- The house's part. Tokens sit on one row of a call only, so token sums stay true.
    IF v_call.actual_micro > v_share OR NOT v_call.bill_user THEN
      INSERT INTO public.ai_usage_ledger
        (user_id, kind, delta_micro_usd, hold_micro, cost_micro, source, source_id, request_id, call_index,
         model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens)
      VALUES
        (v_user, 'house_cost', 0, 0, v_call.actual_micro - v_share,
         CASE WHEN v_call.bill_user THEN 'mentor_over_cap' ELSE 'mentor_paid_house' END,
         p_request::text || ':' || v_call.call_index::text || ':settle', p_request, v_call.call_index,
         NULLIF(v_call.usage->>'model', ''),
         CASE WHEN v_share = 0 THEN NULLIF(v_call.usage->>'input_tokens', '')::integer END,
         CASE WHEN v_share = 0 THEN NULLIF(v_call.usage->>'output_tokens', '')::integer END,
         CASE WHEN v_share = 0 THEN NULLIF(v_call.usage->>'cache_read_input_tokens', '')::integer END,
         CASE WHEN v_share = 0 THEN NULLIF(v_call.usage->>'cache_creation_input_tokens', '')::integer END);
    END IF;
  END LOOP;

  -- The part of the hold the message did not use.
  IF v_res.ceiling_micro > v_paid THEN
    INSERT INTO public.ai_usage_ledger (user_id, kind, hold_micro, source, source_id, request_id, call_index)
    VALUES (v_user, 'release', v_paid - v_res.ceiling_micro, 'mentor_call', p_request::text || ':0:release', p_request, 0);
  END IF;

  RETURN jsonb_build_object('ok', true, 'user_micro', v_paid, 'house_micro', v_total - v_paid,
                            'overrun', v_total > v_res.full_ceiling_micro);
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('ok', false, 'reason', 'db_error', 'sqlstate', SQLSTATE);
END;
$$;

CREATE OR REPLACE FUNCTION public.mentor_swept_message_rest()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.ai_usage_ledger (user_id, kind, cost_micro, source, source_id, request_id, call_index, note)
  VALUES (NEW.user_id, 'house_cost', NEW.full_ceiling_micro - NEW.ceiling_micro, 'mentor_paid_house',
          NEW.request_id::text || ':swept', NEW.request_id, NEW.call_index,
          'stale message: the ceilings of its calls above the hold')
  ON CONFLICT (source, source_id) DO NOTHING;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS mentor_swept_message_rest ON public.ai_mentor_reservation;
CREATE TRIGGER mentor_swept_message_rest
  AFTER UPDATE OF status ON public.ai_mentor_reservation
  FOR EACH ROW
  WHEN (OLD.status = 'open' AND NEW.status = 'swept' AND NEW.full_ceiling_micro > NEW.ceiling_micro)
  EXECUTE FUNCTION public.mentor_swept_message_rest();

DO $grants$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.mentor_reserve_message(uuid, uuid, smallint, bigint, bigint)',
    'public.mentor_settle_message(uuid, jsonb)',
    'public.mentor_swept_message_rest()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END
$grants$;

COMMENT ON COLUMN public.ai_mentor_reservation.full_ceiling_micro IS
  'a-chat-credits: set only on a message row (paid model): maximum cost of all calls made so far; ceiling_micro is then the learner''s hold.';
COMMENT ON FUNCTION public.mentor_reserve_message(uuid, uuid, smallint, bigint, bigint) IS
  'a-chat-credits: hold the message cap once (call 0), record every later call before it runs. Fails closed. service_role only.';
COMMENT ON FUNCTION public.mentor_settle_message(uuid, jsonb) IS
  'a-chat-credits: close one message: the learner pays min(hold, their calls), the house the rest, both in the ledger. Idempotent. service_role only.';

RESET lock_timeout;
