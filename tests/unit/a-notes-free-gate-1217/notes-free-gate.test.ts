/**
 * a-notes-free-gate-1217 (review a-free-bulk-read-review-1217, H1 + L2):
 * a non-paid caller sees a public note only if it has no linked question or
 * the question is readable for them; paid callers and owners are unchanged;
 * a failed free-access read fails closed.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeCall } from "../helpers/fake-supabase";

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const NOTE_ID = "33333333-3333-4333-8333-333333333333";

const h = vi.hoisted(() => ({
  paid: false,
  readable: new Set<number>(),
  failFree: false,
  handler: (() => ({})) as (c: unknown) => unknown,
  filterCalls: [] as number[][],
}));

vi.mock("@sentry/nextjs", () => ({ captureMessage: vi.fn(), captureException: vi.fn(), addBreadcrumb: vi.fn() }));
vi.mock("@/lib/sentry-capture", () => ({ captureServerError: vi.fn(), addBreadcrumb: vi.fn() }));
vi.mock("@/lib/auth-guard", () => {
  const guard = { userId: "11111111-1111-4111-8111-111111111111", role: "user", tier: "free", tierExpiresAt: null };
  return {
    requireUser: vi.fn(async () => guard),
    isPaidAccess: () => h.paid,
    isFreeAccess: () => !h.paid,
  };
});
vi.mock("@/lib/free-access", () => ({
  canFreeUserReadQuestion: vi.fn(async (_sb: unknown, _u: unknown, id: number) => {
    if (h.failFree) throw new Error("free-access read failed");
    return h.readable.has(id);
  }),
  filterFreeAccessibleQuestions: vi.fn(async (_sb: unknown, _u: unknown, ids: number[]) => {
    if (h.failFree) throw new Error("free-access read failed");
    h.filterCalls.push(ids);
    return {
      allowed: new Set(ids.filter((i) => h.readable.has(i))),
      denied: ids.filter((i) => !h.readable.has(i)),
      cappedExams: [],
    };
  }),
}));
vi.mock("@/lib/supabase", () => ({
  getServiceClient: () => createFakeSupabase((c: FakeCall) => h.handler(c) as never).sb,
}));

const req = (url: string) => new NextRequest(url, { headers: { "x-session-token": "t" } });

async function load() {
  process.env.NOTES_EXPLORE_ENABLED = "true";
  vi.resetModules();
  const explore = (await import("@/app/api/notes/explore/route")).GET;
  const facets = (await import("@/app/api/notes/explore/facets/route")).GET;
  const forQ = (await import("@/app/api/notes/for-question/route")).GET;
  const byId = (await import("@/app/api/notes/[id]/route")).GET;
  return { explore, facets, forQ, byId };
}

const orOf = (c: FakeCall) => String(c.filters.find((f) => f.kind === "or")?.column ?? "");

// Public notes in the fake table. 101 is readable, 202 is not.
const NOTES = [
  { id: "a", user_id: OTHER, source_ref: null, exam_type: "pharma", topic: "t1", tags: ["x"], metadata: null },
  { id: "b", user_id: OTHER, source_ref: { question_id: 101 }, exam_type: "pharma", topic: "t1", tags: ["x"], metadata: null },
  { id: "c", user_id: OTHER, source_ref: { question_id: 202 }, exam_type: "kenntnispruefung", topic: "t2", tags: ["y"], metadata: null },
  { id: "d", user_id: ME, source_ref: { question_id: 202 }, exam_type: "kenntnispruefung", topic: "t2", tags: ["y"], metadata: null },
  { id: "e", user_id: OTHER, source_ref: { question_id: "" }, exam_type: "pharma", topic: "t1", tags: [], metadata: null },
];

beforeEach(() => {
  h.paid = false;
  h.readable = new Set([101]);
  h.failFree = false;
  h.filterCalls = [];
  h.handler = () => ({});
});

describe("explore list", () => {
  it("free caller: the query is narrowed to no-question, readable question and own notes only", async () => {
    let listCall: FakeCall | undefined;
    h.handler = (c) => {
      const call = c as FakeCall;
      if (call.columns === "source_ref") return { data: NOTES.filter((n) => n.source_ref && (n.source_ref as { question_id?: unknown }).question_id !== undefined).map((n) => ({ source_ref: n.source_ref })) };
      listCall = call;
      return { data: [], count: 0 };
    };
    const { explore } = await load();
    const res = await explore(req("https://x.test/api/notes/explore"));
    expect(res.status).toBe(200);
    const or = orOf(listCall!);
    expect(or).toContain("source_ref->>question_id.is.null");
    expect(or).toContain("source_ref->>question_id.in.(101)");
    expect(or).not.toContain("202");
    expect(or).toContain(`user_id.eq.${ME}`);
    // the readability lookup only saw ids that notes reference
    expect(h.filterCalls.flat().sort()).toEqual([101, 202]);
  });

  it("free caller with nothing readable: no in-list, still null and own", async () => {
    h.readable = new Set();
    let listCall: FakeCall | undefined;
    h.handler = (c) => {
      const call = c as FakeCall;
      if (call.columns === "source_ref") return { data: [{ source_ref: { question_id: 202 } }] };
      listCall = call;
      return { data: [], count: 0 };
    };
    const { explore } = await load();
    await explore(req("https://x.test/api/notes/explore"));
    const or = orOf(listCall!);
    expect(or).not.toContain(".in.(");
    expect(or).toContain("source_ref->>question_id.is.null");
  });

  it("paid caller: no gate filter and no extra reads", async () => {
    h.paid = true;
    const seen: FakeCall[] = [];
    h.handler = (c) => {
      seen.push(c as FakeCall);
      return { data: [], count: 739 };
    };
    const { explore } = await load();
    const res = await explore(req("https://x.test/api/notes/explore"));
    expect((await res.json()).count).toBe(739);
    expect(seen).toHaveLength(1);
    expect(seen.some((c) => c.filters.some((f) => f.kind === "or"))).toBe(false);
    expect(h.filterCalls).toHaveLength(0);
  });

  it("free-access failure fails closed: 5xx, no notes", async () => {
    h.failFree = true;
    h.handler = (c) => ((c as FakeCall).columns === "source_ref" ? { data: [{ source_ref: { question_id: 202 } }] } : { data: [{ id: "c" }], count: 1 });
    const { explore } = await load();
    const res = await explore(req("https://x.test/api/notes/explore"));
    expect(res.status).toBeGreaterThanOrEqual(500);
    const body = await res.json();
    expect(body.notes).toBeUndefined();
  });

  it("a failed referenced-ids read fails closed", async () => {
    h.handler = (c) => ((c as FakeCall).columns === "source_ref" ? { error: { message: "boom" } } : { data: [{ id: "c" }], count: 1 });
    const { explore } = await load();
    const res = await explore(req("https://x.test/api/notes/explore"));
    expect(res.status).toBeGreaterThanOrEqual(500);
  });
});

describe("explore facets", () => {
  it("free caller: counts only no-question, readable and own notes", async () => {
    h.handler = () => ({ data: NOTES });
    const { facets } = await load();
    const body = await (await facets(req("https://x.test/api/notes/explore/facets"))).json();
    // a (none), b (101 readable), d (own on 202) stay; c (202) and e ("" invalid) go
    expect(body.total).toBe(3);
    expect(body.exam_types).toEqual(
      expect.arrayContaining([
        { value: "pharma", count: 2 },
        { value: "kenntnispruefung", count: 1 },
      ]),
    );
  });

  it("paid caller: all rows counted", async () => {
    h.paid = true;
    h.handler = () => ({ data: NOTES });
    const { facets } = await load();
    const body = await (await facets(req("https://x.test/api/notes/explore/facets"))).json();
    expect(body.total).toBe(NOTES.length);
    expect(h.filterCalls).toHaveLength(0);
  });

  it("free-access failure fails closed", async () => {
    h.failFree = true;
    h.handler = () => ({ data: NOTES });
    const { facets } = await load();
    const res = await facets(req("https://x.test/api/notes/explore/facets"));
    expect(res.status).toBeGreaterThanOrEqual(500);
  });
});

describe("for-question", () => {
  const url = (q: number) => `https://x.test/api/notes/for-question?question_id=${q}`;

  it("free caller, unreadable question: same shape as no notes, only own notes queried", async () => {
    let call: FakeCall | undefined;
    h.handler = (c) => {
      call = c as FakeCall;
      return { data: [] };
    };
    const { forQ } = await load();
    const res = await forQ(req(url(202)));
    expect(await res.json()).toEqual({ enabled: true, notes: [] });
    expect(call!.filters).toContainEqual({ kind: "eq", column: "user_id", value: ME });
  });

  it("free caller, readable question: unrestricted public read", async () => {
    let call: FakeCall | undefined;
    h.handler = (c) => {
      call = c as FakeCall;
      return { data: [{ id: "b", title: "t", content: {}, tags: [], metadata: null, source_type: "ai_explanation" }] };
    };
    const { forQ } = await load();
    const body = await (await forQ(req(url(101)))).json();
    expect(body.notes).toHaveLength(1);
    expect(call!.filters.some((f) => f.column === "user_id")).toBe(false);
  });

  it("paid caller: unchanged, no free-access read", async () => {
    h.paid = true;
    let call: FakeCall | undefined;
    h.handler = (c) => {
      call = c as FakeCall;
      return { data: [] };
    };
    const { forQ } = await load();
    await forQ(req(url(202)));
    expect(call!.filters.some((f) => f.column === "user_id")).toBe(false);
  });

  it("free-access failure fails closed", async () => {
    h.failFree = true;
    h.handler = () => ({ data: [{ id: "b", title: "t", content: {}, tags: [], metadata: null }] });
    const { forQ } = await load();
    const res = await forQ(req(url(101)));
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect((await res.json()).notes).toBeUndefined();
  });
});

describe("notes/[id]", () => {
  const ctx = { params: Promise.resolve({ id: NOTE_ID }) };
  const row = (over: Record<string, unknown>) => ({
    id: NOTE_ID, user_id: OTHER, visibility: "public", is_active: true, source_ref: null, ...over,
  });
  const get = async (note: Record<string, unknown>) => {
    h.handler = () => ({ data: note });
    const { byId } = await load();
    return byId(req(`https://x.test/api/notes/${NOTE_ID}`), ctx);
  };

  it("free caller: note on an unreadable question is 404", async () => {
    expect((await get(row({ source_ref: { question_id: 202 } }))).status).toBe(404);
  });
  it("free caller: invalid question id is 404 (fail closed)", async () => {
    expect((await get(row({ source_ref: { question_id: "abc" } }))).status).toBe(404);
  });
  it("free caller: no-question note and readable-question note are served", async () => {
    expect((await get(row({}))).status).toBe(200);
    expect((await get(row({ source_ref: { question_id: 101 } }))).status).toBe(200);
  });
  it("paid caller: unchanged for an unreadable question", async () => {
    h.paid = true;
    expect((await get(row({ source_ref: { question_id: 202 } }))).status).toBe(200);
  });
  it("owner always sees their own note, free or not, flag on", async () => {
    const res = await get(row({ user_id: ME, source_ref: { question_id: 202 } }));
    expect(res.status).toBe(200);
    expect((await res.json()).is_owner).toBe(true);
  });
  it("non-owner read needs NOTES_EXPLORE_ENABLED (L2); owner does not", async () => {
    h.paid = true;
    h.handler = () => ({ data: row({}) });
    process.env.NOTES_EXPLORE_ENABLED = "false";
    vi.resetModules();
    const { GET } = await import("@/app/api/notes/[id]/route");
    expect((await GET(req(`https://x.test/api/notes/${NOTE_ID}`), ctx)).status).toBe(404);
    h.handler = () => ({ data: row({ user_id: ME }) });
    expect((await GET(req(`https://x.test/api/notes/${NOTE_ID}`), ctx)).status).toBe(200);
  });
  it("free-access failure fails closed", async () => {
    h.failFree = true;
    const res = await get(row({ source_ref: { question_id: 101 } }));
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect((await res.json()).note).toBeUndefined();
  });
});

describe("helper edge cases", () => {
  it("an id above int4 is invalid (would otherwise 500 every free Explore read)", async () => {
    const { noteQuestionRef, freeNotesOrFilter } = await import("@/lib/notes-free-gate");
    expect(noteQuestionRef({ question_id: 3000000000 })).toEqual({ kind: "invalid" });
    expect(noteQuestionRef({ question_id: "3000000000" })).toEqual({ kind: "invalid" });
    expect(noteQuestionRef({ question_id: 2147483647 })).toEqual({ kind: "id", id: 2147483647 });
    expect(noteQuestionRef({ question_id: 0 })).toEqual({ kind: "invalid" });
    expect(noteQuestionRef({ question_id: " 5" })).toEqual({ kind: "invalid" });
    expect(noteQuestionRef({})).toEqual({ kind: "none" });
    expect(noteQuestionRef(null)).toEqual({ kind: "none" });
    expect(freeNotesOrFilter(ME, [5, 3000000000, -1])).not.toContain("3000000000");
  });

  it("explore: an oversized id on a public note never reaches the free-access lookup", async () => {
    h.handler = (c) =>
      (c as FakeCall).columns === "source_ref"
        ? { data: [{ source_ref: { question_id: 3000000000 } }, { source_ref: { question_id: 101 } }] }
        : { data: [], count: 0 };
    const { explore } = await load();
    const res = await explore(req("https://x.test/api/notes/explore"));
    expect(res.status).toBe(200);
    expect(h.filterCalls.flat()).toEqual([101]);
  });

  it("explore keeps the kind filter and the free filter as two separate or() ANDs", async () => {
    let listCall: FakeCall | undefined;
    h.handler = (c) => {
      const call = c as FakeCall;
      if (call.columns === "source_ref") return { data: [] };
      listCall = call;
      return { data: [], count: 0 };
    };
    const { explore } = await load();
    await explore(req("https://x.test/api/notes/explore?kind=community"));
    expect(listCall!.filters.filter((f) => f.kind === "or")).toHaveLength(2);
  });
});

describe("collections/[id]", () => {
  const CID = "44444444-4444-4444-8444-444444444444";
  const run = async () => {
    h.handler = (c) => {
      const call = c as FakeCall;
      if (call.table === "note_collections") return { data: { id: CID, user_id: ME, name: "Saved", is_default: true } };
      if (call.table === "note_collection_items")
        return { data: ["n1", "n2", "n3", "n4"].map((note_id) => ({ note_id, is_reference: true, added_at: "2026-01-01" })) };
      return {
        data: [
          { id: "n1", user_id: OTHER, source_ref: null, title: "none", content: {}, tags: [], metadata: null },
          { id: "n2", user_id: OTHER, source_ref: { question_id: 101 }, title: "ok", content: {}, tags: [], metadata: null },
          { id: "n3", user_id: OTHER, source_ref: { question_id: 202 }, title: "locked", content: {}, tags: [], metadata: null },
          { id: "n4", user_id: ME, source_ref: { question_id: 202 }, title: "mine", content: {}, tags: [], metadata: null },
        ],
      };
    };
    vi.resetModules();
    const { GET } = await import("@/app/api/notes/collections/[id]/route");
    const res = await GET(req(`https://x.test/api/notes/collections/${CID}`), { params: Promise.resolve({ id: CID }) });
    return (await res.json()) as { items?: Array<{ note: { id: string } }> };
  };

  it("free (lapsed) caller: locked-question foreign note is dropped, own and readable stay", async () => {
    const body = await run();
    expect(body.items?.map((i) => i.note.id)).toEqual(["n1", "n2", "n4"]);
  });
  it("paid caller: all items", async () => {
    h.paid = true;
    const body = await run();
    expect(body.items?.map((i) => i.note.id)).toEqual(["n1", "n2", "n3", "n4"]);
  });
});
