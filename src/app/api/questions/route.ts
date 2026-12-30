import { parsePracticeMode } from '@/lib/practice-mode'
import { NextRequest, NextResponse } from 'next/server'
import { getServiceClient } from '@/lib/supabase'
import { resolveOptionalUser } from '@/lib/auth-guard'
import { generateWrongOptions, buildMCQOptions, buildMCQFromStored, buildMCQFromChoices, filterDisplayableChoices, shuffle } from '@/lib/mcq'
import type { StoredChoice } from '@/lib/mcq'
import { VIENNA_EXAM_PARTS, DEFAULT_EXAM_SOURCE, EXAM_SOURCE_IDS } from '@/lib/topics'
import { FLASHCARD_HEADERS, splitFlashcards } from '@/lib/flashcard-eligibility'
import { isMissingRuleError, readOldestOpenMistakes, MISTAKES_NEXT_AT_HEADER, MISTAKES_WAITING_HEADER, OPEN_MISTAKE_CHUNK } from '@/lib/mistakes'
import { readRecentRight, waitingUntil, type RecentRight } from '@/lib/mistakes-waiting'
import { captureServerError } from '@/lib/sentry-capture'
import { dueBefore } from '@/lib/due-rows-server'
import {
  FREE_TIER_QUESTIONS_PER_EXAM,
  getTopicCountsCached,
  isFreeTier,
  loadFreeAccess,
  loadFreeSetLive,
} from '@/lib/free-tier'
import { classifyFreeEmpty, freeOpeningIds, isOpeningDone, markOpeningDone, type FreeAccess } from '@/lib/free-set'
import { logFreeCapHit } from '@/lib/free-access'
import { canUse, featureForPracticeMode, FEATURE_GATE } from '@/lib/entitlements'
import { dbUnavailableResponse, withDbUnavailable } from "@/lib/db-unavailable-route";
import { isDbUnavailable } from "@/lib/db-unavailable";
import { callerIdentity, callerIp, checkRateLimit, rateKey } from "@/lib/rate-limit"
import {
  QUESTIONS_IDS_MAX,
  QUESTIONS_IP_LIMIT,
  QUESTIONS_RATE_LIMITED,
  QUESTIONS_RATE_LIMITED_MESSAGE,
  QUESTIONS_USER_LIMIT,
} from '@/lib/question-read-limits'

/**
 * Resolve the caller's tier from the verified session token (S-1, via
 * resolveOptionalUser). Unlike `requireUser`, this does NOT 401 on a
 * missing token or an unknown user — instead it returns `{ tier: 'free',
 * userId: null }` so guest traffic is gated the same way as a logged-in
 * free user.
 *
 * a-db-relief-1 (T0g): a signed-in caller whose users read FAILS is never
 * served as a free guest (a paying learner saw a false paywall during the
 * 12 Oct brownouts). postgrest-js does not throw: a deadline, a network
 * failure or a statement timeout arrive as `{ data: null, error }`, so the
 * error is read, and any error (or throw) answers 503 + Retry-After. Only
 * `{ data: null, error: null }` (no such row, e.g. a deleted account) keeps
 * the guest result.
 *
 * Runs ONE indexed lookup on `users.id`.
 */
type ResolvedTier = {
  userId: string | null
  tier: 'free' | 'pro' | 'admin'
  tierExpiresAt: string | null
  role: 'user' | 'admin'
}
const GUEST: ResolvedTier = { userId: null, tier: 'free', tierExpiresAt: null, role: 'user' }

async function resolveTier(
  req: NextRequest,
  sb: ReturnType<typeof getServiceClient>
): Promise<ResolvedTier | { unavailable: true }> {
  // Verified session userId (signed token, S-1) — a forged x-user-id can
  // no longer resolve another user's tier or leak their seen/wrong sets.
  const sessionUserId = resolveOptionalUser(req)
  if (!sessionUserId) return GUEST
  try {
    // 2026-04-24: also select `role` so we can treat `role='admin'` as
    // Pro-level access even when `tier` is `'free'`/null. The admin
    // user (admin@medpruf.com) has tier='admin' in practice, but
    // defence-in-depth: any admin-role row bypasses the free-tier gate.
    const { data, error } = await sb
      .from('users')
      .select('id, tier, tier_expires_at, role')
      .eq('id', sessionUserId)
      .maybeSingle()
    if (error) {
      if (!isDbUnavailable(error)) captureServerError(error, { route: '/api/questions', phase: 'resolveTier' })
      return { unavailable: true }
    }
    if (!data) return GUEST
    return {
      userId: data.id as string,
      tier: ((data.tier as string) || 'free') as 'free' | 'pro' | 'admin',
      tierExpiresAt:
        (data as { tier_expires_at?: string | null }).tier_expires_at ?? null,
      role: ((data.role as string) || 'user') as 'user' | 'admin',
    }
  } catch (err) {
    if (!isDbUnavailable(err)) captureServerError(err, { route: '/api/questions', phase: 'resolveTier' })
    return { unavailable: true }
  }
}

export const dynamic = 'force-dynamic'
export const maxDuration = 30;

/**
 * Apply exam source filter to a Supabase query builder.
 *
 * As of 2026-04-12 the `examSource` query param matches `questions.exam_type`
 * directly. Legacy 'SIP' value is mapped to 'kenntnispruefung' for backwards
 * compatibility with clients still holding the old localStorage value.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyExamSourceFilter(query: any, examSource: string | null, column = 'exam_type') {
  if (!examSource || examSource === 'all') return query
  const normalized = examSource === 'SIP' ? 'kenntnispruefung' : examSource
  if (!(EXAM_SOURCE_IDS as string[]).includes(normalized)) {
    // Unknown value — fall back to default exam to avoid leaking cross-exam data
    return query.eq(column, DEFAULT_EXAM_SOURCE)
  }
  return query.eq(column, normalized)
}

interface FilterParams {
  examSource: string | null
  topic: string | null
  topics: string[]
  part: 'sip4' | 'sip5' | null
  tag: string | null
  tags: string[]
  /** Any-of tag filter (overlaps), e.g. the Rezeptierkunde curriculum blocks (a24 SIM-05). */
  tagsAny: string[]
  search: string | null
  ids: number[]
  excludeIds: number[]
  examDateFrom: string | null
  examDateTo: string | null
  /** Practice mode: 'unseen' = exclude already-answered, 'wrong' = only wrong answers, 'review' = spaced-rep due,
   *  'exam' = blueprint draw for a mock exam: like 'all' but never the due-review shortcut (UX-EXM-23). */
  practiceMode: 'all' | 'unseen' | 'wrong' | 'review' | 'exam'
  /** Filter by exam year — matches questions whose exam_dates array contains this year prefix */
  examYear: string | null
}

