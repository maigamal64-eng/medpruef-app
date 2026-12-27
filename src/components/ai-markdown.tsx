/**
 * The markdown element map of the AI answers, moved unchanged out of AIChatAssistant (assistant-1225) so
 * the help on the answered card (ai-help/AiHelpPanel) renders with the same map. The question bank's own
 * explanations use components/Markdown.tsx.
 */
import type { ReactNode } from "react";

// Markdown renderer — the project uses Tailwind v4 without the
// @tailwindcss/typography plugin, so `prose` classes are no-ops.
// We render each markdown element with explicit utility classes so
// the AI's strict-format output (TL;DR / headings / bullets / bold terms)
// renders properly on both user and assistant bubbles, in light + dark mode.
export const aiMarkdown = (role: "user" | "assistant") => {
  const isUser = role === "user";
  const strongColor = isUser ? "text-white" : "text-[var(--mp-viridian)]";
  const headingColor = isUser ? "text-white" : "text-[var(--mp-fg)]";
  const linkColor = isUser ? "text-white underline" : "text-[var(--mp-cta-blue)] underline";
  const codeBg = isUser
    ? "bg-white/20 text-white"
    : "bg-[var(--mp-border)] text-[var(--mp-fg)]";
  const blockquoteBorder = isUser ? "border-white/40" : "border-[var(--mp-viridian)]/40";
  return {
    // Mapped to the MPDS type scale (mp-h3/h4/body) so the AI
    // markdown output inherits the same display-font heading +
    // Inter-body pairing as every other surface. Previously these
    // used ad-hoc `text-sm font-display font-bold` classes which
    // drifted from the canonical ramp.
    h1: ({ children }: { children?: ReactNode }) => (
      <h3 className={`mp-h3 mt-3 mb-1.5 first:mt-0 ${headingColor}`}>{children}</h3>
    ),
    h2: ({ children }: { children?: ReactNode }) => (
      <h3 className={`mp-h3 mt-3 mb-1.5 first:mt-0 ${headingColor}`}>{children}</h3>
    ),
    h3: ({ children }: { children?: ReactNode }) => (
      // MPDS doesn't ship a dedicated mp-h4 yet; mp-ui (15px, semibold)
      // is the closest rung below mp-h3 (20px). Using mp-ui + bold
      // gives us a proper type-scale hop without introducing a new
      // token.
      <h4 className={`mp-ui font-bold mt-3 mb-1.5 first:mt-0 ${headingColor}`}>{children}</h4>
    ),
    h4: ({ children }: { children?: ReactNode }) => (
      <h5 className={`mp-small font-semibold mt-2.5 mb-1 first:mt-0 ${headingColor}`}>{children}</h5>
    ),
    p: ({ children }: { children?: ReactNode }) => (
      // Paragraphs inherit the wrapper's 14px + leading-relaxed so
      // chat bubbles stay compact. We keep the MPDS font stack via
      // mp-body-inline (font-family only), not the full 16px size.
      <p className="my-1.5 first:mt-0 last:mb-0 leading-relaxed" style={{ fontFamily: "var(--mp-font-body)" }}>{children}</p>
    ),
    ul: ({ children }: { children?: ReactNode }) => (
      <ul className="my-1.5 pl-5 list-disc space-y-1 marker:text-[var(--mp-fg-subtle)]">{children}</ul>
    ),
    ol: ({ children }: { children?: ReactNode }) => (
      <ol className="my-1.5 pl-5 list-decimal space-y-1 marker:text-[var(--mp-fg-subtle)]">{children}</ol>
    ),
    li: ({ children }: { children?: ReactNode }) => (
      <li className="leading-relaxed">{children}</li>
    ),
    strong: ({ children }: { children?: ReactNode }) => (
      <strong className={`font-semibold ${strongColor}`}>{children}</strong>
    ),
    em: ({ children }: { children?: ReactNode }) => (
      <em className="italic">{children}</em>
    ),
    a: ({ children, href }: { children?: ReactNode; href?: string }) => (
      <a href={href} target="_blank" rel="noopener noreferrer" className={linkColor}>{children}</a>
    ),
    code: ({ children }: { children?: ReactNode }) => (
      <code className={`px-1 py-0.5 rounded text-[12px] font-mono ${codeBg}`}>{children}</code>
    ),
    pre: ({ children }: { children?: ReactNode }) => (
      <pre className={`my-2 p-2.5 rounded-lg overflow-x-auto text-[12px] font-mono ${codeBg}`}>{children}</pre>
    ),
    blockquote: ({ children }: { children?: ReactNode }) => (
      <blockquote className={`my-2 pl-3 border-l-2 italic ${blockquoteBorder}`}>{children}</blockquote>
    ),
    hr: () => <hr className="my-3 border-[var(--mp-border)]" />,
  };
};
