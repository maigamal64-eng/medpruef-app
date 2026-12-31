/**
 * Measurement contract (UX-GLOBAL-32): one event allowlist for the signed
 * tracker (/api/track) and the anonymous funnel (/api/funnel-events).
 *
 * Every event is checked here before it is stored: unknown names are dropped,
 * properties lose anything that identifies a person or carries free text
 * (email, name, token, ids in URLs, typed text), paths are normalised and a
 * UA class marks automation so QA traffic stays out of learner baselines.
 * Founder and staff accounts are excluded at read time with
 * isStaffOrTestAccount (admin money rules), never by a client flag.
 *
 * Consent: every event follows the live consent mode; the decision whether
 * anonymous pre-signup counters may run without analytics consent waits for
 * [name]'s PUB-48 sign-off. Pure module.
 */
import { normalizeTrackedPath } from './telemetry-normalize';
import { NEAR_EXAM_DAYS, NEAR_EXAM_KINDS, NEAR_EXAM_SURFACES } from './near-exam/contract';
import { AI_HELP_KINDS, AI_HELP_MS_BUCKETS, AI_HELP_OUTCOMES, AI_HELP_WAYS } from './ai-help/contract';

/** Canonical names (duplicates merged: paywall_view, language_switch, offline_banner_shown...). */
export const CANONICAL_EVENTS = {
  paywall_hit: ['gate', 'exam', 'surface', 'trigger'],
  paywall_click: ['target', 'gate', 'line'],
  // a-near-exam-pass-0102: the sitting lines on a wall, once per wall view. Listed words only (NEAR_EXAM_VALUES): a bucket, never a date, a day count or a price.
  near_exam_line_shown: ['surface', 'days', 'kind'],
  cta_click: ['surface', 'slot', 'intent', 'source', 'cta', 'exam', 'tier', 'value'],
  plan_selected: ['tier', 'source'],
  checkout_started: ['source', 'tier'],
  // a-pass-first-1119: one /pricing view (v2 offer): sitting_days = Vienna days to the learner's sitting or null, first_tier = the plan card shown first.
  pricing_view: ['sitting_days', 'first_tier'],
  trial_intent_carried: ['exam'],
  trial_terms_viewed: ['source'],
  trial_started: ['source'],
  // a-card-trial-build-1024: the card-trial CTA, an impression (once per surface and session) and a tap.
  // surface = landing_hero|landing_cta|ribbon|pricing_visitor|pricing_tile|library_tile|home_card; tier = the card trial tier.
  card_trial_cta_view: ['surface', 'tier'],
  card_trial_cta_click: ['surface', 'tier'],
  language_changed: ['from', 'to', 'source'],
  offline_state: ['state'],
  offline_page_shown: [],
  offline_download_started: ['size', 'exam'],
  // a-quiz-load-failed-honest: result ok|error|aborted, stored = questions stored by this run, ms = run time, reason = the PackFailure on error.
  offline_download_finished: ['result', 'stored', 'ms', 'reason', 'size', 'exam'],
  offline_sync: ['sent', 'dropped'],
  pwa_install_prompt_shown: ['platform'],
  pwa_install_prompt_accepted: ['platform'],
  // a28 (LX-12, LX-13): install taps by surface and one launch per session from the installed app.
  pwa_install_clicked: ['platform', 'surface'],
  standalone_launch: ['platform', 'source'],
  modal_shown: ['id'],
  error_state_shown: ['page', 'status', 'region', 'reason'],
  session_started: ['source'],
  session_completed: ['source', 'count'],
  due_review_started: ['count'],
  mistake_reanswered: ['correct'],
  daily_goal_reached: ['goal'],
  plan_block_started: ['block_focus'],
  plan_block_completed: ['block_focus'],
  note_review: ['rating'],
  due_count_shown: ['count', 'surface'],
  home_ready: ['ms', 'connection'],
  // UX-HOME-53: one Home CTA event; `slot` is an enumerated value (HOME_CTA_SLOTS), never free text.
  home_cta: ['slot', 'exam', 'kind'],
  // LX-33: mock exam entry from Home or the study plan (source is home|plan).
  mock_entry_click: ['source', 'exam'],
  // a-cram-part-plan: the study plan with the cram flag on (part all|sip4|sip5, days lt10|d10_13|d14_20|d21_29|d30plus),
  // and a timed part run started from the plan (source plan, preset kp_sip4|kp_sip5).
  cram_plan_view: ['part', 'days'],
  plan_simulation_start: ['source', 'preset'],
  // a-exam-calendar-feed: a tap on an add-to-calendar link; kind = google|apple|copy|download|personal.
  calendar_subscribe_click: ['exam', 'surface', 'kind'],
  banner_dismissed: ['surface'],
  // a-referral-surface: mentor_zero | home_card | exam_pass | mock_exam (ReferralSurface).
  referral_surface_shown: ['surface'],
  tg_token_failed: ['reason'],
  tg_handoff_choice: ['choice'],
  onboarding_save_failed: ['step'],
  onboarding_skip: ['step'],
  pwa_coach_shown: ['platform'],
  // J11 win-back note on Home (action is open|plans|dismiss).
  winback_note_shown: [],
  winback_note_action: ['action'],
  next_step_shown: ['kind'],
  // ONB-06 auth and onboarding funnel (anonymous endpoint).
  landing_view: ['source'],
  registration_view: ['source', 'intent', 'exam'],
  registration_success: ['source', 'intent', 'exam'],
  first_answer: ['exam'],
  checkout_intent: ['source', 'tier'],
  purchase_success: ['tier', 'value'],
  // a-study-plan-magnet (M8): a public /lernplan plan was shown (value = hours a week).
  study_plan_built: ['exam', 'value', 'source'],
  // a-code-front-door: a code was typed before signup (anonymous; code = the typed code, normalised) and, signed in, redeemed (server row code_redeemed carries kind).
  code_entered_pre_signup: ['code', 'surface'],
  code_redeemed: ['kind', 'code', 'source'],
  // a-public-selftest (anonymous): exam = bank, source = entry surface, bucket = score band (never the score),
  // sitting = named|open. selftest_saved is the server-only row written by /api/selftest/saved (never accepted by /api/track).
  selftest_start: ['exam', 'source'],
  selftest_finish: ['exam', 'bucket', 'source'],
  selftest_register_click: ['exam', 'sitting', 'source'],
  // a-partner-kit: /kooperation viewed (surface = language), a partner request stored by the contact route, (the organiser report open is a server-written activity row, not an allowlisted client event).
  partner_page_view: ['surface'],
  partner_request_sent: ['surface'],
  // a-free-set (issues 2, 3): why a quiz showed no question, and how long the
  // first question of a session took after quiz_start.
  // a-quiz-load-failed-honest: reason offline|timeout|aborted|parse|network|http|retryable, elapsed_ms since the read
  // started, error_name TimeoutError|AbortError|TypeError|SyntaxError|other, tier the audience (guest|free|trial|pro|lapsed).
  quiz_load_failed: ['status', 'reason', 'mode', 'exam', 'topics', 'elapsed_ms', 'error_name', 'tier'],
  quiz_empty: ['reason', 'mode', 'exam', 'topics'],
  // a-first-five-1104: topic practice rolled into the next topic with free questions (from, to are topic names).
  quiz_topic_roll: ['exam', 'from', 'to'],
  question_shown: ['ms', 'mode', 'exam'],
  // a-first-quiz-fix-1124: the screen the learner is on, once per screen change per quiz mount
  // (screen resume_offer|skeleton|question|empty|error, ms since the quiz mounted), and the screen
  // they were on when the quiz unmounted. Emitted only for accounts created in the last 14 days.
  quiz_screen: ['screen', 'ms'],
  quiz_leave: ['screen', 'ms'],
  // a-fo-08: the quiz moved to (enter) or left (leave) the downloaded pack while online.
  quiz_pack_mode: ['state', 'reason'],
  // a-round-end-review-1208: the round-end "Review your mistakes" tap; tier = free|pro|admin, signedIn boolean, examSource = the bank.
  round_end_review_click: ['signedIn', 'tier', 'examSource'],
  // a-mock-door-1227: the line that names the mock exam after ten saved answers. place = open_practice|round_end, exam = the bank.
  // GET /api/mock-door reads open and close back: once per learner and bank on every device.
  mock_door_shown: ['place', 'exam'],
  mock_door_open: ['place', 'exam'],
  mock_door_close: ['place', 'exam'],
  // a-journey-engine: a Home moment was shown (moment is the journey code ask|m2..m6, exam the segment).
  moment_shown: ['moment', 'exam', 'surface'],
  // a-cram-card: variant sip_named|sip_bank|rezgm_a|rezgm_b; target plan|pricing|part|simulation|official. The sitting named from the card is the server-only sitting_set row (source cram_card, /api/user/exam-preference).
  cram_card_shown: ['variant', 'plan', 'credits'],
  cram_card_click: ['variant', 'target'],
  // a-home-lines-1224: line g1|g2|h1|h3, variant all|pro|free; once per line and browser session.
  home_line_shown: ['line', 'variant'],
  // a-activation-48h: a step of the first 48 hours (step from ACTIVATION_STEPS, exam the segment, lang the UI language).
  activation_step: ['step', 'exam', 'lang'],
  // a-trial-end-decision: the "your plan to your sitting" card (written by /api/trial-end; surface banner|home|paywall,
  // plan the marked v2 tier or none, exam the bank, trial auto|claim, target checkout|pricing|later).
  trial_end_card_shown: ['surface', 'plan', 'exam', 'trial'],
  trial_end_card_click: ['surface', 'plan', 'exam', 'trial', 'target'],
  // a-checkout-resume: the Home card for an opened, unpaid checkout. tier is a plan key, target is opened|cheaper|support.
  checkout_resume_shown: ['tier', 'fit'],
  checkout_resume_click: ['tier', 'target'],
  // a-checkout-confirm-v2: the confirm step before Whop (counts only; tier is a plan key, source pricing).
  checkout_confirm_shown: ['tier', 'source'],
  checkout_confirm_continue: ['tier', 'source'],
  checkout_confirm_back: ['tier', 'source'],
  // a-renewal-recovery-card: kind is requires_action|failed.
  renewal_recovery_shown: ['kind'],
  renewal_recovery_click: ['kind'],
  // a-whop-cancel-signal: renewal-off card; pricing = whether the plan link showed, target manage|pricing.
  renewal_off_shown: ['pricing'],
  renewal_off_click: ['target'],
  // a-checkout-return-read: written by /api/checkout-return and /api/checkout-feedback (bucket = seconds since the
  // redirect, page = where the learner landed, surface = home|pricing). Server-owned; never a payment id or a reason text.
  checkout_return: ['bucket', 'tier', 'page'],
  checkout_stall_shown: ['tier', 'surface'],
  checkout_stall_answered: ['reason', 'tier', 'surface'],

  // a-tg-miniapp-welcome: the Mini App welcome opened and signed in (exam the bank, lang de|en,
  // account new|existing). sitting_set is server-only (/api/user/exam-preference, source
  // tg_welcome) and deliberately not accepted from /api/track.
  tg_welcome_open: ['exam', 'lang', 'account'],
  // KP-DE case practice (a-de-kp-surface-1112, spec 7). Keys only: slug, step name, buckets; never typed text.
  de_kp_landing_view: ['lang', 'utm_source', 'utm_campaign'],
  de_kp_case_start: ['case', 'free', 'source'],
  de_kp_case_step_done: ['case', 'step'],
  de_kp_case_complete: ['case', 'free', 'critical_missed'],
  // a-profession-poll-1202: the optional profession word (doctor, dentist, pharmacist) and the page language.
  // de_kp_profession is signed (tracker, after sign-up); the _answer twin is anonymous (funnel endpoint).
  de_kp_profession: ['profession', 'lang'],
  de_kp_profession_answer: ['profession', 'lang'],
  // assistant-1225 (SPEC 3.7): the help on the answered card. Listed words only (AI_HELP_VALUES), never text.
  // seen = the door at least half visible for one second, once per card; ms = a waiting time bucket; stored = a stored text was shown.
  ai_help_seen: ['way', 'outcome'],
  ai_help_open: ['way', 'outcome', 'from'],
  ai_help_answer: ['kind', 'ms', 'stored'],
  ai_help_vote: ['kind', 'vote'],
  ai_help_fail: ['reason'],
} as const satisfies Record<string, readonly string[]>;

