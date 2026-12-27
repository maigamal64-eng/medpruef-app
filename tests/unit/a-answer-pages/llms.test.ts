import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { LLMS_TXT_BASE } from "@/lib/agent-docs/llms-txt";
import { renderLlmsTxt } from "@/lib/agent-docs/render-llms";
import { ANSWER_PAGES, answerPath } from "@/lib/answer-pages/registry";

// sha256 of the flag-off llms.txt body. Moved from public/llms.txt (origin/main 2a7cfad5,
// 075058bd...) by a-answer-pages; re-pinned by a-lektor-copy-1a F01 (15 Oct 2026), which
// corrected the provenance, exam-name and free-sample claims; re-pinned by a-maker-line-1205 (5 Dec 2026):
// maker title "founder of [name]" (canonical title, [name]'s yes 5 Dec). Change it only with a Lektor read.
// re-pinned by a-hub-oesterreich-1208 (8 Dec 2026): one line listing /kenntnispruefung-oesterreich (no price).
// re-pinned by a-wed-build2-1230 (27 Dec 2026): one sentence on /selbsttest, ordered in PLAN.md move 3;
// Lektor's read of that sentence is a release condition in the handover of a-wed-build-1230.
const PUBLIC_LLMS_SHA = "24af041defd23cb9a49cbeb913954f0b4037edfb86c5f8668e3ac37634c8f1c3";
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

describe("llms.txt route body", () => {
  it("is the pinned body while the flag is off", () => {
    expect(sha(LLMS_TXT_BASE)).toBe(PUBLIC_LLMS_SHA);
    expect(renderLlmsTxt({})).toBe(LLMS_TXT_BASE);
    expect(renderLlmsTxt({ ANSWER_PAGES_ENABLED: "1" })).toBe(LLMS_TXT_BASE);
  });

  it("lists every answer page except the mentor page when on, before Pricing", () => {
    const on = renderLlmsTxt({ ANSWER_PAGES_ENABLED: "true", NEXT_PUBLIC_MENTOR_PUBLIC_COPY: "true" });
    const listed = ANSWER_PAGES.filter((p) => p.llms !== false);
    expect(listed.length).toBeGreaterThan(0);
    for (const page of listed) expect(on).toContain(`https://medpruf.com${answerPath(page)}`);
    for (const page of ANSWER_PAGES.filter((p) => p.llms === false)) expect(on).not.toContain(answerPath(page));
    expect(on.indexOf("## Short answers")).toBeLessThan(on.indexOf("## Pricing"));
    expect(on).toContain("\n\n## Short answers (exam logistics)\n\n");
    expect(on.replace(/## Short answers[\s\S]*?\n\n(?=## Pricing)/, "")).toBe(LLMS_TXT_BASE);
  });

  it("the route serves the rendered body as text", async () => {
    const { GET } = await import("@/app/llms.txt/route");
    const res = GET();
    expect(res.headers.get("content-type")).toContain("text/plain");
    expect(await res.text()).toBe(renderLlmsTxt());
  });
});
