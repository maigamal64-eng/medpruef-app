import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { t } from "@/lib/i18n";

// a-chat-mail-1227: a tap on the support chat must never end in nothing. The behaviour
// (silent chat, chat in time, late chat) is proven in the browser walk of the release.
const src = readFileSync(join(__dirname, "..", "..", "..", "src/components/IntercomMessenger.tsx"), "utf8");

describe("support chat that stays silent", () => {
  it("asks the chat to report its opening before it is told to open, and waits at most six seconds", () => {
    expect(src).toMatch(/CHAT_SHOW_WAIT_MS = 6000/);
    const at = (s: string) => { const i = src.indexOf(s); expect(i, s).toBeGreaterThan(-1); return i; };
    expect(at('messenger?.("boot"')).toBeLessThan(at('messenger?.("onShow"'));
    expect(at('messenger?.("onShow"')).toBeLessThan(at("window.setTimeout(() => { if (current !== generation.current || chatWindowVisible()) return;"));
    expect(at("setSilentOn(pathname)")).toBeLessThan(at('messenger?.("show")'));
  });

  it("is not reset by the chat's own storage writes, only by a changed sign-in (Safari's engine, 29 Dec 2026)", () => {
    expect(src).toContain("if (getSessionToken() !== sessionToken.current) sync();");
    expect(src).not.toContain('addEventListener("storage", sync)');
    expect(src).toContain('removeEventListener("storage", onStorage)');
  });

  it("stops the timer on sign-out, on unmount and on a new tap", () => {
    expect(src.match(/window\.clearTimeout\(showTimer\.current\)/g)).toHaveLength(3);
  });

  it("believes the window on the page, not the chat's word (Safari's engine, 28 Dec 2026)", () => {
    expect(src).toMatch(/"onShow"[^\n]*chatWindowVisible\(\)\) setSilentOn\(null\)/);
    expect(src).toContain("box.width > 100 && box.height > 100");
  });

  it("belongs to the page of the tap and never sits in a modal over a chat that opened unseen", () => {
    expect(src).toContain("silentOn !== null && silentOn === pathname");
    expect(src).toContain("open={(opening || error) && !statusClosed}");
    expect(src).toContain("z-[70]");
  });

  it("shows the address as a mail link on both kinds of page, in German and English", () => {
    expect(src).toContain("href={`mailto:${BILLING_SUPPORT_EMAIL}`}");
    expect(src).toContain("support_chat_silent");
    expect(t("support_chat_silent", "de")).toBe("Es öffnet sich kein Chat? Bitte schreiben Sie an");
    expect(t("support_chat_silent", "en")).toBe("No chat window? Please write to");
    expect(src.match(/\{notice\}|error \? notice/g)).toHaveLength(3);
  });
});
