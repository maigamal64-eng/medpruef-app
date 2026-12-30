import type { FakeCall, FakeResult } from "./fake-supabase";

/**
 * Answers the opt-in read of src/lib/marketing-consent/senders.ts with "agreed"
 * for every id asked (a-optin-live-0102), so a sender's older tests keep
 * proving their own rules. What happens without the opt-in is proven in
 * tests/unit/a-optin-live-0102/senders.test.ts. Undefined for any other call.
 */
export function everyoneOptedIn(call: FakeCall): FakeResult | undefined {
  if (call.table !== "users" || !/marketing_opt_in/.test(call.columns ?? "")) return undefined;
  const ids = (call.filters.find((f) => f.kind === "in" && f.column === "id")?.value ?? []) as string[];
  return { data: ids.map((id) => ({ id, marketing_opt_in: true, email_verified_at: "2026-10-01T00:00:00Z", email_status: "valid" })) };
}
