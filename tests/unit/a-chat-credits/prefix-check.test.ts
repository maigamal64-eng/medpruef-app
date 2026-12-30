/**
 * a-chat-credits, review finding M1: under the paid rule no thinking block goes back to the model after the
 * history in front of it was cut. The stand in applies the documented prefix check
 * (platform.claude.com/docs/en/build-with-claude/preserved-thinking/prefix-checks): a thinking block is bound to
 * the system prompt, the tools and every earlier message, and to the thinking block before it. Cache markers do
 * not count; the oldest blocks may be left out, none in between. A mismatch is a 400.
 * No network and no model call.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { AiTimeout, AiUpstream, type CallClaudeParams, type CallClaudeResult, type ClaudeUsage, type ContentBlock, type MessageParam, type ToolUseBlock } from "@/lib/ai/anthropic";
import { MAX_INPUT_BYTES, MODEL_IDS, measureInputBytes } from "@/lib/ai/pricing";
import type { MentorConfig } from "@/lib/mentor/config";
import type { ToolResult } from "@/lib/mentor/seam";
import { createTestMessageMeter, createTestMeter } from "@/lib/mentor/test-meter";
import { fakeBrain } from "../mentor/core/helpers";
import { USER, ask, chatSetup, usage, type ChatSetup } from "./setup";

const ON: Partial<MentorConfig> = { paidModelEnabled: true, modelPaid: MODEL_IDS.SONNET_5_6 };
const MISMATCH = 'Anthropic HTTP 400: messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation.';
const U: ClaudeUsage = usage(300, 100);

type Block = { type: string; signature?: string; [k: string]: unknown };
const blocksOf = (m: MessageParam): Block[] => (Array.isArray(m.content) ? (m.content as unknown as Block[]) : []);
/** What a block is bound to: everything in front of it except cache markers and the thinking itself. */
const bound = (p: CallClaudeParams, upTo: number): string =>
  createHash("sha256").update(JSON.stringify(
    [p.system, p.tools, p.messages.slice(0, upTo).map((m) => (typeof m.content === "string" ? m : { ...m, content: blocksOf(m).filter((b) => b.type !== "thinking") }))],
    (k, v: unknown) => (k === "cache_control" ? undefined : v),
  )).digest("hex").slice(0, 16);

function thinkingOf(p: CallClaudeParams): Array<{ signature: string; at: number }> {
  return p.messages.flatMap((m, at) => blocksOf(m).filter((b) => b.type === "thinking").map((b) => ({ signature: String(b.signature), at })));
}

function passesPrefixCheck(p: CallClaudeParams): boolean {
  return thinkingOf(p).every((t, i, all) => {
    const [prefix, previous] = t.signature.split("/");
    return prefix === bound(p, t.at) && (i === 0 || previous === all[i - 1].signature.split("/")[0]);
  });
}

type Reply = { tool: string } | { text: string; stop?: string } | { throw: unknown };

function strictModel(replies: Reply[]) {
  const calls: CallClaudeParams[] = [];
  let served = 0;
  const fn = async (params: CallClaudeParams): Promise<CallClaudeResult> => {
    calls.push(structuredClone({ ...params, onMessageStart: undefined }));
    if (!passesPrefixCheck(params)) throw new AiUpstream(MISMATCH, { reachedModel: false, status: 400, code: "http_400" });
    const r = replies[served++];
    if (!r) throw new Error(`no reply for call ${calls.length}`);
    if ("throw" in r) throw r.throw;
    const last = thinkingOf(params).at(-1);
    const toolUses: ToolUseBlock[] = "tool" in r ? [{ type: "tool_use", id: r.tool, name: "get_dates", input: {} }] : [];
    const text = "text" in r ? r.text : "";
    const blocks: ContentBlock[] = [
      { type: "thinking", thinking: "synthetic thinking", signature: `${bound(params, params.messages.length)}/${last ? last.signature.split("/")[0] : ""}` },
      ...(text ? [{ type: "text" as const, text }] : []),
      ...toolUses,
    ];
    return { text, blocks, toolUses, usage: U, stop_reason: "text" in r && r.stop ? r.stop : toolUses.length ? "tool_use" : "end_turn", model: params.model, request_id: "req_x" };
  };
  return { fn, calls };
}

