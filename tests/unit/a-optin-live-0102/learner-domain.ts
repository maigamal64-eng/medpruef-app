import type { AccountLike } from "@/lib/admin/money-rules";

/**
 * The app counts every example.org address as a test account. These tests need made-up LEARNERS, and a made-up address at a
 * real mail provider could belong to somebody. So here, and only here, example.org counts as a learner's domain; every
 * other staff rule stays the real one. Use: vi.mock("@/lib/admin/money-rules", (orig) => learnerDomain(orig)).
 */
export async function learnerDomain(importOriginal: () => Promise<unknown>) {
  const real = (await importOriginal()) as typeof import("@/lib/admin/money-rules");
  return {
    ...real,
    isStaffOrTestAccount: (u: AccountLike | null | undefined) =>
      real.isStaffOrTestAccount(u?.email?.endsWith("@example.org") ? { ...u, email: null } : u),
  };
}