export type CanonicalEvent = keyof typeof CANONICAL_EVENTS;

/** Older tracker names still accepted (their properties are sanitised generically). */
export const LEGACY_EVENTS = [
  'home_load_failed', 'page_view', 'question_start', 'question_answer', 'topic_select', 'exam_change', 'search',
  'bookmark', 'filter_change', 'session_start', 'session_end', 'exam_start', 'exam_end', 'exam_abandon',
  'explanation_view', 'ai_chat_open', 'ai_chat_message', 'flashcard_flip', 'flashcard_rate', 'note_save',
  'highlight_add', 'theme_toggle', 'language_change', 'onboarding_complete', 'search_result_click', 'login_attempt',
  'login_success', 'guest_start', 'quiz_start', 'quiz_complete', 'answer_time', 'page_leave', 'scroll_depth',
  'error', 'feature_use', 'translation', 'referral_code_copied', 'referral_share_prompt_shown',
  'referral_share_prompt_clicked', 'referral_share_clicked', 'ai_chat_paywall_shown',
] as const;

/** Anonymous funnel endpoint: only these, never a signed identity. */
export const FUNNEL_EVENTS = [
  'landing_view', 'cta_click', 'registration_view', 'registration_success', 'first_answer', 'checkout_intent', 'purchase_success', 'study_plan_built',
  'calendar_subscribe_click', 'code_entered_pre_signup', 'selftest_start', 'selftest_finish', 'selftest_register_click', 'partner_page_view', 'partner_request_sent',
  'card_trial_cta_view', 'card_trial_cta_click', 'de_kp_landing_view', 'de_kp_profession_answer',
] as const satisfies readonly CanonicalEvent[];

