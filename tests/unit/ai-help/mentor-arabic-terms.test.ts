/** assistant-1225, SPEC section 6, M3 on the mentor side: Arabic with long German terms is answered in Arabic. */
import { describe, expect, it, vi } from "vitest";
import { handleMentorChat, type ChatHandlerDeps } from "@/app/api/mentor/chat/handler";
import type { MentorChatRequest } from "@/lib/mentor/contract";
import { USER, config } from "../mentor/core/helpers";

const MIXED = "ليه Nephrotisches Syndrom مش Glomerulonephritis؟";
async function claimed(body: Record<string, unknown>, answerFixesOn?: () => Promise<boolean>): Promise<MentorChatRequest> {
  let seen: MentorChatRequest | null = null;
  await handleMentorChat(new Request("http://localhost/api/mentor/chat", {
    method: "POST", body: JSON.stringify({ client_request_id: "44444444-4444-4444-8444-444444444444", message: MIXED, lang: "de", mode: "facts", ...body }),
  }), {
    config: config({ aiFeaturesEnabled: true, enabled: true, betaUserIds: [USER] }),
    authenticate: async () => ({ ok: true, userId: USER, paidAccess: true }),
    flag: async () => true,
    clock: { now: () => new Date() },
    newRequestId: () => "r",
    requests: { claim: async (_u: string, r: MentorChatRequest) => { seen = r; return { claimed: false, result: { status: "in_progress" } }; } },
    ...(answerFixesOn ? { answerFixesOn } : {}),
  } as unknown as ChatHandlerDeps);
  expect(seen).not.toBeNull();
  return seen!;
}

describe("the mentor's answer language", () => {
  it("switch absent, off or unreadable: today's language", async () => {
    expect((await claimed({})).lang).toBe("de");
    expect((await claimed({}, async () => false)).lang).toBe("de");
    expect((await claimed({}, async () => { throw new Error("db"); })).lang).toBe("de");
  });
  it("switch on: Arabic", async () => {
    expect((await claimed({}, async () => true)).lang).toBe("ar");
    expect((await claimed({ mode: "explain", question_id: 7, answered: true }, async () => true)).lang).toBe("ar");
  });
  it("nothing changes before the answer, and the switch is not even read for a clear message", async () => {
    const on = vi.fn(async () => true);
    expect((await claimed({ mode: "explain", question_id: 7, answered: false }, on)).lang).toBe("de");
    expect((await claimed({ message: "Wie melde ich mich an?" }, on)).lang).toBe("de");
    expect((await claimed({ message: "إزاي أسجل؟" }, on)).lang).toBe("ar");
    expect(on).not.toHaveBeenCalled();
  });
});