/**
 * Build enumerated list of YYYY-MM month strings between `from` and `to`, inclusive.
 * Capped at 48 entries (4 years) to keep the overlap array bounded.
 * If only one bound is present, extends 12 months in the unbounded direction.
 */
function buildMonthRange(from?: string | null, to?: string | null): string[] {
  const MAX = 48
  const re = /^(\d{4})-(\d{2})$/
  const parse = (s: string | null | undefined): [number, number] | null => {
    if (!s) return null
    const m = s.match(re)
    if (!m) return null
    return [parseInt(m[1], 10), parseInt(m[2], 10)]
  }
  let start = parse(from)
  let end = parse(to)
  if (!start && !end) return []
  if (start && !end) end = [start[0] + 1, start[1]]
  if (end && !start) start = [end[0] - 1, end[1]]
  const out: string[] = []
  const yearsIncluded = new Set<number>()
  let [y, m] = start!
  const [ey, em] = end!
  while (out.length < MAX) {
    out.push(`${y}-${String(m).padStart(2, '0')}`)
    yearsIncluded.add(y)
    if (y > ey || (y === ey && m >= em)) break
    m += 1
    if (m > 12) { m = 1; y += 1 }
  }
  // Also include bare YYYY strings so questions with year-only dates match
  for (const yr of yearsIncluded) {
    out.push(String(yr))
  }
  return out
}

function parseCsv(value: string | null): string[] {
  if (!value) return []
  return value.split(',').map((s) => s.trim()).filter(Boolean)
}

function parseIdsCsv(value: string | null): number[] {
  if (!value) return []
  return value
    .split(',')
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n))
}

