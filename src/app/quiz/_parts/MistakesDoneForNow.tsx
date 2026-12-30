"use client";

/**
 * The calm end of a mistakes round without a ready question: every open mistake of the selection was
 * answered right less than a day ago. Says when the next one counts; one way on, back to /mistakes.
 */
import Link from "next/link";
import { Check } from "lucide-react";
import { EmptyState } from "@/components/ui";
import { t, type Lang } from "@/lib/i18n";
import { countsAgainAt } from "@/lib/mistake-session";
import { mistakesHref } from "./round-end-review-rule";

export default function MistakesDoneForNow({ lang, nextAt, examSource, topics }: {
  lang: Lang;
  nextAt: string;
  examSource: string;
  topics: readonly string[];
}) {
  return (
    <div role="status" data-testid="mistakes-done-for-now">
      <EmptyState
        tone="success"
        icon={<Check className="w-10 h-10" aria-hidden />}
        title={t("a23_mis_done_title", lang)}
        body={t("a23_mis_done_body", lang).replace("{when}", countsAgainAt(nextAt, lang) ?? "")}
        action={<Link href={mistakesHref(examSource, topics)} className="mp-btn mp-btn--primary min-h-11">{t("a23_mis_done_back", lang)}</Link>}
      />
    </div>
  );
}
