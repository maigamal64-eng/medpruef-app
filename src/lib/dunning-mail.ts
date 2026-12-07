/**
 * Renewal / failed-charge dunning mail (moved out of the Whop webhook by
 * a-trial-checkout-1104 so the held first-purchase mail can be built by the
 * dunning-held cron with the same words). Formal Sie, no em dashes.
 */

export function escapeDunningHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** a-lock-dedupe-1119: where a first-purchase failure mail sends the learner (never a Whop billing page). */
export const DUNNING_FIRST_PRICING_URL = "https://medpruf.com/pricing?utm_source=email&utm_campaign=dunning_first";

/** A failed FIRST charge of a learner who has not paid: subscription_create and a free (or unknown) tier. */
export function isFirstPurchaseDunning(input: { billingReason: string | null; userTier: string | null }): boolean {
  return (input.billingReason ?? "").toLowerCase() === "subscription_create" && (input.userTier ?? "free").toLowerCase() === "free";
}

/**
 * a-lock-rebase-1208 (dunning a): a declined FIRST payment (Whop billing_reason subscription_create or
 * one_time) of a learner on the free tier gets no dunning mail at all: there is no membership to manage and
 * the learner is still retrying on /pricing (4b1afdf6 got 4 mails on 6 Dec). A decline with no billing
 * reason keeps its mail (it may be a renewal of a learner whose tier already lapsed). The card-trial
 * decline-help note is separate and unchanged. Free tier is the proxy for "no paid period now"; a lapsed
 * payer buying a new plan also has no live membership to fix, so the same rule fits.
 */
export function isUnpaidFirstPurchaseDecline(input: { billingReason: string | null; userTier: string | null }): boolean {
  if ((input.userTier ?? "free").toLowerCase() !== "free") return false;
  const reason = (input.billingReason ?? "").toLowerCase();
  return reason === "subscription_create" || reason === "one_time";
}

export function buildDunningMail(opts: {
  isDe: boolean;
  firstName: string | null;
  declineCode: string | null;
  recoveryUrl: string | null;
  actionUrl: string;
  /** a-lock-dedupe-1119: first-purchase failure copy (nothing was charged, retry from /pricing). Renewals leave it unset. */
  firstPurchase?: boolean;
}): { subject: string; html: string } {
  const { isDe, firstName, recoveryUrl } = opts;
  const esc = escapeDunningHtml;
  if (opts.firstPurchase) return buildFirstPurchaseDunningMail(opts);
  const href = esc(opts.actionUrl);
  const reason = opts.declineCode ? esc(opts.declineCode) : null;
  const subject = isDe
    ? "Aktion erforderlich: Ihre MedPrüf-Zahlung"
    : "Action required: your MedPrüf payment";
  const html = isDe
    ? `<p>Hallo${firstName ? ` ${esc(firstName)}` : ""},</p>` +
      `<p>die letzte Zahlung Ihrer MedPrüf-Mitgliedschaft konnte von Ihrer Bank nicht abgeschlossen werden${reason ? ` (Grund: ${reason})` : ""}. Ihr Pro-Zugang läuft sonst zum Ende der bezahlten Laufzeit aus.</p>` +
      (recoveryUrl
        ? `<p>Sie können das in einer Minute beheben: öffnen Sie den untenstehenden Whop-Link, bestätigen Sie die Zahlung oder aktualisieren Sie Ihre Karte, und alles läuft automatisch weiter.</p>` +
          `<p><a href="${href}">Zahlung jetzt abschließen</a></p>`
        : `<p>Sie können das in einer Minute beheben: öffnen Sie Ihre Whop-Abrechnung über den untenstehenden Link und hinterlegen Sie eine gültige Karte. Whop versucht die Zahlung danach automatisch erneut.</p>` +
          `<p><a href="${href}">Karte in Whop aktualisieren</a></p>`) +
      `<p>Falls Sie das Abo stattdessen beenden möchten, ist dafür kein weiterer Schritt nötig.</p>` +
      `<p>Mit freundlichen Grüßen<br>Das MedPrüf-Team</p>`
    : `<p>Hi${firstName ? ` ${esc(firstName)}` : ""},</p>` +
      `<p>The latest payment on your MedPrüf membership could not be completed${reason ? ` (reason: ${reason})` : ""}. Your Pro access runs until the end of the period you already paid for.</p>` +
      (recoveryUrl
        ? `<p>You can fix this in one minute: open the Whop link below and confirm the payment or update your card.</p>` +
          `<p><a href="${href}">Complete the payment now</a></p>`
        : `<p>You can fix this in one minute: open your Whop billing page below and add a working card. Whop then retries the payment automatically.</p>` +
          `<p><a href="${href}">Update your card on Whop</a></p>`) +
      `<p>If you would rather end the membership, no action is needed.</p>` +
      `<p>Best,<br>The MedPrüf Team</p>`;
  return { subject, html };
}

function buildFirstPurchaseDunningMail(opts: { isDe: boolean; firstName: string | null; declineCode: string | null; recoveryUrl: string | null }): { subject: string; html: string } {
  const { isDe, firstName, recoveryUrl } = opts;
  const esc = escapeDunningHtml;
  const name = firstName ? ` ${esc(firstName)}` : "";
  const reason = opts.declineCode ? esc(opts.declineCode) : null;
  const retry = `<a href="${esc(DUNNING_FIRST_PRICING_URL)}">https://medpruf.com/pricing</a>`;
  if (isDe) {
    return {
      subject: "Ihre MedPrüf-Zahlung wurde nicht abgeschlossen",
      html:
        `<p>Hallo${name},</p>` +
        `<p>Die Zahlung für Ihren MedPrüf-Zugang konnte nicht abgeschlossen werden${reason ? ` (Grund: ${reason})` : ""}. Es wurde nichts abgebucht.</p>` +
        (recoveryUrl ? `<p>Sie können dieselbe Zahlung hier abschließen: <a href="${esc(recoveryUrl)}">Zahlung jetzt abschließen</a></p>` : "") +
        `<p>${recoveryUrl ? "Oder Sie" : "Sie"} können es jederzeit erneut versuchen, auch mit einer anderen Karte oder Zahlungsart: ${retry}</p>` +
        `<p>Wenn ich helfen soll, antworten Sie einfach auf diese E-Mail.</p>` +
        `<p>Viele Grüße<br>[name]</p>`,
    };
  }
  return {
    subject: "Your MedPrüf payment was not completed",
    html:
      `<p>Hi${name},</p>` +
      `<p>The payment for your MedPrüf access could not be completed${reason ? ` (reason: ${reason})` : ""}. Nothing was charged.</p>` +
      (recoveryUrl ? `<p>You can complete the same payment here: <a href="${esc(recoveryUrl)}">Complete the payment now</a></p>` : "") +
      `<p>${recoveryUrl ? "Or you" : "You"} can try again at any time, also with another card or payment method: ${retry}</p>` +
      `<p>If you would like help, just reply to this email.</p>` +
      `<p>Best,<br>[name]</p>`,
  };
}