/**
 * Apply all filters uniformly to a Supabase query builder.
 * Used by both count and data queries so they stay in sync. With `embed` the
 * filters apply to the joined table of that name instead of the queried one.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyFilters(query: any, p: FilterParams, embed?: 'questions') {
  const col = (name: string) => (embed ? `${embed}.${name}` : name)
  query = applyExamSourceFilter(query, p.examSource, col('exam_type'))
  // topics (plural) takes precedence over topic (singular)
  if (p.topics.length > 0) {
    query = query.in(col('topic'), p.topics)
  } else if (p.topic && p.topic !== 'random') {
    query = query.eq(col('topic'), p.topic)
  }
  if (p.part && VIENNA_EXAM_PARTS[p.part]) {
    query = query.in(col('topic'), VIENNA_EXAM_PARTS[p.part])
  }
  // tags (plural, AND) takes precedence over tag (singular)
  if (p.tags.length > 0) {
    query = query.contains(col('tags'), p.tags)
  } else if (p.tag) {
    query = query.contains(col('tags'), [p.tag])
  }
  if (p.tagsAny.length > 0) {
    query = query.overlaps(col('tags'), p.tagsAny)
  }
  if (p.ids.length > 0) {
    query = query.in(col('id'), p.ids)
  }
  // Exclude already-seen questions (used by quiz to avoid repeats).
  // Defense-in-depth: filter to integers only before string-
  // concatenating into the PostgREST filter — parseIdsCsv already
  // does this, but we want the guarantee at the point of use so a
  // future sanitizer loosening can't introduce a SQL injection path
  // (Backend audit BE-P2-019).
  if (p.excludeIds.length > 0) {
    const safeIds = p.excludeIds.filter((n) => Number.isInteger(n) && n >= 0)
    if (safeIds.length > 0) {
      query = query.not(col('id'), 'in', `(${safeIds.join(',')})`)
    }
  }
  if (p.examDateFrom || p.examDateTo) {
    const months = buildMonthRange(p.examDateFrom, p.examDateTo)
    if (months.length > 0) query = query.overlaps(col('exam_dates'), months)
  }
  if (p.search) {
    // Escape % and , to minimize .or() parsing breakage
    const safe = p.search.replace(/[,%]/g, ' ')
    query = query.or(`question.ilike.%${safe}%,answer.ilike.%${safe}%`, embed ? { referencedTable: embed } : undefined)
  }
  // Exam year filter — matches questions whose exam_dates array contains any YYYY-MM starting with this year
  if (p.examYear && /^\d{4}$/.test(p.examYear)) {
    // Generate all 12 months for the year and check overlap
    const yearMonths = Array.from({ length: 12 }, (_, i) =>
      `${p.examYear}-${String(i + 1).padStart(2, '0')}`)
    yearMonths.push(p.examYear!) // also match bare "YYYY" entries
    query = query.overlaps(col('exam_dates'), yearMonths)
  }
  return query
}

async function handleGET(req: NextRequest) {
  // L4 (a-trial-read-limit-1217): a volume bound for every caller, per account
  // (verified session) and per IP. Sizes and reasoning: src/lib/question-read-limits.ts.
  const ip = callerIp(req)
  const who = callerIdentity(req)
  // Account bucket first; the IP bucket is charged only when the account passes.
  // A guest has no account, so only the (wider) IP bucket applies to it.
  const signedIn = who !== ip
  const blocked =
    (signedIn ? [checkRateLimit({ key: rateKey('questions', who), ...QUESTIONS_USER_LIMIT })] : [])
      .find((g) => !g.allowed) ??
    [checkRateLimit({ key: rateKey('questions-ip', ip), ...QUESTIONS_IP_LIMIT })].find((g) => !g.allowed)
  if (blocked) {
    return NextResponse.json(
      { error: 'Too many requests', code: QUESTIONS_RATE_LIMITED, message: QUESTIONS_RATE_LIMITED_MESSAGE },
      { status: 429, headers: { 'Retry-After': String(blocked.retryAfterSec), 'Cache-Control': 'private, no-store' } },
    )
  }

  const sb = getServiceClient()
  const sp = req.nextUrl.searchParams

  const rawLimit = sp.get('limit')
  const parsedLimit = Number.parseInt(rawLimit || '1', 10)
  const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(parsedLimit, 200)) : 1
  const listMode = sp.get('list') === '1'
  const listOffset = Math.max(0, Number.parseInt(sp.get('offset') || '0', 10) || 0)
  const limitExplicit = rawLimit !== null
  const countOnlyRaw = sp.get('countOnly')
  const countOnly = countOnlyRaw === '1' || countOnlyRaw === 'true'

  const mcqOnly = sp.get('mcqOnly') === '1' || sp.get('mcqOnly') === 'true'
  // UX-PRA-64: /flashcards asks for recall-able cards only. Applied on the
  // review-due and random paths (the ones /flashcards uses); a batch is read
  // so a run of multi-answer rows never ends in a false "Alles wiederholt".
  const flashcardMode = sp.get('flashcard') === '1'
  const cardBatch = flashcardMode ? Math.min(30, Math.max(limit * 8, 8)) : limit

  const filters: FilterParams = {
    examSource: sp.get('examSource') || DEFAULT_EXAM_SOURCE,
    topic: sp.get('topic'),
    topics: parseCsv(sp.get('topics')),
    part: sp.get('part') as 'sip4' | 'sip5' | null,
    tag: sp.get('tag'),
    tags: parseCsv(sp.get('tags')),
    tagsAny: parseCsv(sp.get('tagsAny')),
    search: sp.get('search'),
    ids: parseIdsCsv(sp.get('ids')),
    excludeIds: parseIdsCsv(sp.get('excludeIds')),
    examDateFrom: sp.get('examDateFrom'),
    examDateTo: sp.get('examDateTo'),
    practiceMode: parsePracticeMode(sp.get('practiceMode')),
    examYear: sp.get('examYear'),
  }

  // ── Free-tier gating (Lock 2026-04-23) ───────────────────────────
  // Resolve the caller's tier from the verified session token (S-1).
  // Unauthenticated guests are treated as free. Admin + active-Pro pass
  // through unchanged.
  //
  // Free-tier rules:
  //   - practiceMode='review' (spaced repetition) → 402
  //   - practiceMode='wrong'  (requires full history) → 402
  //   - all other fetches are INTERSECTED with the 150-question free
  //     slice for the requested exam_type. When the intersection is
  //     empty (free user has exhausted the slice), we return
  //     { paywallHit: true, seen, limit } as a 200 so the client can
  //     render the upgrade prompt.
  const resolved = await resolveTier(req, sb)
  // T0g: never a free guest for a signed-in caller whose tier is unknown.
  if ('unavailable' in resolved) return dbUnavailableResponse()
  const authed = resolved
  const userId = authed.userId
  // 2026-04-24: admin role overrides tier. /admin/ operators (role='admin'
  // but possibly tier='free' if they never subscribed) bypass the 150Q
  // free-slice gate so they can audit question content unconstrained.
  const free = authed.role === 'admin' ? false : isFreeTier(authed.tier, authed.tierExpiresAt)

  if (free) {
    // Pro-only practice modes come from the entitlements matrix (UX-GLOBAL-19,
    // pick-free-features A); respond 402 so the UI can open its gate in place.
    const gatedFeature = featureForPracticeMode(filters.practiceMode)
    if (gatedFeature && !canUse(gatedFeature, authed.userId ? 'free' : 'guest')) {
      const gate = FEATURE_GATE[gatedFeature] ?? 'qbank_limit'
      await logFreeCapHit(sb, {
        userId: authed.userId,
        gate,
        route: '/api/questions',
        examType: filters.examSource || null,
        surface: 'quiz',
        trigger: 'practice_mode',
      })
      return NextResponse.json(
        {
          error: 'Pro only',
          upgradeRequired: true,
          gate,
        },
        { status: 402 }
      )
    }
  }

  // a24: the any-of tag filter is only honoured on the blueprint/random paths; personal
  // history modes run through a database function without it, so refuse the mix.
  if (filters.tagsAny.length > 0 && ['unseen', 'wrong', 'review'].includes(filters.practiceMode)) {
    return NextResponse.json({ error: 'tagsAny cannot be combined with this practice mode' }, { status: 400 })
  }

  // Personal modes must never degrade to random questions when identity or
  // history is unavailable. resolveTier fails closed during DB/auth errors.
  if (['unseen', 'wrong', 'review'].includes(filters.practiceMode) && !authed.userId) {
    return NextResponse.json({ error: 'Your study history could not be verified. Please retry.' }, { status: 503 });
  }

  // Helper: apply mcqOnly filter (questions must have structured choices JSONB, not null)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const withMcq = (q: any) => mcqOnly ? q.not('choices', 'is', null) : q

  // The exam_type a free request resolves to. The free gate is always
  // per-exam-type: a user at 150/150 on Kenntnisprüfung must still get
  // Pharma. 'all'/unset falls back to the default exam so we never ship
  // free users an unbounded cross-exam result.
  // An unknown exam value falls back to the default exam (as the row filter
  // does), so it never reads as an empty set and a false wall.
  const resolveFreeExam = (): string => normalizeExam(filters.examSource) ?? DEFAULT_EXAM_SOURCE

  // 2026-10-02: every free-quota wall now leaves a server event
  // (`paywall_hit`, throttled per user/exam/hour); it was invisible.
  const capHitResponse = async (body: Record<string, unknown>) => {
    await logFreeCapHit(sb, {
      userId: authed.userId,
      gate: 'qbank_limit',
      route: '/api/questions',
      examType: resolveFreeExam(),
      seen: typeof body.seen === 'number' ? body.seen : null,
    })
    return NextResponse.json(body)
  }

  // Free access for the current exam (rule in src/lib/free-set.ts), read
  // once per request: readable = the free set plus already-answered
  // questions of the old slice; capped (>= 150 distinct free answers) =
  // answered free questions only. The set is committed data, so it cannot be
  // "unavailable"; a failed history read returns no answers (no cap, no
  // legacy questions), keeping exposure inside the new set. An unavailable
  // database throws (a-db-relief-1) and withDbUnavailable answers 503.
  let freeAccessPromise: Promise<FreeAccess> | null = null
  const getFreeAccess = (): Promise<FreeAccess> =>
    (freeAccessPromise ??= loadFreeAccess(sb, authed.userId, resolveFreeExam()))

  // The topics a request is scoped to (topics > topic > exam part), or null.
  const requestedTopics = (): string[] | null => {
    let topics = filters.topics.length > 0
      ? filters.topics
      : filters.topic && filters.topic !== 'random'
        ? [filters.topic]
        : null
    if (filters.part && VIENNA_EXAM_PARTS[filters.part]) {
      const partTopics = VIENNA_EXAM_PARTS[filters.part]
      topics = topics ? topics.filter((topic) => partTopics.includes(topic)) : partTopics
    }
    return topics
  }

  // A free selection came back empty. The "all free questions used" wall
  // (paywallHit) is honest only when the learner has answered every active
  // question of the free set or is capped; otherwise the selection simply
  // holds no free question (yet): say so and name up to three topics that
  // still have free questions (a-free-set issue 1).
  const freeEmptyResponse = async (access: FreeAccess) => {
    if (access.capped) {
      return capHitResponse({ paywallHit: true, seen: Math.min(access.counted, FREE_TIER_QUESTIONS_PER_EXAM), limit: FREE_TIER_QUESTIONS_PER_EXAM })
    }
    const topicOf = await loadFreeSetLive(sb, resolveFreeExam())
    // A tag, date, year or search filter can empty a topic that still has free
    // questions: then the reason is "other", never "all_seen".
    const otherFilter = filters.tags.length > 0 || Boolean(filters.tag) || filters.tagsAny.length > 0 || Boolean(filters.search) ||
      Boolean(filters.examDateFrom) || Boolean(filters.examDateTo) || Boolean(filters.examYear)
    const result = classifyFreeEmpty({ topicOf, answered: access.answered, requestedTopics: otherFilter ? null : requestedTopics() })
    if (result.exhausted) {
      return capHitResponse({ paywallHit: true, seen: Math.min(access.counted, FREE_TIER_QUESTIONS_PER_EXAM), limit: FREE_TIER_QUESTIONS_PER_EXAM })
    }
    return NextResponse.json({
      freeTopicEmpty: true,
      reason: result.reason,
      topics: result.topics,
      freeLeft: result.left,
      limit: FREE_TIER_QUESTIONS_PER_EXAM,
    })
  }

  // countOnly short-circuit — returns { count } without question payloads.
  // For free users, the "count" is capped at the intersection of the
  // caller's filters with the free slice, so UI counts don't promise
  // thousands of questions that the free user can't actually draw.
  if (countOnly) {
    let cq = sb.from('questions').select('id', { count: 'exact', head: true }).eq('is_active', true)
    cq = applyFilters(cq, filters)
    cq = withMcq(cq)
    if (free) {
      const access = await getFreeAccess()
      // Durable cap: a capped free user has consumed their allowance, so
      // the available-NEW count is 0. Report it honestly (with capped:true)
      // so the UI can render "150/150" rather than promising more.
      if (access.capped) {
        return capHitResponse({
          count: 0,
          freeTier: true,
          capped: true,
          seen: Math.min(access.counted, FREE_TIER_QUESTIONS_PER_EXAM),
          limit: FREE_TIER_QUESTIONS_PER_EXAM,
        })
      }
      if (access.readable.length === 0) {
        return NextResponse.json({ count: 0, freeTier: true })
      }
      cq = cq.in('id', access.readable)
    }
    const { count, error } = await cq
    if (error) {
      captureServerError(error, { route: '/api/questions', phase: 'select' })
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({
      count: count || 0,
      ...(free ? { freeTier: true, limit: FREE_TIER_QUESTIONS_PER_EXAM } : {}),
    })
  }

  // Explicit selection mode (ids) returns matching questions directly, skipping spaced-rep.
  // For free users we intersect requested ids with the free slice — a free user
  // linking to a question id they're not allowed to see gets nothing.
  if (filters.ids.length > 0) {
    if (free) {
      // Only readable ids survive: the free set, answered old-slice
      // questions, and once capped answered free questions only (a deep
      // link to an unseen id never consumes new content past the cap).
      const access = await getFreeAccess()
      const readable = new Set(access.readable)
      filters.ids = filters.ids.filter((id) => readable.has(id))
      if (filters.ids.length === 0) {
        if (access.capped) {
          return capHitResponse({
            paywallHit: true,
            seen: Math.min(access.counted, FREE_TIER_QUESTIONS_PER_EXAM),
            limit: FREE_TIER_QUESTIONS_PER_EXAM,
          })
        }
        // A linked question outside the free set is part of Pro; that is
        // not the "all free questions used" wall.
        const topicOf = await loadFreeSetLive(sb, resolveFreeExam())
        const result = classifyFreeEmpty({ topicOf, answered: access.answered, requestedTopics: null })
        return NextResponse.json({
          freeTopicEmpty: true,
          reason: 'other',
          topics: result.topics,
          freeLeft: result.left,
          limit: FREE_TIER_QUESTIONS_PER_EXAM,
        })
      }
    }
    // M1: at most QUESTIONS_IDS_MAX ROWS per call for non-admin callers. The ids
    // are not sliced: a bookmarks exam with a topic or exam filter must still
    // find its matches among all bookmarks (review finding), so only the row limit bites.
    const matching = (columns: string) => withMcq(applyFilters(sb.from('questions').select(columns).eq('is_active', true), filters))
    // When no explicit limit is passed, return all matching ids (capped at QUESTIONS_IDS_MAX, 500 for admin).
    const effectiveLimit = limitExplicit ? limit : filters.ids.length
    // A batch smaller than its pool (an exam from saved questions) is drawn at
    // random. The quiz asks for one row at a time and mostly serves every id it
    // was handed, so it asks for the extra read only for a round cut from more.
    const drawRandom = limitExplicit && filters.ids.length > limit && (limit > 1 || sp.get('draw') === 'random')
    const { data, error } = drawRandom
      ? await randomRows(sb, matching, limit)
      : await matching('*').limit(Math.min(effectiveLimit, authed.role === 'admin' ? 500 : QUESTIONS_IDS_MAX))
    if (error) {
      captureServerError(error, { route: '/api/questions', phase: 'select' })
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json(attachOptions(data || []))
  }

  // Curated opening (a-free-set issue 13): a learner with no answer in this
  // bank gets the build's five shorter, mid-difficulty questions across
  // topics first (inside the free set, so free access is unchanged), then the
  // normal order. Only for an unfiltered practice draw of one bank.
  if (
    userId && !userId.startsWith('guest_') &&
    (filters.practiceMode === 'unseen' || filters.practiceMode === 'all') &&
    !listMode && !flashcardMode && !hasNarrowingFilter(filters)
  ) {
    const opening = await openingQuestions(sb, {
      userId,
      exam: free ? resolveFreeExam() : normalizeExam(filters.examSource),
      excludeIds: filters.excludeIds,
      freeAccess: free ? await getFreeAccess() : null,
      limit,
      mcqOnly,
    })
    if (opening && opening.length > 0) return NextResponse.json(attachOptions(opening))
  }

  // New-question mode selects from the learner's distinct unseen pool in
  // Postgres. Do not serialize the full answer history into a REST filter:
  // deep histories otherwise exceed URL limits and old questions return.
  if (['unseen', 'wrong', 'review'].includes(filters.practiceMode) && userId && !userId.startsWith('guest_')) {
    const topics = requestedTopics()
    const tags = filters.tags.length > 0 ? filters.tags : filters.tag ? [filters.tag] : null
    const examDates = filters.examDateFrom || filters.examDateTo
      ? buildMonthRange(filters.examDateFrom, filters.examDateTo)
      : null
    const examYear = filters.examYear && /^\d{4}$/.test(filters.examYear)
      ? [...Array.from({ length: 12 }, (_, i) => `${filters.examYear}-${String(i + 1).padStart(2, '0')}`), filters.examYear]
      : null
    const normalizedExam = filters.examSource === 'SIP' ? 'kenntnispruefung' : filters.examSource
    const examTypes = free
      ? [resolveFreeExam()]
      : !normalizedExam || normalizedExam === 'all'
        ? EXAM_SOURCE_IDS
        : [EXAM_SOURCE_IDS.includes(normalizedExam as (typeof EXAM_SOURCE_IDS)[number]) ? normalizedExam : DEFAULT_EXAM_SOURCE]
    let allowedIds: number[] | null = null
    let freeAccess: FreeAccess | null = null
    if (free) {
      freeAccess = await getFreeAccess()
      if (freeAccess.capped || freeAccess.readable.length === 0) return freeEmptyResponse(freeAccess)
      allowedIds = freeAccess.readable
    }

    // UX-PRA-55: "Meine Fehler wiederholen" practises open mistakes only
    // (?open=1), from the same rule as /mistakes. Before the a23 changeset
    // is applied the all-time wrong pool below answers instead.
    if (filters.practiceMode === 'wrong' && sp.get('open') === '1' && !listMode) {
      // Oldest miss first (a promise to learners, 10 Dec). A question whose next right
      // answer does not count yet waits and stays out, or every new round would start
      // with the ones answered right today. If that read fails, the round is served
      // with them: never an empty or broken one.
      const excluded = new Set(filters.excludeIds)
      const filtered = hasRowFilter(filters) || mcqOnly
      const now = Date.now()
      const recentRead = readRecentRight(sb, userId, now)
      let right: RecentRight = new Map()
      const waiting = new Map<number, number>()
      const { rows: openRows, error: openError, capped } = await readOldestOpenMistakes(
        async (offset, pageLimit) => {
          const [page, recent] = await Promise.all([
            sb.rpc('get_mistake_rows', {
              p_user_id: userId,
              p_exam_types: examTypes,
              p_topics: topics,
              p_state: 'open',
              p_offset: offset,
              p_limit: pageLimit,
            }),
            recentRead,
          ])
          right = recent.right
          return page
        },
        {
          wanted: Math.min(limit, 200),
          everything: filtered,
          usable: (row) => {
            if (row.is_active !== true || excluded.has(Number(row.question_id))) return false
            const until = waitingUntil(row, right, now)
            if (until !== null) waiting.set(Number(row.question_id), until)
            return until === null
          },
        },
      )
      const { error: recentError } = await recentRead
      if (recentError) captureServerError(recentError, { route: '/api/questions', phase: 'open-mistakes-waiting' })
      if (capped) captureServerError(new Error('open mistakes cap reached'), { route: '/api/questions', phase: 'open-mistakes-cap' })
      if (openError && !isMissingRuleError(openError)) {
        captureServerError(openError, { route: '/api/questions', phase: 'open-mistakes' })
        return NextResponse.json({ error: 'Could not load your mistakes. Please retry.' }, { status: 503 })
      }
      if (!openError) {
        const openIds = openRows.map((row) => Number(row.question_id))
        const passFilter = async (ids: number[]) => {
          const { data, error } = await withMcq(applyFilters(sb.from('questions').select('id').in('id', ids).eq('is_active', true), filters))
          return { kept: new Set(((data || []) as { id: number }[]).map((row) => Number(row.id))), error }
        }
        // Nothing left to serve: when that is only because questions wait, the
        // answer says how many and when the next one counts.
        const nothingReady = async () => {
          let ids = [...waiting.keys()]
          if (filtered) {
            const matching: number[] = []
            for (let from = 0; from < ids.length; from += OPEN_MISTAKE_CHUNK) {
              const { kept, error } = await passFilter(ids.slice(from, from + OPEN_MISTAKE_CHUNK))
              if (error) captureServerError(error, { route: '/api/questions', phase: 'open-mistakes-waiting' })
              matching.push(...kept)
            }
            ids = matching
          }
          if (ids.length === 0) return NextResponse.json([])
          return NextResponse.json([], {
            headers: {
              [MISTAKES_WAITING_HEADER]: String(ids.length),
              [MISTAKES_NEXT_AT_HEADER]: new Date(Math.min(...ids.map((id) => waiting.get(id)!))).toISOString(),
            },
          })
        }
        if (openIds.length === 0) return nothingReady()
        // The rule above already applied the bank, the topics and the active state,
        // so a round takes its first ids. Only a tag, date, search or MCQ filter can
        // still drop a question: then ids (never full rows) are read in chunks of
        // 200, oldest first, until the round is full, so a long list never becomes
        // one very long URL and a filter never empties a pool with matches. Full
        // rows load for the round only: the quiz asks for one question at a time.
        const wanted = Math.min(limit, 200)
        let roundIds = openIds.slice(0, wanted)
        if (filtered) {
          roundIds = []
          for (let from = 0; from < openIds.length && roundIds.length < wanted; from += OPEN_MISTAKE_CHUNK) {
            const chunk = openIds.slice(from, from + OPEN_MISTAKE_CHUNK)
            const { kept, error } = await passFilter(chunk)
            if (error) {
              captureServerError(error, { route: '/api/questions', phase: 'open-mistakes-select' })
              return NextResponse.json({ error: 'Could not load your mistakes. Please retry.' }, { status: 503 })
            }
            roundIds.push(...chunk.filter((id) => kept.has(id)))
          }
          if (roundIds.length === 0) return nothingReady()
        }
        const { data: ordered, error: roundError } = await rowsInOrder(sb, roundIds.slice(0, wanted))
        if (roundError) {
          captureServerError(roundError, { route: '/api/questions', phase: 'open-mistakes-select' })
          return NextResponse.json({ error: 'Could not load your mistakes. Please retry.' }, { status: 503 })
        }
        return NextResponse.json(attachOptions(ordered))
      }
    }

    // "Heute fällig" round: the reviews Home and the study reminder count (due
    // by the end of the Vienna day), most overdue first. The function below
    // compares with the current instant and orders by id; it keeps list pages.
    if (filters.practiceMode === 'review' && !listMode) {
      const { data, error } = await dueQuestions(sb, userId, filters, mcqOnly, Math.min(limit, 200))
      if (error) {
        captureServerError(error, { route: '/api/questions', phase: 'due-reviews' })
        return NextResponse.json({ error: 'Could not load your question history. Please retry.' }, { status: 503 })
      }
      return NextResponse.json(attachOptions(data))
    }

    const { data: candidateRows, error: candidateError } = await sb.rpc(
      'get_study_question_ids',
      {
        p_user_id: userId,
        p_mode: filters.practiceMode,
        p_offset: listMode ? listOffset : 0,
        p_exam_types: examTypes,
        p_topics: topics,
        p_tags: tags,
        p_exam_dates: examDates,
        p_exam_year: examYear,
        p_search: filters.search,
        p_mcq_only: mcqOnly,
        p_exclude_ids: filters.excludeIds,
        p_allowed_ids: allowedIds,
        p_limit: Math.min(limit, 200),
        // Fresh mix (a-unseen-mix-build-1214): the argument is sent only while the flag is on,
        // so the route also works before the migration is applied; list pages never mix.
        ...(process.env.UNSEEN_FRESH_MIX_ENABLED === 'true' && filters.practiceMode === 'unseen' && !listMode
          ? { p_fresh_mix: true }
          : {}),
      },
    )
    if (candidateError) {
      captureServerError(candidateError, { route: '/api/questions', phase: 'unseen-history' })
      return NextResponse.json({ error: 'Could not load your question history. Please retry.' }, { status: 503 })
    }
    const candidateIds: number[] = ((candidateRows || []) as { question_id: number }[])
      .map((row) => Number(row.question_id))
    if (candidateIds.length === 0) {
      // A free learner's empty unseen selection is never "all covered" by
      // itself: either the topic has no free question or they did them all.
      if (freeAccess && !listMode) return freeEmptyResponse(freeAccess)
      return NextResponse.json([])
    }
    let unseenQuery = sb.from('questions').select('*').in('id', candidateIds)
    unseenQuery = applyFilters(unseenQuery, filters)
    unseenQuery = withMcq(unseenQuery)
    const { data, error } = await unseenQuery.limit(Math.min(limit, 200))
    if (error) {
      captureServerError(error, { route: '/api/questions', phase: 'unseen-select' })
      return NextResponse.json({ error: 'Could not load an unseen question. Please retry.' }, { status: 503 })
    }
    const order = new Map(candidateIds.map((id, index) => [id, index]))
    const orderedData = (data || []).sort(
      (a, b) => (order.get(Number(a.id)) ?? 0) - (order.get(Number(b.id)) ?? 0),
    )
    return NextResponse.json(attachOptions(orderedData))
  }

  // Search mode: text search across question + answer columns. This follows
  // practice-mode filtering so unseen + search and wrong + search retain the
  // requested history rule.
  if (filters.search) {
    const access = free ? await getFreeAccess() : null
    if (access && access.readable.length === 0) return NextResponse.json([])
    const matching = (columns: string) => {
      const query = withMcq(applyFilters(sb.from('questions').select(columns).eq('is_active', true), filters))
      return access ? query.in('id', access.readable) : query
    }
    // 30 hits are the search dialog's cap. An exam (Pro) gets the size it asked
    // for, drawn at random from all hits.
    const { data, error } = filters.practiceMode === 'exam' && !free
      ? await randomRows(sb, matching, limit)
      : await matching('*').limit(Math.min(limit, 30))
    if (error) {
      captureServerError(error, { route: '/api/questions', phase: 'select' })
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json(attachOptions(data || []))
  }

  // If real user (not guest) AND Pro, prioritize spaced-repetition review
  // questions — but still respect topic/part/mcqOnly filters so the user
  // gets reviews from the subject they selected, not random other topics.
  //
  // Free users are skipped here entirely. Their practiceMode='review' is
  // already 402'd above; for practiceMode='all' we don't interject with
  // SR-due questions because the spaced-rep scheduler is itself a Pro
  // feature.
  let reviewSkipped: { skippedIds: number[]; skipped: { multi: number; option_dependent: number } } | null = null
  if (filters.practiceMode === 'all' && userId && !userId.startsWith('guest_') && !free) {
    // UX-STU-21: the topic filter runs before the cut, so another subject's due
    // cards never hide this topic's reviews. A failed read falls through to the draw.
    const { data } = await dueQuestions(sb, userId, filters, mcqOnly, cardBatch)
    if (data.length > 0) {
      if (!flashcardMode) return NextResponse.json(attachOptions(data))
      const split = splitFlashcards(attachOptions(data))
      if (split.cards.length > 0) return flashcardResponse(split.cards.slice(0, limit), split)
      // Every due card needs its options: report them with the random batch
      // so the page excludes them instead of re-reading them each time.
      reviewSkipped = split
    }
  }

  // Get count for random offset. Free-tier users only draw from the
  // 150-question slice, so we count + range within it.
  let countQuery = sb.from('questions').select('id', { count: 'exact', head: true }).eq('is_active', true)
  countQuery = applyFilters(countQuery, filters)
  countQuery = withMcq(countQuery)
  let freeSliceIds: number[] | null = null
  let randomFreeAccess: FreeAccess | null = null
  if (free) {
    // Durable cap: a free user who has answered >= 150 distinct free
    // questions in this exam type is walled from NEW questions. The random
    // path serves practice draws, so when capped we wall here. (A capped
    // learner can still RE-READ an answered question via the explicit-ids
    // path above.)
    randomFreeAccess = await getFreeAccess()
    if (randomFreeAccess.capped || randomFreeAccess.readable.length === 0) {
      return freeEmptyResponse(randomFreeAccess)
    }
    freeSliceIds = randomFreeAccess.readable
    countQuery = countQuery.in('id', freeSliceIds)
  }
  const { count, error: countError } = await countQuery
  // A failed or timed-out count must not read as "nothing left": for a free
  // learner that path below answers with a paywall.
  if (countError) {
    captureServerError(countError, { route: '/api/questions', phase: 'random-count' })
    return NextResponse.json(
      { error: 'Questions are temporarily unavailable. Please retry.', retryable: true },
      { status: 503 }
    )
  }

  if (!count) {
    // An empty free selection: the wall only when the free set is really
    // used up, otherwise "this topic has no free question (left)".
    if (randomFreeAccess) return freeEmptyResponse(randomFreeAccess)
    return NextResponse.json([])
  }

  const randomBatch = async (size: number) => {
    const offset = Math.floor(Math.random() * Math.max(1, count - size))
    let query = sb.from('questions').select('*').eq('is_active', true)
    query = applyFilters(query, filters)
    query = withMcq(query)
    if (free && freeSliceIds) {
      query = query.in('id', freeSliceIds)
    }
    return query.range(offset, offset + size - 1)
  }

  if (flashcardMode) {
    // Up to three random batches; the skipped ids come back so the page adds
    // them to excludeIds and never pays a round trip per skipped card.
    const total = {
      cards: [] as Record<string, unknown>[],
      skippedIds: [...(reviewSkipped?.skippedIds ?? [])],
      skipped: { multi: reviewSkipped?.skipped.multi ?? 0, option_dependent: reviewSkipped?.skipped.option_dependent ?? 0 },
    }
    for (let attempt = 0; attempt < 3 && total.cards.length === 0; attempt += 1) {
      const { data, error } = await randomBatch(cardBatch)
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      const split = splitFlashcards(attachOptions(data || []))
      total.cards = split.cards
      for (const id of split.skippedIds) if (!total.skippedIds.includes(id)) total.skippedIds.push(id)
      total.skipped.multi += split.skipped.multi
      total.skipped.option_dependent += split.skipped.option_dependent
      if (count <= cardBatch) break
    }
    return flashcardResponse(total.cards.slice(0, limit), total)
  }

  const { data, error } = await randomBatch(limit)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(attachOptions(data || []))
}

type QuestionRows = { data: Record<string, unknown>[]; error: { message: string } | null }

/** Full question rows in the order of `ids`. */
async function rowsInOrder(sb: ReturnType<typeof getServiceClient>, ids: number[]): Promise<QuestionRows> {
  if (ids.length === 0) return { data: [], error: null }
  const { data, error } = await sb.from('questions').select('*').in('id', ids)
  if (error) return { data: [], error }
  const order = new Map(ids.map((id, index) => [id, index]))
  const rows = (data || []) as Record<string, unknown>[]
  return { data: rows.sort((a, b) => (order.get(Number(a.id)) ?? 0) - (order.get(Number(b.id)) ?? 0)), error: null }
}

