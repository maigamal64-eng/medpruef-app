/**
 * assistant-1225, SPEC sections 2 and 9.1: with `mentor_start_v3` off the mentor's own page renders exactly
 * what it rendered before, in every balance state. The hashes were recorded on the code before the new start
 * page was written ("disabled" on the 28 December release, which put the crisis line there); a change here means
 * a learner without the switch sees something new.
 */
import { createElement } from "react";
import { createHash } from "node:crypto";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MentorUsageResponse } from "@/lib/mentor/contract";

const h = vi.hoisted(() => ({ lang: "de", usage: { status: "loading" } as unknown, offers: [] as unknown[], search: "" }));
vi.hoisted(async () => { (globalThis as Record<string, unknown>).React = await import("react"); });
// The balance and the packages arrive by network; here they are the first value of their state.
vi.mock("react", async (orig) => {
  const real = await orig<typeof import("react")>();
  const isUsage = (v: unknown) => typeof v === "object" && v !== null && Object.keys(v).length === 1 && (v as { status?: unknown }).status === "loading";
  return { ...real, useState: (init: unknown) => real.useState(isUsage(init) ? h.usage : Array.isArray(init) && init.length === 0 ? h.offers : init) };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/mentor", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/mentor/MentorFrame", () => ({ useMentorSession: () => ({ uiLang: h.lang, navLang: "de", userId: "u1", userName: "", totalXp: 0, resolved: true }), default: (p: { children: unknown }) => p.children }));

import MentorChatScreen from "@/components/mentor/MentorChatScreen";

const mark = (html: string) => `${html.length}:${createHash("sha256").update(html).digest("hex").slice(0, 16)}`;
const page = () => mark(renderToStaticMarkup(createElement(MentorChatScreen)));
const base = { state: "ok", credits_left: 25, messages_left_estimate: 20, next_expiry: null, sources: ["gift"], subscriptions: [], can_buy: true, v2: true } as unknown as MentorUsageResponse;
const ready = (over: Record<string, unknown> = {}) => ({ status: "ready", usage: { ...base, ...over } });
const OFFERS = [
  { package_id: "mentor_basis", kind: "subscription", period_days: 30, price_eur_cents: 490, credits: 150 },
  { package_id: "mentor_topup", kind: "one_time", period_days: null, price_eur_cents: 1000, credits: 400 },
];

beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-25T10:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });
beforeEach(() => { h.lang = "de"; h.usage = { status: "loading" }; h.offers = []; });

describe("mentor_start_v3 off: the first screen of before", () => {
  it("in every balance state", () => {
    const states: Record<string, [unknown, unknown[]?]> = {
      loading: [{ status: "loading" }],
      error: [{ status: "error" }],
      disabled: [{ status: "disabled" }],
      credits: [ready()],
      creditsNoV2: [ready({ v2: undefined })],
      low: [ready({ state: "low", credits_left: 3 })],
      freeTaste: [ready({ sources: ["none"], trial: { credits: 5, credits_left: 5, expires_at: "2027-01-10T00:00:00Z", expired: false, free_taste: true } })],
      resting: [ready({ state: "resting" })],
      none: [ready({ state: "none", credits_left: 0, sources: ["none"], referral_credits: 100 }), OFFERS],
      noneNoOffer: [ready({ state: "none", credits_left: 0, sources: ["none"], can_buy: false })],
      exhausted: [ready({ state: "exhausted", credits_left: 0, sources: ["none"], referral_credits: 100 }), OFFERS],
      exhaustedPro: [ready({ state: "exhausted", credits_left: 0, sources: ["pro_included"], current_grant: 200, renewal_at: "2027-01-03T00:00:00Z" }), OFFERS],
    };
    const seen = Object.fromEntries(Object.entries(states).map(([name, [usage, offers]]) => { h.usage = usage; h.offers = offers ?? []; return [name, page()]; }));
    expect(seen).toMatchInlineSnapshot(`
      {
        "credits": "12306:c90e9346aa95c568",
        "creditsNoV2": "12306:c90e9346aa95c568",
        "disabled": "5262:21c1e5522d7a9985",
        "error": "11493:1ce794acf0c2d108",
        "exhausted": "9609:0bef9e0c7ac26ac5",
        "exhaustedPro": "8856:40b16852311f350b",
        "freeTaste": "11631:8679acd41bece8c3",
        "loading": "12329:4ddbb9b867e8474e",
        "low": "12939:fcd11e6ce2989cea",
        "none": "10954:6f9efb79ddcfb636",
        "noneNoOffer": "9968:ffa186ef12864444",
        "resting": "8432:dcd0ba08099bb74b",
      }
    `);
  });
  it("in the other languages", () => {
    const seen = Object.fromEntries(["en", "ru", "uk", "tr", "ar"].map((lang) => { h.lang = lang; h.usage = ready(); h.offers = []; const credits = page(); h.usage = ready({ state: "none", credits_left: 0, sources: ["none"] }); h.offers = OFFERS; return [lang, [credits, page()]]; }));
    expect(seen).toMatchInlineSnapshot(`
      {
        "ar": [
          "12270:96cc2973618f665c",
          "9928:9a74c12a1da9f5fa",
        ],
        "en": [
          "12270:96cc2973618f665c",
          "9928:9a74c12a1da9f5fa",
        ],
        "ru": [
          "12227:ff7322689fafe9c9",
          "9908:a2fe2ebd610578c5",
        ],
        "tr": [
          "12265:5020b32f7deb5690",
          "9949:4e7cfa4a91841168",
        ],
        "uk": [
          "12227:4451e5d2f117fbd2",
          "9914:4885b9b95de92751",
        ],
      }
    `);
  });
});
