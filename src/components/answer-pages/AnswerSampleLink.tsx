"use client";

import PublicStudyLink from "@/components/PublicStudyLink";
import { freeStudyDestination } from "@/lib/auth-entry";
import type { ExamSourceId } from "@/lib/topics";

/** Free-sample entry for one bank (client: auth-entry reads browser storage). */
export default function AnswerSampleLink({ bank, label, campaign, content }: {
  bank: ExamSourceId; label: string;
  /** a-sipfeb-answers-1221: utm_campaign of this page's link, with the page slug as utm_content. */
  campaign?: string; content?: string;
}) {
  const utm = campaign ? new URLSearchParams({ utm_source: "answer_page", utm_medium: "site", utm_campaign: campaign, ...(content ? { utm_content: content } : {}) }).toString() : undefined;
  return <PublicStudyLink href={freeStudyDestination(bank)} utm={utm} data-answer-sample
    className="mp-btn mp-btn--primary mt-3 inline-flex min-h-11 items-center justify-center !no-underline !text-[var(--mp-fg-on-cta-blue)]">
    {label}
  </PublicStudyLink>;
}
