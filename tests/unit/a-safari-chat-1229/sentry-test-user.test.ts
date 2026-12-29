import { describe, expect, it } from "vitest";
import { isSentryTestUser } from "@/lib/sentry-capture";

describe("our own test accounts do not raise Sentry issues", () => {
  it("matches only an exact id on the list", () => {
    expect(isSentryTestUser("a-1", "a-1, b-2")).toBe(true);
    expect(isSentryTestUser("b-2", "a-1, b-2")).toBe(true);
    expect(isSentryTestUser("a", "a-1,b-2")).toBe(false);
  });
  it("keeps every learner loud: no list, an empty list or no user id", () => {
    expect(isSentryTestUser("a-1", undefined)).toBe(false);
    expect(isSentryTestUser("", "a-1,,")).toBe(false);
    expect(isSentryTestUser(undefined, "")).toBe(false);
  });
});
