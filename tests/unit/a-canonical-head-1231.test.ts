import { describe, expect, it } from "vitest";
import { HTML_LIMITED_BOT_UA_RE } from "next/dist/shared/lib/router/utils/html-bots";
import { shouldServeStreamingMetadata } from "next/dist/server/lib/streaming-metadata";
import { FRAMEWORK_BOTS, HEAD_FIRST_BOTS } from "@/lib/seo/head-first-bots";

const late = (ua: string) => shouldServeStreamingMetadata(ua, HEAD_FIRST_BOTS.source);

describe("readers that get the page tags inside <head>", () => {
  it("keeps the list of the installed framework version", () => {
    expect(new RegExp(FRAMEWORK_BOTS).source).toBe(HTML_LIMITED_BOT_UA_RE.source);
  });
  it.each([
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
    "Mozilla/5.0 (compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot)",
    "WhatsApp/2.23",
  ])("early for %s", (ua) => expect(late(ua)).toBe(false));
  it.each([
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
  ])("unchanged for a visitor: %s", (ua) => expect(late(ua)).toBe(true));
});
