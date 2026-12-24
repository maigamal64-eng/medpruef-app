/**
 * Brings the next question into view. "Nächste Frage" sits below the explanation,
 * so on a phone the new question arrived with its stem above the screen: a single
 * choice question could be answered unread, and focus fell to the page body.
 */
export interface QuestionBox {
  /** Top of the question card and bottom of its stem, in viewport pixels. */
  cardTop: number;
  stemBottom: number;
  /** What sticky bars leave free. */
  viewTop: number;
  viewBottom: number;
}

/** False while the card's top and its whole stem are already readable, so nothing jumps. */
export function needsReveal(box: QuestionBox): boolean {
  return box.cardTop < box.viewTop || box.stemBottom > box.viewBottom;
}

const OPEN_OVERLAY = '[role="dialog"], [role="alertdialog"], [data-study-overlay]';

/**
 * Scrolls the question card below the sticky bars and focuses its stem, like the
 * exam runner. The bars' heights are the page's own scroll padding (globals.css).
 * The jump is instant: nothing to animate for prefers-reduced-motion. An open
 * dialog keeps its focus and its place.
 */
export function revealQuestion(doc: Document = document): void {
  const stem = doc.querySelector<HTMLElement>("[data-question-heading]");
  const view = doc.defaultView;
  if (!stem || !view || doc.querySelector(OPEN_OVERLAY)) return;
  // The wrapper, not the card: the card slides in, which would shift the target.
  const card = stem.closest<HTMLElement>("[data-quiz-question]") ?? stem;
  const padding = view.getComputedStyle(doc.documentElement);
  if (needsReveal({
    cardTop: card.getBoundingClientRect().top,
    stemBottom: stem.getBoundingClientRect().bottom,
    viewTop: Number.parseFloat(padding.scrollPaddingTop) || 0,
    viewBottom: view.innerHeight - (Number.parseFloat(padding.scrollPaddingBottom) || 0),
  })) card.scrollIntoView({ block: "start", behavior: "instant" });
  stem.focus({ preventScroll: true });
}