/**
 * Due reviews: the most overdue first, then the lowest ease, then the id
 * (orderDueRows). The schedule is joined to the filtered questions on ids only,
 * so the whole backlog counts and full rows load for `size` questions.
 */
async function dueQuestions(
  sb: ReturnType<typeof getServiceClient>,
  userId: string,
  filters: FilterParams,
  mcqOnly: boolean,
  size: number,
): Promise<QuestionRows> {
  let query = applyFilters(
    sb
      .from('user_question_progress')
      .select('question_id, questions!inner(id)')
      .eq('user_id', userId)
      .lt('next_review_at', dueBefore(new Date()))
      .eq('questions.is_active', true),
    filters,
    'questions',
  )
  if (mcqOnly) query = query.not('questions.choices', 'is', null)
  const { data, error } = await query
    .order('next_review_at', { ascending: true })
    .order('ease_factor', { ascending: true })
    .order('question_id', { ascending: true })
    .limit(size)
  if (error) return { data: [], error }
  return rowsInOrder(sb, ((data || []) as { question_id: number }[]).map((row) => Number(row.question_id)))
}

/**
 * `n` random rows of a selection. A LIMIT without an order returns the same
 * first rows every time, so the matching ids are read first (PostgREST hands
 * out at most 1000), then only the drawn rows, in drawn order.
 */
