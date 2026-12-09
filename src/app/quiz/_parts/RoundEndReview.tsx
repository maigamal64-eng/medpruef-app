"use client";

/**
 * RoundEndReview (a-round-end-review-1208): the primary next step on the quiz
 * round-end card after a round with misses. Links to /mistakes (a free learner
 * meets the existing wrong_only gate there). UI only: no payment, grant or price code.
 * Rule and flag: round-end-review-rule.ts.
 */

import Link from "next/link";
import { t, type Lang } from "@/lib/i18n";
import { trackEvent } from "@/lib/tracker";
import { mistakesHref } from "./round-end-review-rule";

export default function RoundEndReview({
  lang,
  examSource,
  topics,
  signedIn,
  tier,
}: {
  lang: Lang;
  examSource: string;
  topics: readonly string[];
  signedIn: boolean;
  tier: string;
}) {
  return (
    <div className="mb-3" data-testid="round-end-review">
      <Link
        href={mistakesHref(examSource, topics)}
        onClick={() => trackEvent("round_end_review_click", { signedIn, tier, examSource })}
        className="mp-btn mp-btn--primary mp-btn--cta w-full"
        aria-describedby="round-end-review-hint"
      >
        {t("round_end_review_cta", lang)}
      </Link>
      <p id="round-end-review-hint" className="text-xs text-[var(--mp-fg-subtle)] mt-1.5">{t("round_end_review_hint", lang)}</p>
    </div>
  );
}
