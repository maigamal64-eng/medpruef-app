/**
 * Readers that get title, description, canonical and language tags inside <head>.
 * Next.js sends these tags late, inside <body>, to every reader not on its list, and it trusts
 * Googlebot to cope. Google accepts a canonical only in <head>: on 28 Dec 2026 it had recorded
 * none on all 99 of our pages that send it late (17 of 18 that send it early were fine).
 * The setting REPLACES the framework's list, so that list is repeated here; the unit test
 * compares it with the installed version. Visitors keep the streamed page.
 */
export const FRAMEWORK_BOTS =
  "[\\w-]+-Google|Google-[\\w-]+|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti|googleweblight";
/** Google search, and the search readers of the assistants (they do not run scripts). */
export const OWN_BOTS = "Googlebot|OAI-SearchBot|ChatGPT-User|GPTBot|PerplexityBot|Perplexity-User|ClaudeBot|Claude-User|Claude-SearchBot";
export const HEAD_FIRST_BOTS = new RegExp(`${FRAMEWORK_BOTS}|${OWN_BOTS}`, "i");