async function randomRows(
  sb: ReturnType<typeof getServiceClient>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  matching: (columns: string) => any,
  n: number,
): Promise<QuestionRows> {
  const { data, error } = await matching('id')
  if (error) return { data: [], error }
  return rowsInOrder(sb, shuffle(((data || []) as { id: number }[]).map((row) => Number(row.id))).slice(0, n))
}

/** Any filter beyond the bank itself (topic, part, tags, dates, search, ids). */
function hasNarrowingFilter(p: FilterParams): boolean {
  return p.topics.length > 0 || (Boolean(p.topic) && p.topic !== 'random') || Boolean(p.part) || p.ids.length > 0 || hasRowFilter(p)
}

/** A filter on the question's own fields: tags, exam dates or a search term. */
function hasRowFilter(p: FilterParams): boolean {
  return Boolean(p.tag) || p.tags.length > 0 || p.tagsAny.length > 0 || Boolean(p.search) ||
    Boolean(p.examDateFrom) || Boolean(p.examDateTo) || Boolean(p.examYear)
}

/** The single bank a request names, or null for 'all' / unknown. */
function normalizeExam(examSource: string | null): string | null {
  const normalized = examSource === 'SIP' ? 'kenntnispruefung' : examSource
  return normalized && (EXAM_SOURCE_IDS as string[]).includes(normalized) ? normalized : null
}