/** Whole exchanges of the earlier chat, oldest first, about `kb` kilobytes each. */
const longHistory = (exchanges: number, kb: number): MessageParam[] =>
  Array.from({ length: exchanges }, (_, i) => [
    { role: "user" as const, content: `Frage ${i} ${"f".repeat(kb * 500)}` },
    { role: "assistant" as const, content: `Antwort ${i} ${"a".repeat(kb * 500)}` },
  ]).flat();

function setup(replies: Reply[], o: { history: MessageParam[]; results: string[]; paying?: boolean; cfg?: Partial<MentorConfig> }) {
  const model = strictModel(replies);
  let round = 0;
  const brain = fakeBrain({ runTool: async (): Promise<ToolResult> => ({ content: o.results[round++] ?? "kurz", factIds: ["fx.one"], isError: false }) });
  const s: ChatSetup = chatSetup([], { cfg: { ...ON, ...o.cfg } }, {
    authenticate: async () => ({ ok: true, userId: USER, paidAccess: true, paying: async () => o.paying !== false }),
    callClaude: model.fn,
  });
  const services = s.deps.services;
  s.deps.services = (...a) => ({ ...services(...a), brain });
  s.deps.conversations = { async resolve(_u, id) { return { conversationId: id ?? "33333333-3333-4333-8333-333333333333", history: o.history, isNew: false }; }, async append() { return true; } };
  s.deps.meterFor = (u, cap) => (cap ? createTestMessageMeter(s.env.ledger, u, cap) : createTestMeter(s.env.ledger, u));
  return { s, calls: model.calls };
}

const last = (r: Awaited<ReturnType<typeof ask>>) => r.events!.at(-1) as unknown as Record<string, unknown>;
const historyLeft = (c: CallClaudeParams) => c.messages.filter((m) => typeof m.content === "string" && /^(Frage|Antwort) \d/.test(m.content)).length;
const thoughts = (calls: CallClaudeParams[]) => calls.map((c) => thinkingOf(c).length);
const size = (c: CallClaudeParams) => measureInputBytes({ system: c.system, messages: c.messages, tools: c.tools });
const TEXT = "Online über das Portal.";

