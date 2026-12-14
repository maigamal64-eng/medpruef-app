// a-explain-button-u1-1214, R3 (SPEC section 3) and acceptance 1, server half: explain_action "question"
// is accepted only before answering, and only while the explain button is on for the caller; flag off,
// it gets the same 400 as any unknown action.
import { describe, expect, it } from "vitest";
import { handleMentorChat, type ChatHandlerDeps } from "@/app/api/mentor/chat/handler";
import type { ConversationStore } from "@/lib/mentor/conversation";
import type { MentorRequestStore } from "@/lib/mentor/requests";
import { parseChatRequest } from "@/lib/mentor/guard";
import { createRunMentorTurn } from "@/lib/mentor/turn";
import { CONV, USER, makeDeps } from "./core/helpers";
import replies from "./core/fixtures/rpc-replies.json";

const R = replies as Record<string, unknown>;
const RPC: Record<string, unknown> = { mentor_reserved_attempt: R.attempt_ok, ai_spend_month: R.spend_month, ai_spend_cap: R.spend_cap };

const REQ_ID = "44444444-4444-4444-8444-444444444444";
const BASE = { client_request_id: REQ_ID, message: "Was wird in dieser Frage gefragt?", lang: "de", mode: "explain", question_id: 42 };

describe("parseChatRequest: explain_action question", () => {
  it("is accepted with mode explain, a question id and answered false", () => {
    const parsed = parseChatRequest({ ...BASE, answered: false, explain_action: "question" });
    expect(parsed.ok).toBe(true);
    expect(parsed.ok && parsed.request.explain_action).toBe("question");
  });

  it("is rejected after answering, without answered, outside explain mode or without a question", () => {
    const invalid = { ok: false, error: { status: 400, body: { error: "invalid_input" } } };
    for (const body of [
      { ...BASE, answered: true, explain_action: "question" },
      { ...BASE, explain_action: "question" },
      { ...BASE, mode: "facts", explain_action: "question" },
      { ...BASE, question_id: undefined, answered: false, explain_action: "question" },
      // R15: before answering nothing about a chosen option is sent; the v2 moment would read its correctness.
      { ...BASE, answered: false, explain_action: "question", selected_option_text: "First" },
      { ...BASE, answered: false, explain_action: "question", was_correct: true },
      { ...BASE, answered: false, explain_action: "question", was_correct: false },
    ]) expect(JSON.stringify(parseChatRequest(body)), JSON.stringify(body)).toBe(JSON.stringify(parseChatRequest({ ...BASE, answered: false, explain_action: "nope" })));
    expect(parseChatRequest({ ...BASE, answered: false, explain_action: "nope" })).toMatchObject(invalid);
  });

  it("leaves hint and solution parsing as it was", () => {
    expect(parseChatRequest({ ...BASE, answered: false, explain_action: "hint" }).ok).toBe(true);
    expect(parseChatRequest({ ...BASE, answered: false, explain_action: "solution" }).ok).toBe(true);
    expect(parseChatRequest({ ...BASE, answered: true, explain_action: "hint" }).ok).toBe(false);
  });
});

function memoryRequests(): MentorRequestStore {
  const rows = new Map<string, import("@/lib/mentor/contract").MentorChatResultResponse>();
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

function setup(over: Partial<ChatHandlerDeps> = {}) {
  const env = makeDeps([{ text: "Die Frage fragt nach einer typischen Nebenwirkung." }], { grantMicro: 200_000 });
  const conversations: ConversationStore = { async resolve(_u, id) { return { conversationId: id ?? CONV, history: [], isNew: !id }; }, async append() { return true; } };
  const deps: ChatHandlerDeps = {
    config: env.deps.config,
    requests: memoryRequests(),
    recordTurn: async () => {},
    authenticate: async () => ({ ok: true, userId: USER, paidAccess: true }),
    flag: async () => true,
    rpc: { rpc: (fn: string) => Promise.resolve(fn in RPC ? { data: RPC[fn], error: null } : { data: null, error: { code: "PGRST202", message: fn } }) },
    services: () => ({ brain: env.deps.brain, facts: env.deps.facts, wallet: env.deps.wallet }),
    meterFor: () => env.deps.meter,
    house: env.deps.house,
    conversations,
    canReadQuestion: async () => true,
    callClaude: env.deps.callClaude,
    clock: env.deps.clock,
    newRequestId: () => REQ_ID,
    runTurn: createRunMentorTurn({ alert: () => {} }),
    background: () => {},
    alert: () => {},
    ...over,
  };
  return { deps, env };
}

const post = (body: unknown) => new Request("http://localhost/api/mentor/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

describe("POST /api/mentor/chat: the explain button flag (acceptance 1, server half)", () => {
  it("flag off (no explainButtonOn, or it answers false): the same 400 body as an unknown action, before any model call", async () => {
    const unknown = await handleMentorChat(post({ ...BASE, answered: false, explain_action: "nope" }), setup().deps);
    const unknownBody = await unknown.text();
    expect(unknown.status).toBe(400);
    for (const over of [{}, { explainButtonOn: async () => false }, { explainButtonOn: async () => { throw new Error("db"); } }] as Array<Partial<ChatHandlerDeps>>) {
      const s = setup(over);
      const res = await handleMentorChat(post({ ...BASE, answered: false, explain_action: "question" }), s.deps);
      expect(res.status).toBe(400);
      expect(await res.text()).toBe(unknownBody);
      expect(s.env.claude.calls).toHaveLength(0);
    }
  });

  it("flag on: the question turn runs", async () => {
    const asked: string[] = [];
    const s = setup({ explainButtonOn: async (userId) => { asked.push(userId); return true; } });
    const res = await handleMentorChat(post({ ...BASE, answered: false, explain_action: "question" }), s.deps);
    expect(res.status).toBe(200);
    await res.text();
    expect(asked).toEqual([USER]);
    expect(s.env.claude.calls.length).toBeGreaterThan(0);
  });

  it("never reads the explain button flag for any other request", async () => {
    const asked: string[] = [];
    const s = setup({ explainButtonOn: async (userId) => { asked.push(userId); return false; } });
    const res = await handleMentorChat(post({ ...BASE, answered: false, explain_action: "hint" }), s.deps);
    expect(res.status).toBe(200);
    await res.text();
    expect(asked).toEqual([]);
  });
});
