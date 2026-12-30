/**
 * Shared fakes of the a-chat-credits tests: the chat and usage handlers over the in-memory ledger.
 * No network and no model call: every answer is scripted.
 */
import { AiEmptyText, AiRefusal, AiTimeout, AiUpstream } from "@/lib/ai/anthropic";
import { handleMentorChat, type ChatHandlerDeps } from "@/app/api/mentor/chat/handler";
import { handleMentorUsage, type UsageHandlerDeps } from "@/app/api/mentor/usage/handler";
import type { ConversationStore } from "@/lib/mentor/conversation";
import type { MentorChatResultResponse, MentorSseEvent } from "@/lib/mentor/contract";
import type { MentorRequestStore } from "@/lib/mentor/requests";
import { createRunMentorTurn, type MentorAlert } from "@/lib/mentor/turn";
import { CONV, USER, config, makeDeps, usage, type Step } from "../mentor/core/helpers";
import type { MentorConfig } from "@/lib/mentor/config";

export { USER, usage, type Step };
export const REQ_A = "44444444-4444-4444-8444-444444444444";
export const REQ_B = "55555555-5555-4555-8555-555555555555";

function memoryRequests(): MentorRequestStore {
  const rows = new Map<string, MentorChatResultResponse>();
  return {
    async claim(u, req, id) {
      const key = u + req.client_request_id;
      const r = rows.get(key);
      if (r) return { claimed: false, result: r };
      rows.set(key, { status: "in_progress" });
      return { claimed: true, requestId: id };
    },
    async finish(u, id, r) { rows.set(u + id, typeof r === "string" ? { status: "error", error: r } : { status: "complete", final: r }); },
    async result(u, id) { return rows.get(u + id) ?? { status: "missing" }; },
  };
}

/** RPC fake: rate and spend answers only. An unlisted function is "not installed". */
export function rpc(over: Record<string, unknown> = {}) {
  const map: Record<string, unknown> = {
    mentor_reserved_attempt: { ok: true, day_used: 1, minute_used: 1 },
    ai_spend_month: 1_000_000,
    ai_spend_cap: 50_000_000,
    ...over,
  };
  const calls: string[] = [];
  return {
    calls,
    rpc(fn: string, args?: Record<string, unknown>) {
      calls.push(fn);
      if (!(fn in map)) return Promise.resolve({ data: null, error: { code: "PGRST202", message: `Could not find the function public.${fn}` } });
      const v = typeof map[fn] === "function" ? (map[fn] as (a?: Record<string, unknown>) => unknown)(args) : map[fn];
      return Promise.resolve(v instanceof Error ? { data: null, error: { message: v.message } } : { data: v, error: null });
    },
  };
}

export interface SetupOptions {
  grantMicro?: number;
  paidAccess?: boolean;
  /** Mentor env config (defaults: helpers.config, the switch off). */
  cfg?: Partial<MentorConfig>;
}

export function chatSetup(steps: Step[], opts: SetupOptions = {}, over: Partial<ChatHandlerDeps> = {}) {
  const env = makeDeps(steps, { grantMicro: opts.grantMicro ?? 500_000, cfg: opts.cfg });
  const tasks: Promise<unknown>[] = [];
  const alerts: string[] = [];
  const turnAlerts: MentorAlert[] = [];
  const rows: Array<Record<string, unknown>> = [];
  const client = rpc();
  const conversations: ConversationStore = {
    async resolve(_u, id) { return { conversationId: id ?? CONV, history: [], isNew: !id }; },
    async append() { return true; },
  };
  const deps: ChatHandlerDeps = {
    config: env.deps.config,
    requests: memoryRequests(),
    recordTurn: async (row) => { const { latency_ms: _latency, ...rest } = row; void _latency; rows.push(rest); },
    authenticate: async () => ({ ok: true, userId: USER, paidAccess: opts.paidAccess ?? true }),
    flag: async () => true,
    rpc: client,
    services: () => ({ brain: env.deps.brain, facts: env.deps.facts, wallet: env.deps.wallet }),
    meterFor: () => env.deps.meter,
    house: env.deps.house,
    conversations,
    canReadQuestion: async () => true,
    callClaude: env.deps.callClaude,
    clock: env.deps.clock,
    newRequestId: () => REQ_A,
    runTurn: createRunMentorTurn({ alert: (a) => { turnAlerts.push(a); } }),
    background: (t) => { tasks.push(t); },
    alert: (m) => { alerts.push(m); },
    ...over,
  };
  return { env, deps, tasks, alerts, turnAlerts, rows, client };
}

export type ChatSetup = ReturnType<typeof chatSetup>;

export const GOOD = { client_request_id: REQ_A, message: "Wie melde ich mich an?", lang: "de", mode: "facts" };