const CANONICAL = new Set<string>(Object.keys(CANONICAL_EVENTS));
const LEGACY = new Set<string>(LEGACY_EVENTS);

export function isAllowedEvent(name: string): boolean {
  return CANONICAL.has(name) || LEGACY.has(name) || name.startsWith('mentor_');
}

/** Keys that identify a person or carry typed text are never stored. */
const DENY_KEYS = /^(e-?mail|name|first_?name|last_?name|full_?name|user_?name|telegram_?username|phone|token|session_?token|password|secret|user_?id|userid|text|message|note|details|query|q|answer|user_?answer|content|comment|feedback|ip)$/i;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const TOKENISH = /^(eyJ[\w-]+\.[\w-]+\.[\w-]+|[A-Za-z0-9_-]{32,})$/;
const MAX_STRING = 80;
const MAX_WORDS = 8;
/**
 * Keys that may carry a short list of enumerated strings (a-free-set issue 2:
 * quiz_start lost its topics when arrays were dropped). Each item passes the
 * same string checks; the list is capped and empty lists are dropped.
 */
const ARRAY_KEYS = new Set(['topics']);
const MAX_ARRAY_ITEMS = 12;

const PROFESSION_WORDS: readonly string[] = ['doctor', 'dentist', 'pharmacist'];

