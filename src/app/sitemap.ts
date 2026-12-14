import { liveGuidanceRoutes } from "@/lib/guidance/routes";
import type { MetadataRoute } from "next";
import { BLOG_POSTS } from "@/lib/blog";
import { PUBLIC_PLAN_PATH, publicPlanEnabled } from "@/lib/study-plan-public";
import { SELFTEST_PATH } from "@/lib/public-selftest";
import { publicSelftestEnabled } from "@/lib/public-selftest/flag";
import { answerPath, visibleAnswerPages } from "@/lib/answer-pages/registry";
import { sittingSitemapPaths } from "@/lib/sitting-pages";
import { PARTNER_PATH, partnerKitEnabled } from "@/lib/partner-kit";
import { deKpEnabled, DE_KP_ANSWER_SITEMAP } from "@/lib/de-kp";
import { HUB_READ_ON } from "@/lib/seo/kenntnispruefung-oesterreich-copy";

/**
 * Dynamic sitemap (served at /sitemap.xml). a-release-int-6 deleted the stale
 * static public/sitemap.xml (April, 4 URLs) that shadowed this route in
 * production; flag-gated pages appear only while their flag is on.
 *
 * Scope: only public-facing routes (no auth-gated pages, no /admin, no /api).
 *
 * NOTE (revised 2026-09-05, from measured data): the bare "/" IS listed and
 * /landing is not. Search Console for 25 Jun to 2 Sep 2026 attributes ALL 629
 * homepage impressions and 76 clicks to "/", not to /landing: Google indexes
 * and ranks the apex regardless of the 307. The previous setup pointed the
 * sitemap and the canonical at a URL Google had already declined to index,
 * so three signals disagreed with the one that earns 78% of our organic
 * clicks. They now all point at "/". Supersedes brand-sweep 2026-06-04.
 *
 * Priorities per MedPrüf launch brief + Apr-24 SEO sprint:
 *   1.0  — canonical homepage (/)
 *   0.9  — primary conversion surface (/pricing)
 *   0.8  — exam-specific SEO landing pages (Kenntnisprüfung, Stichprobentest, Pharma)
 *   0.7  — secondary marketing (/about, /materials)
 *   0.6  — blog index
 *   0.5  — blog posts, legal, changelog
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://medpruf.com";
  const now = new Date();
  // Apr-24 SEO sprint landed the new landing pages + blog — lock the
  // lastModified for those routes to that date so the signal reflects
  // the real launch, not the daily sitemap regen.
  const seoSprintDate = new Date("2026-04-24T00:00:00Z");
  const guidanceDate = new Date("2026-10-12T00:00:00Z");

  const blogPostEntries: MetadataRoute.Sitemap = BLOG_POSTS.map((p) => ({
    url: `${base}/blog/${p.slug}`,
    lastModified: p.updatedAt ? new Date(p.updatedAt) : new Date(p.publishedAt),
    changeFrequency: "monthly" as const,
    priority: 0.5,
  }));

  // Answer pages (a-answer-pages): listed only while ANSWER_PAGES_ENABLED is
  // "true" (and each page's own condition holds), with the English version as
  // an hreflang alternate.
  // a-seo-articles-en-1019: a guide with an English slug lists that URL as its own
  // entry too, with the same language pair.
  const answerEntries: MetadataRoute.Sitemap = visibleAnswerPages().flatMap((page) => {
    const languages = { "de-AT": `${base}${answerPath(page, "de")}`, en: `${base}${answerPath(page, "en")}`, "x-default": `${base}${answerPath(page, "de")}` };
    const entry = (url: string) => ({
      url,
      lastModified: new Date(`${page.checked_on}T00:00:00Z`),
      changeFrequency: "weekly" as const,
      priority: 0.6,
      alternates: { languages },
    });
    return page.en_slug ? [entry(languages["de-AT"]), entry(languages.en)] : [entry(languages["de-AT"])];
  });

  return [
    {
      url: `${base}/`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 1.0,
    },
    {
      url: `${base}/pricing`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    // Exam-specific SEO landing pages (Apr-24 sprint)
    {
      url: `${base}/kenntnispruefung-wien`,
      lastModified: seoSprintDate,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    // Austria-first hub (kr-1). lastModified is the read date of its official sources.
    {
      url: `${base}/kenntnispruefung-oesterreich`,
      lastModified: new Date(`${HUB_READ_ON}T00:00:00Z`),
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${base}/stichprobentest`,
      lastModified: seoSprintDate,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    {
      url: `${base}/pharmakologie-pruefung-wien`,
      lastModified: seoSprintDate,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    // Vienna registration guidance (b01, 2026-10-12). Facts carry their own
    // read-on stamps; the date marks when the pages went live.
    // a26: every live guidance route from the one registry (b07, b14 to b18, b22).
    ...liveGuidanceRoutes().map((route) => route.path).map(
      (path) => ({
        url: `${base}${path}`,
        lastModified: guidanceDate,
        changeFrequency: "weekly" as const,
        priority: 0.8,
      })
    ),
    // a-study-plan-magnet (M8): the public plan page, listed only while its flag is on.
    ...(publicPlanEnabled()
      ? [{ url: `${base}${PUBLIC_PLAN_PATH}`, lastModified: now, changeFrequency: "weekly" as const, priority: 0.7 }]
      : []),
    // a-public-selftest: listed only while the self-check is on (built at deploy).
    ...(publicSelftestEnabled()
      ? [{ url: `${base}${SELFTEST_PATH}`, lastModified: now, changeFrequency: "monthly" as const, priority: 0.7 }]
      : []),
    // a-partner-kit: /kooperation (indexable) only while PARTNER_KIT_ENABLED is on (built at deploy;
    // the organiser report /kooperation/bericht is noindex and never listed).
    ...(partnerKitEnabled()
      ? [{ url: `${base}${PARTNER_PATH}`, lastModified: now, changeFrequency: "monthly" as const, priority: 0.5 }]
      : []),
    // a-sitting-pages: one page per upcoming official sitting, only while SITTING_PAGES_ENABLED is on.
    ...sittingSitemapPaths(now).map((path) => ({
      url: `${base}${path}`,
      lastModified: guidanceDate,
      changeFrequency: "weekly" as const,
      priority: 0.7,
      alternates: { languages: { de: `${base}${path}`, en: `${base}${path}?lang=en` } },
    })),
    {
      url: `${base}/about`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${base}/materials`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      // Added 2026-09-05: /find-your-path drew 5 Search Console impressions
      // while being absent from our own sitemap.
      url: `${base}/find-your-path`,
      lastModified: seoSprintDate,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${base}/faq`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    // Blog index + posts
    {
      url: `${base}/blog`,
      lastModified: seoSprintDate,
      changeFrequency: "weekly",
      priority: 0.6,
    },
    ...blogPostEntries,
    ...answerEntries,
    // KP-DE (a-de-kp-surface-1112): listed only while DE_KP_ENABLED is on.
    ...(deKpEnabled() ? [{ url: `${base}/kenntnispruefung-deutschland`, lastModified: new Date("2026-11-12T00:00:00Z"), changeFrequency: "weekly" as const, priority: 0.6 }] : []),
    // Germany answer pages (a-dekp-answers-1214): same flag, no de-AT hreflang, separate from the Austrian answerEntries.
    ...(deKpEnabled() ? DE_KP_ANSWER_SITEMAP.map((e) => ({ url: `${base}${e.path}`, lastModified: new Date(`${e.checked_on}T00:00:00Z`), changeFrequency: "monthly" as const, priority: 0.5 })) : []),
    {
      url: `${base}/changelog`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.5,
    },
    {
      url: `${base}/privacy`,
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.5,
    },
    {
      url: `${base}/terms`,
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.5,
    },
    {
      url: `${base}/impressum`,
      lastModified: now,
      changeFrequency: "yearly",
      priority: 0.5,
    },
  ];
}