export function post(body: unknown = GOOD): Request {
  return new Request("http://localhost/api/mentor/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

export async function readEvents(res: Response): Promise<MentorSseEvent[]> {
  return (await res.text()).split("\n\n").filter((f) => f.startsWith("data: ")).map((f) => JSON.parse(f.slice(6)) as MentorSseEvent);
}

/** One message through the handler, to the end of its background task. */
export async function ask(s: ChatSetup, body: unknown = GOOD): Promise<{ status: number; body?: Record<string, unknown>; events?: MentorSseEvent[] }> {
  const res = await handleMentorChat(post(body), s.deps);
  if (res.status !== 200) return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  const events = await readEvents(res);
  await Promise.all(s.tasks);
  return { status: 200, events };
}

/** What was sent to the model, without the callback. */
export function sent(s: ChatSetup): Array<Record<string, unknown>> {
  return s.env.claude.calls.map((c) => { const { onMessageStart: _cb, ...rest } = c; void _cb; return JSON.parse(JSON.stringify(rest)) as Record<string, unknown>; });
}

export function usageDeps(opts: SetupOptions = {}, over: Partial<UsageHandlerDeps> = {}): UsageHandlerDeps {
  const env = makeDeps([], { grantMicro: opts.grantMicro ?? 500_000, cfg: opts.cfg });
  return {
    config: config(opts.cfg),
    env: {},
    authenticate: async () => ({ ok: true, userId: USER, paidAccess: opts.paidAccess ?? true }),
    flag: async () => true,
    rpc: rpc(),
    services: () => ({ brain: env.deps.brain, facts: env.deps.facts, wallet: env.deps.wallet }),
    clock: env.deps.clock,
    subscriptions: async () => [],
    activePackageIds: async () => new Set<string>(),
    alert: () => {},
    ...over,
  };
}

export async function readUsage(d: UsageHandlerDeps): Promise<Record<string, unknown>> {
  return (await (await handleMentorUsage(new Request("http://localhost/api/mentor/usage"), d)).json()) as Record<string, unknown>;
}

// ─── The scripted turns of the "switch off" golden (recorded on 6e1ebc312) ──

const TOOL: Step = { text: "", toolUses: [{ id: "t1", name: "get_dates" }], usage: usage(9_000, 300, { cache_creation_input_tokens: 12_000 }) };
const CUT: Step = { text: "Die Anmeldung läuft online. Danach", stopReason: "max_tokens", usage: usage(2_000, 1_500, { cache_read_input_tokens: 12_000 }) };
const ANSWER: Step = { text: "Online über das Portal.", usage: usage(2_100, 400, { cache_read_input_tokens: 12_000 }) };

export const GOLDEN_TURNS: ReadonlyArray<{ name: string; steps: () => Step[]; body?: Record<string, unknown>; grantMicro?: number }> = [
  { name: "one answer", steps: () => [ANSWER] },
  { name: "tool round, cut off, retried", steps: () => [TOOL, CUT, ANSWER] },
  { name: "partly replaced answer", steps: () => [{ text: "Die Gebühr beträgt 9999 Euro.", usage: usage(1_000, 200) }, { text: "Die Gebühr beträgt 9999 Euro.", usage: usage(1_000, 200) }] },
  { name: "safety refusal", steps: () => [{ throw: new AiRefusal("declined", { usage: usage(1_200, 40), stop_details: null, blocks: [], partialText: "" }) }] },
  { name: "empty answer twice", steps: () => [0, 1].map(() => ({ throw: new AiEmptyText("no text", { usage: usage(1_200, 1_500), stop_reason: "max_tokens", blocks: [] }) })) },
  { name: "timeout twice", steps: () => [0, 1].map(() => ({ throw: new AiTimeout("slow", {}) })) },
  { name: "never reached the model", steps: () => [{ throw: new AiUpstream("overloaded", { reachedModel: false, status: 529 }) }] },
  { name: "below the bar", steps: () => [ANSWER], grantMicro: 2_000 },
  { name: "nothing ever granted", steps: () => [ANSWER], grantMicro: 0 },
  { name: "hint before answering", steps: () => [{ text: "Denken Sie an den Zeitverlauf.", usage: usage(1_500, 250) }], body: { ...GOOD, mode: "explain", question_id: 7, answered: false, explain_action: "hint", hint_count: 0 } },
];

export async function goldenRun(cfg: Partial<MentorConfig> = {}, over: Partial<ChatHandlerDeps> = {}) {
  const out: Record<string, unknown> = {};
  for (const paidAccess of [false, true]) {
    for (const t of GOLDEN_TURNS) {
      const s = chatSetup(t.steps(), { paidAccess, cfg, grantMicro: t.grantMicro }, over);
      const reply = await ask(s, t.body);
      out[`${paidAccess ? "paid" : "free"}: ${t.name}`] = JSON.parse(JSON.stringify({ reply, requests: sent(s), ledger: s.env.ledger.entries, rows: s.rows, rpc: s.client.calls }));
    }
    for (const grantMicro of [500_000, 40_000, 2_000, 0]) out[`${paidAccess ? "paid" : "free"}: usage at ${grantMicro}`] = JSON.parse(JSON.stringify(await readUsage(usageDeps({ paidAccess, cfg, grantMicro }))));
  }
  return out;
}