/** assistant-1225: every value the ai_help events may carry; anything else is dropped. Reasons are the AiFailure kinds of ai-chat-errors.ts. */
const AI_HELP_VALUES: Readonly<Record<string, readonly unknown[]>> = {
  way: AI_HELP_WAYS,
  outcome: AI_HELP_OUTCOMES,
  from: ['door', 'tab'],
  kind: AI_HELP_KINDS,
  ms: AI_HELP_MS_BUCKETS,
  stored: [true, false],
  vote: ['yes', 'no'],
  reason: ['offline', 'timeout', 'burst', 'daily_limit', 'monthly_limit', 'plan', 'server', 'network'],
};

const NEAR_EXAM_VALUES: Readonly<Record<string, readonly unknown[]>> = { surface: NEAR_EXAM_SURFACES, days: NEAR_EXAM_DAYS, kind: NEAR_EXAM_KINDS };

export type SanitizedValue = string | number | boolean | string[];

function cleanValue(key: string, value: unknown): string | number | boolean | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  // Paths keep only the normalised pathname (query, fragment and raw ids go).
  if (/(^|_)(page|path|url|href|route)$/i.test(key)) return trimmed.startsWith('/') ? normalizeTrackedPath(trimmed) : null;
  if (!trimmed || EMAIL.test(trimmed) || TOKENISH.test(trimmed) || /userId=/i.test(trimmed)) return null;
  // Free text is not a property: long or many-word strings are dropped.
  if (trimmed.length > MAX_STRING || trimmed.split(/\s+/).length > MAX_WORDS) return null;
  return trimmed;
}

/**
 * Keep only allowed, non-identifying properties. Canonical events keep their
 * declared keys; legacy events keep any key that passes the value checks.
 */
export function sanitizeEventData(name: string, data: Record<string, unknown> | null | undefined): Record<string, SanitizedValue> {
  const allowed = (CANONICAL_EVENTS as Record<string, readonly string[]>)[name];
  const out: Record<string, SanitizedValue> = {};
  for (const [key, raw] of Object.entries(data ?? {})) {
    if (DENY_KEYS.test(key)) continue;
    if (allowed && !allowed.includes(key)) continue;
    if (Array.isArray(raw)) {
      if (!ARRAY_KEYS.has(key)) continue;
      const items = raw
        .slice(0, MAX_ARRAY_ITEMS)
        .map((item) => (typeof item === 'string' ? cleanValue(key, item) : null))
        .filter((item): item is string => typeof item === 'string');
      if (items.length > 0) out[key] = items;
      continue;
    }
    const value = cleanValue(key, raw);
    if (value === null) continue;
    // a-profession-poll-1202: the profession is an enum; any other word is dropped, never stored.
    if (key === 'profession' && (name === 'de_kp_profession' || name === 'de_kp_profession_answer') && !PROFESSION_WORDS.includes(String(value))) continue;
    if (name.startsWith('ai_help_') && !AI_HELP_VALUES[key]?.includes(value)) continue;
    if (name === 'near_exam_line_shown' && !NEAR_EXAM_VALUES[key]?.includes(value)) continue;
    out[key] = value;
  }
  return out;
}

export type UaClass = 'browser' | 'automation';
/** Automation (Playwright, headless, Lighthouse, crawlers) never counts as a learner. Cubot is a phone brand, not a bot. */
export function uaClass(userAgent: string | null | undefined): UaClass {
  return /HeadlessChrome|Playwright|Puppeteer|Lighthouse|(?<!cu)bot\b|crawler|spider|curl\//i.test(userAgent ?? '') ? 'automation' : 'browser';
}
