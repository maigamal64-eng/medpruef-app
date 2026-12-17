/**
 * a-trial-read-limit-1217 (open MEDIUM of a-notes-free-gate-1217): a cloned
 * note keeps source_ref.question_id, so the free gate still applies to it and
 * it cannot be republished as a no-question note.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeCall } from "../helpers/fake-supabase";
import { cloneSourceRef, freeCallerMaySee, noteQuestionRef } from "@/lib/notes-free-gate";

const NOTE = "33333333-3333-4333-8333-333333333333";
const h = vi.hoisted(() => ({ src: null as Record<string, unknown> | null, calls: [] as FakeCall[] }));
vi.mock("@/lib/auth-guard", () => ({
  requireUser: vi.fn(async () => ({ userId: "11111111-1111-4111-8111-111111111111", role: "user", tier: "pro", tierExpiresAt: null })),
  isPaidAccess: () => true,
}));
vi.mock("@/lib/supabase", () => ({
  getServiceClient: () =>
    createFakeSupabase((c) => {
      h.calls.push(c);
      if (c.op === "insert") return { data: { id: "new" } };
      return { data: h.src };
    }).sb,
}));

const clone = async () => {
  const { POST } = await import("@/app/api/notes/[id]/clone/route");
  return POST(new NextRequest(`https://x.test/api/notes/${NOTE}/clone`, { method: "POST", headers: { "x-session-token": "t" } }), {
    params: Promise.resolve({ id: NOTE }),
  });
};
const base = { id: NOTE, content: { blocks: [{ type: "text", text: "hello" }], tags: [] }, tags: [], exam_type: "pharma", topic: "t", visibility: "public", is_active: true };

beforeEach(() => {
  h.calls = [];
  vi.resetModules();
});

describe("clone keeps the question link", () => {
  it("copies source_ref.question_id and drops the rest of source_ref", async () => {
    h.src = { ...base, source_ref: { question_id: 202, message_id: "m1" } };
    const res = await clone();
    expect(res.status).toBe(201);
    const insert = h.calls.find((c) => c.op === "insert")!;
    expect((insert.payload as { source_ref: unknown }).source_ref).toEqual({ question_id: 202 });
  });

  it("a source without a question stays without one", async () => {
    h.src = { ...base, source_ref: null };
    await clone();
    expect((h.calls.find((c) => c.op === "insert")!.payload as { source_ref: unknown }).source_ref).toBeNull();
  });

  it("the cloned ref is still hidden from a free caller when the question is locked", () => {
    const ref = cloneSourceRef({ question_id: 202, message_id: "m" });
    expect(noteQuestionRef(ref).kind).toBe("id");
    expect(freeCallerMaySee({ user_id: "other", source_ref: ref }, "me", new Set([101]))).toBe(false);
    expect(freeCallerMaySee({ user_id: "other", source_ref: ref }, "me", new Set([202]))).toBe(true);
  });

  it("an unreadable question id is kept so it stays hidden", () => {
    const ref = cloneSourceRef({ question_id: "abc" });
    expect(freeCallerMaySee({ user_id: "other", source_ref: ref }, "me", new Set())).toBe(false);
  });
});
