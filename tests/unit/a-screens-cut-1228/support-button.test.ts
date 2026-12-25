import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { floatingSupportHidden } from "@/lib/support-chat";

// a-screens-cut-1228: the fixed Support-Chat button covered "Nächste Frage" on /quiz
// and the action bars on /exam. The pixel proof is the handover walk (walk.cjs).
const read = (p: string) => readFileSync(join(__dirname, "..", "..", "..", p), "utf8");

describe("floating Support-Chat button", () => {
  it("is off on practice, on every exam screen and in the mentor, where it hid the crisis line", () => {
    for (const path of ["/quiz", "/quiz/", "/exam", "/exam/kaf", "/mentor", "/mentor/", "/mentor/chat"]) expect(floatingSupportHidden(path), path).toBe(true);
  });

  it("stays on every other page, look-alike paths included", () => {
    for (const path of ["/", "/library", "/flashcards", "/settings", "/exam-formats/stichprobentest", "/quizzes", "/mentor/packages", "/mentor/checkout", "/mentors", null, undefined]) expect(floatingSupportHidden(path), String(path)).toBe(false);
  });

  it("the Messenger still listens on those screens and loads only from a request to open", () => {
    const src = read("src/components/IntercomMessenger.tsx");
    expect(src).toContain("floatingSupportHidden(pathname)");
    expect(src).toMatch(/addEventListener\(OPEN_SUPPORT_EVENT/);
    expect(src.match(/loadMessenger\(identity\.app_id\)/g)).toHaveLength(1);
    expect(src.match(/void openMessenger\(\)/g)).toHaveLength(2);
  });

  it("practice carries its own entry from 1025 px, where /quiz has no menu", () => {
    expect(read("src/app/quiz/page.tsx").match(/hidden min-\[1025px\]:block[^\n]*<SupportChatEntry /g)).toHaveLength(2);
  });

  it("every exam screen without a menu carries its own support entry", () => {
    // The overview and the review of /exam, the KAF overview and the KAF marking.
    expect(read("src/app/exam/page.tsx").match(/<SupportChatEntry /g)).toHaveLength(2);
    // The overview opens on its title: focus on its language select moved the entry away under the first tap.
    expect(read("src/app/exam/page.tsx")).toMatch(/open=\{mobileDrawerOpen && !isDesktop\}[^\n]*kind="content"/);
    for (const file of ["src/components/exam-kaf/KafRunner.tsx", "src/components/exam-kaf/KafMarking.tsx"]) expect(read(file), file).toMatch(/<SupportChatEntry /);
    const entry = read("src/components/SupportChatEntry.tsx");
    expect(entry).toContain("useSupportChatAvailable()");
    expect(entry).toContain("openSupportChat");
  });
});
