/** fyp_out_route_kp_p in RU, UK, TR and AR says what the DE and EN line says. */
import { describe, expect, it } from "vitest";
import { EXTRA_TRANSLATIONS } from "@/lib/i18n-extra";

const KEY = "fyp_out_route_kp_p";
const LANGS = ["ru", "uk", "tr", "ar"] as const;
const lines = LANGS.map((l) => [l, (EXTRA_TRANSLATIONS as Record<string, Record<string, string>>)[l]?.[KEY]] as const);

describe("Kenntnisprüfung route line", () => {
  it.each(lines)("%s names SIP4a, SIP5a, ÖÄK and Bescheid in Latin script", (_l, text) => {
    expect(text).toBeTruthy();
    for (const word of ["SIP4a", "SIP5a", "ÖÄK", "Arztprüfung", "Bescheid"]) expect(text).toContain(word);
  });
  it.each(lines)("%s no longer claims the Vienna bank is the ÖÄK Arztprüfung", (_l, text) => {
    expect(text).not.toMatch(/Kenntnisprüfung/);
    expect(text).not.toMatch(/3 раза|3 рази|3 kez|3 مرات/);
    expect(text).not.toMatch(/[–—]/);
  });
});
