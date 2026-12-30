/**
 * a-chat-credits (review L3): /gratis/<code> tells everyone that a question usually costs about one credit.
 * For a signed in learner on the paid model (`message_cap_credits` in their own usage) that is not true: they
 * read the same line as in the mentor. Everyone else, and any failed read, keeps today's text.
 */
import { freeCreditsCopy, type FreeCreditsLang } from "./free-credits-copy";

/** The true cost line of this account, or null when today's sentence is true for it (or the read failed). */
export async function accountCostLine(lang: FreeCreditsLang, readUsage: () => Promise<Response>): Promise<string | null> {
  try {
    const res = await readUsage();
    if (!res.ok) return null;
    const usage = (await res.json()) as { message_cap_credits?: unknown } | null;
    const cap = usage?.message_cap_credits;
    if (typeof cap !== "number" || !(cap > 0)) return null;
    // Loaded only for these accounts: the public page stays as light as it is.
    const { messageCostText } = await import("@/components/mentor/view-model");
    return messageCostText(cap, lang);
  } catch {
    return null;
  }
}

/** Today's paragraph; with a cost line of the account its last sentence is that line. */
export function landingWhatText(lang: FreeCreditsLang, costLine: string | null): string {
  const c = freeCreditsCopy(lang);
  return costLine ? c.landingWhat.replace(c.landingCost, () => costLine) : c.landingWhat;
}
