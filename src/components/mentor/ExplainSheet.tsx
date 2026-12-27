"use client";

/**
 * a-explain-button-1214 (SPEC R13): the mentor over the practice card, so the learner comes back to
 * the same question (leaving /quiz would start a new round). A fixed overlay: full screen on phones,
 * a 480 px right panel from lg. Its height follows visualViewport so the composer stays above the
 * phone keyboard; it pushes one history entry so the phone back button closes it; focus moves in and
 * is restored on close; Escape closes. The chat loads lazily so the quiz bundle does not grow.
 * Rendered into document.body (a transformed or stacked ancestor of the card would otherwise trap a
 * fixed overlay inside the card), above the nav and banner and below dialogs it opens (--mp-z-sheet).
 */
import dynamic from "next/dynamic";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { entryLang, entryT } from "./entries/entry-copy";
import type { ExplainMoment } from "./explain-sheet-state";
import type { MentorEntryContext } from "./entry";

const MentorChatScreen = dynamic(() => import("./MentorChatScreen"), { ssr: false, loading: () => <div role="status" className="flex-1" aria-busy="true" /> });

/** A double click on the door: the shade comes under the pointer before its second click. */
const SAME_PRESS_MS = 600;

const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface ExplainSheetInput {
  questionId: number;
  moment: ExplainMoment;
  lang: string;
  /** The drafted message for the composer (never auto-sent, unless `autoSend`). */
  draft: string;
  /** After answering: the chosen option text(s), as the v1 entry sends them. */
  selectedOptionText?: string;
  /** assistant-1225: the door on the card sends the prepared question itself (explain-sheet-state.ts autoSendDecision). */
  autoSend?: boolean;
  onClose: () => void;
  onFallback?: () => void;
}

export function ExplainSheet({ questionId, moment, lang, draft, selectedOptionText, autoSend, onClose, onFallback }: ExplainSheetInput) {
  const root = useRef<HTMLDivElement>(null);
  const pushed = useRef(false);
  const closing = useRef(false);
  const openedAt = useRef(0);
  useEffect(() => { openedAt.current = Date.now(); }, []);
  const [viewport, setViewport] = useState<{ h: number; top: number } | null>(null);

  const entry = useMemo<MentorEntryContext>(() => ({
    mode: "explain", entry: "question", questionId, answered: moment === "after_answer", draft,
    ...(moment === "after_answer" && selectedOptionText ? { selectedOptionText } : {}),
  }), [questionId, moment, draft, selectedOptionText]);

  // One history entry: the phone back button closes the sheet instead of leaving /quiz.
  useEffect(() => {
    try { window.history.pushState({ ...(window.history.state ?? {}), explainSheet: true }, ""); pushed.current = true; } catch { /* history is optional */ }
    const onPop = () => { pushed.current = false; if (!closing.current) { closing.current = true; onClose(); } };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- one entry per open; onClose is read when it fires
  }, []);

  const requestClose = useCallback(() => {
    if (closing.current) return;
    if (pushed.current) { try { window.history.back(); return; } catch { /* fall through */ } }
    closing.current = true;
    onClose();
  }, [onClose]);

  // Focus moves in on open and returns to the button on close.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    return () => { before?.focus?.({ preventScroll: true }); };
  }, []);

  // The composer stays above the phone keyboard: follow the visible viewport (as MentorFrame does).
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setViewport({ h: vv.height, top: vv.offsetTop });
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => { vv.removeEventListener("resize", update); vv.removeEventListener("scroll", update); };
  }, []);

  // Keep the card behind from scrolling while the sheet is open.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") { e.stopPropagation(); requestClose(); return; }
    if (e.key !== "Tab" || !root.current) return;
    const items = [...root.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (!items.length) { e.preventDefault(); return; }
    const first = items[0], last = items[items.length - 1], active = document.activeElement;
    if (e.shiftKey && (active === first || active === root.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  };

  const style = { "--sheet-h": viewport ? `${viewport.h}px` : "100dvh", "--sheet-top": viewport ? `${viewport.top}px` : "0px" } as CSSProperties;
  const dialogLabel = entryT("explain_cta", entryLang(lang));
  const frame = (
    <div data-explain-sheet className="fixed inset-0 z-[var(--mp-z-sheet)]" style={style}>
      {/* From lg the card stays visible beside a 480 px panel; a tap on the shade closes it, not the second click of the one that opened it. */}
      <div aria-hidden className="absolute inset-0 hidden bg-black/30 lg:block" onClick={() => { if (Date.now() - openedAt.current > SAME_PRESS_MS) requestClose(); }} />
      <div
        ref={root}
        role="dialog"
        aria-modal="true"
        aria-label={dialogLabel}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className="absolute inset-x-0 top-[var(--sheet-top)] flex h-[var(--sheet-h)] flex-col overflow-hidden bg-[var(--mp-bg)] outline-none lg:inset-x-auto lg:end-0 lg:top-0 lg:h-full lg:w-[480px] lg:border-s lg:border-[var(--mp-border)] lg:shadow-xl"
      >
        <MentorChatScreen sheet={{ entry, moment, autoSend, onClose: requestClose, onFallback }} />
      </div>
    </div>
  );
  // The server renderer has no document (and no portal); the sheet only ever opens after a tap in the browser.
  return typeof document === "undefined" ? frame : createPortal(frame, document.body);
}

export default ExplainSheet;
