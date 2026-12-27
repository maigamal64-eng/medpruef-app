import { describe, expect, it, vi } from "vitest";

describe("the invite after a round is counted only when it is on screen", () => {
  const device = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
  const open = { mounted: true, visible: true, dismissed: false };
  it("not eligible: no event, no flag; eligible later on the same device: shown and counted once", async () => {
    const { SHARE_PROMPT_KEY, recordSharePrompt, sharePromptOnScreen, sharePromptSeen } = await import("@/lib/quiz-share-prompt");
    const store = device(); const track = vi.fn();
    const visit = (eligible: boolean) => { const shown = !sharePromptSeen(store) && sharePromptOnScreen({ ...open, eligible }); recordSharePrompt(shown, store, track); return shown; };
    expect(visit(false)).toBe(false);
    expect(track).not.toHaveBeenCalled();
    expect(store.getItem(SHARE_PROMPT_KEY)).toBeNull();
    expect(visit(true)).toBe(true);
    expect(track).toHaveBeenCalledTimes(1);
    expect(store.getItem(SHARE_PROMPT_KEY)).toBe("1");
    expect(visit(true)).toBe(false);
    expect(track).toHaveBeenCalledTimes(1);
  });
  it("a repeated render counts once, and blocked storage does not stop the event", async () => {
    const { recordSharePrompt } = await import("@/lib/quiz-share-prompt");
    const track = vi.fn(); const store = device();
    recordSharePrompt(true, store, track); recordSharePrompt(true, store, track);
    expect(track).toHaveBeenCalledTimes(1);
    const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    recordSharePrompt(true, blocked, track);
    expect(track).toHaveBeenCalledTimes(2);
  });
  it("the quiz page stamps through this rule only", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/app/quiz/page.tsx", "utf8");
    expect(src).not.toContain("medpruef_quiz_share_shown_v1\"");
    expect(src.match(/"referral_share_prompt_shown"/g)).toHaveLength(1);
    expect(src).toMatch(/recordSharePrompt\(onScreen, safeStorage/);
  });
});