describe("M1: the paid rule after a cut history", () => {
  it("two lookup rounds, the third call drops history: the answer arrives", async () => {
    const { s, calls } = setup([{ tool: "t1" }, { tool: "t2" }, { text: TEXT }], { history: longHistory(4, 20), results: ["kurz", "r".repeat(15_000)] });
    const r = await ask(s);
    expect(calls.map(historyLeft)).toEqual([8, 8, 6]);
    expect(thoughts(calls)).toEqual([0, 1, 0]);
    expect(last(r)).toMatchObject({ type: "final", result: "answer" });
    // The lookups themselves stay: only the thinking is left out.
    expect(calls[2].messages.flatMap(blocksOf).map((b) => b.type)).toEqual(["tool_use", "tool_result", "tool_use", "tool_result"]);
    expect(s.turnAlerts).toEqual([]);
  });

  it("two later calls each drop history; thinking made after a cut goes back until the next cut", async () => {
    const { s, calls } = setup([{ tool: "t1" }, { tool: "t2" }, { tool: "t3" }, { tool: "t4" }, { text: TEXT }], {
      history: longHistory(4, 20), results: ["r".repeat(15_000), "kurz", "r".repeat(20_000), "kurz"], cfg: { maxToolRounds: 5 },
    });
    const r = await ask(s);
    expect(calls.map(historyLeft)).toEqual([8, 6, 6, 4, 4]);
    expect(thoughts(calls)).toEqual([0, 0, 1, 0, 1]);
    expect(last(r)).toMatchObject({ type: "final", result: "answer" });
  });

  it("retry path: the retry line itself pushes the request over the size limit", async () => {
    const replies = (): Reply[] => [{ tool: "t1" }, { text: "Die Anmeldung läuft online. Danach", stop: "max_tokens" }, { text: TEXT }];
    const probe = setup(replies(), { history: longHistory(4, 20), results: ["r"] });
    await ask(probe.s);
    // Fill the second call to a few bytes under the limit: any retry line goes over it.
    const pad = MAX_INPUT_BYTES - size(probe.calls[1]) - 10;
    const { s, calls } = setup(replies(), { history: longHistory(4, 20), results: ["r".repeat(1 + pad)] });
    const r = await ask(s);
    expect(calls.map(historyLeft)).toEqual([8, 8, 6]);
    expect(thoughts(calls)).toEqual([0, 1, 0]);
    expect(last(r)).toMatchObject({ type: "final", result: "answer", answer_blocks: [{ text: TEXT }] });
  });

  it("retry path: a timeout on the call that dropped history is asked again without the old thinking", async () => {
    const { s, calls } = setup([{ tool: "t1" }, { throw: new AiTimeout("slow", {}) }, { text: TEXT }], { history: longHistory(4, 20), results: ["r".repeat(15_000)] });
    const r = await ask(s);
    expect(calls.map(historyLeft)).toEqual([8, 6, 6]);
    expect(thoughts(calls)).toEqual([0, 0, 0]);
    expect(last(r)).toMatchObject({ type: "final", result: "answer" });
  });

  it("nothing dropped: the thinking goes back whole, as today", async () => {
    const { s, calls } = setup([{ tool: "t1" }, { tool: "t2" }, { text: TEXT }], { history: longHistory(1, 5), results: [] });
    await ask(s);
    expect(thoughts(calls)).toEqual([0, 1, 2]);
  });

  it("today's rule is not touched: the thinking is still sent after a cut and no new alert appears", async () => {
    const { s, calls } = setup([{ tool: "t1" }, { tool: "t2" }, { text: TEXT }], { history: longHistory(4, 20), results: ["kurz", "r".repeat(15_000)], paying: false });
    const r = await ask(s);
    expect(calls[2].model).toBe(MODEL_IDS.HAIKU_5_5);
    expect(thoughts(calls)).toEqual([0, 1, 2]);
    expect(last(r)).toMatchObject({ type: "error", error: "upstream_error" });
    expect(s.turnAlerts).toEqual([]);
  });
});

describe("M1: a call the model rejects is reported", () => {
  const rejected = (status: number) => new AiUpstream(`Anthropic HTTP ${status}: secret learner words`, { reachedModel: false, status, code: `http_${status}` });

  it("4xx under the paid rule: status and model, no message text", async () => {
    for (const status of [400, 429]) {
      const { s } = setup([{ throw: rejected(status) }], { history: [], results: [] });
      await ask(s);
      expect(s.turnAlerts).toEqual([{ kind: "model_rejected", userId: USER, requestId: expect.any(String), callIndex: 0, detail: `HTTP ${status}, model claude-sonnet-5-6` }]);
    }
  });

  it("5xx, a timeout and today's rule send no such alert", async () => {
    const kinds = async (t: unknown, paying: boolean) => {
      const { s } = setup([{ throw: t }, { throw: t }], { history: [], results: [], paying });
      await ask(s);
      return s.turnAlerts.map((a) => a.kind);
    };
    expect(await kinds(rejected(529), true)).toEqual([]);
    expect(await kinds(new AiTimeout("slow", {}), true)).not.toContain("model_rejected");
    expect(await kinds(rejected(400), false)).toEqual([]);
  });
});