/**
 * The next curated opening questions, or null when the learner already has
 * an answer in this bank outside the opening (normal order applies), every
 * opening question is answered or excluded, or a read fails (fall through to
 * the normal draw). Cheap by construction: a session that already had a
 * non-opening question, or a learner known to be past the opening, skips the
 * reads; otherwise one indexed lookup over the five opening ids and one
 * "any other answer in this bank" probe with LIMIT 1.
 */
async function openingQuestions(
  sb: ReturnType<typeof getServiceClient>,
  args: { userId: string; exam: string | null; excludeIds: number[]; freeAccess: FreeAccess | null; limit: number; mcqOnly: boolean },
): Promise<Record<string, unknown>[] | null> {
  if (!args.exam) return null
  const opening = freeOpeningIds(args.exam)
  if (opening.length === 0) return null
  const key = `${args.userId}:${args.exam}`
  if (isOpeningDone(key)) return null
  const openingSet = new Set(opening)
  if (args.excludeIds.some((id) => !openingSet.has(id))) return null
  // A free learner's answers inside the free universe are already loaded.
  if (args.freeAccess && Array.from(args.freeAccess.answered).some((id) => !openingSet.has(id))) {
    markOpeningDone(key)
    return null
  }
  const readable = args.freeAccess ? new Set(args.freeAccess.readable) : null
  const excluded = new Set(args.excludeIds)
  let next = opening.filter((id) => !excluded.has(id) && (!readable || readable.has(id)))
  if (next.length === 0) return null
  const [other, answeredOpening] = await Promise.all([
    sb
      .from('answer_history')
      .select('question_id, questions!inner(exam_type)')
      .eq('user_id', args.userId)
      .eq('questions.exam_type', args.exam)
      .not('question_id', 'in', `(${opening.join(',')})`)
      .limit(1),
    sb.from('answer_history').select('question_id').eq('user_id', args.userId).in('question_id', [...opening]),
  ])
  if (other.error || answeredOpening.error) return null
  if ((other.data ?? []).length > 0) {
    markOpeningDone(key)
    return null
  }
  const answered = new Set(((answeredOpening.data ?? []) as { question_id: number }[]).map((r) => Number(r.question_id)))
  next = next.filter((id) => !answered.has(id))
  if (next.length === 0) {
    markOpeningDone(key)
    return null
  }
  let query = sb.from('questions').select('*').in('id', next).eq('is_active', true).eq('exam_type', args.exam)
  if (args.mcqOnly) query = query.not('choices', 'is', null)
  const { data, error: rowsError } = await query
  if (rowsError || !data || data.length === 0) return null
  const order = new Map(opening.map((id, index) => [id, index]))
  return (data as Record<string, unknown>[])
    .sort((a, b) => (order.get(Number(a.id)) ?? 0) - (order.get(Number(b.id)) ?? 0))
    .slice(0, Math.max(1, Math.min(args.limit, opening.length)))
}

/** Flashcard batch: the cards plus what the eligibility rules removed. */
function flashcardResponse(
  cards: Record<string, unknown>[],
  split: { skippedIds: number[]; skipped: { multi: number; option_dependent: number } },
) {
  const res = NextResponse.json(cards)
  res.headers.set(FLASHCARD_HEADERS.skippedIds, split.skippedIds.slice(0, 100).join(','))
  res.headers.set(FLASHCARD_HEADERS.multi, String(split.skipped.multi))
  res.headers.set(FLASHCARD_HEADERS.optionDependent, String(split.skipped.option_dependent))
  if (split.skippedIds.length > 0) {
    console.info('[questions] flashcard eligibility skipped', split.skipped)
  }
  return res
}

/** Attach shuffled MCQ options + n_correct to each question. image_url comes from DB. */
function attachOptions(questions: Record<string, unknown>[]) {
  return questions.map((q) => {
    const answer = (q.answer as string) || ''
    const topic = (q.topic as string) || ''
    const question = (q.question as string) || ''
    const storedDistractors = (q.distractors as string[]) || []
    const storedChoices = q.choices as StoredChoice[] | null | undefined

    let options
    let nCorrect = 0
    if (Array.isArray(storedChoices) && storedChoices.length >= 2) {
      // New path: structured choices from Anki re-import (preserves multi-correct)
      // Placeholder options are hidden at render time (see filterDisplayableChoices).
      // n_correct MUST be derived from the same filtered set the user actually
      // sees, otherwise a multi-select question can demand more correct answers
      // than there are options on screen and become unanswerable.
      options = buildMCQFromChoices(storedChoices, q.explanation)
      nCorrect = filterDisplayableChoices(storedChoices).filter(c => c.correct).length
    } else if (storedDistractors.length >= 3) {
      // Legacy path: single correct + stored distractors
      options = buildMCQFromStored(answer, storedDistractors)
      nCorrect = 1
    } else {
      const wrong = generateWrongOptions(question, answer, topic)
      options = buildMCQOptions(answer, wrong)
      nCorrect = options ? 1 : 0
    }

    // options: null → open-answer mode
    return { ...q, options, n_correct: nCorrect }
  })
}

async function handlePOST(req: NextRequest) {
  const sb = getServiceClient()
  const body = await req.json()
  const { action, examSource } = body

  if (action === 'topics') {
    // Use the get_topic_counts() RPC function to bypass the Supabase REST
    // 1000-row limit. The function does GROUP BY server-side and returns
    // at most ~15 rows (one per topic). Read through the shared Data Cache
    // (getTopicCountsCached, 2026-10-10; 24 h since a-db-relief-1).
    const normalized = !examSource || examSource === 'SIP'
      ? DEFAULT_EXAM_SOURCE
      : examSource

    const { data, error } = await getTopicCountsCached(
      sb,
      normalized === 'all' ? null : normalized
    )

    if (error) {
      captureServerError(error, { route: '/api/questions', method: 'POST', phase: 'topics-rpc' })
      return NextResponse.json([], { status: 500 })
    }

    const results = (data || [])
      .filter((r: { topic: string; count: number }) => r.count > 0)
      .map((r: { topic: string; count: number }) => ({ topic: r.topic, count: Number(r.count) }))

    return NextResponse.json(results)
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}

export const GET = withDbUnavailable(handleGET);
export const POST = withDbUnavailable(handlePOST);
