import { describe, expect, it } from "vitest";
import {
  analyticsPagePath,
  hasSensitiveAnalyticsLocation,
  hasSensitiveAnalyticsQuery,
  normalizeEventTimestamp,
  normalizeTrackedPath,
} from "@/lib/telemetry-normalize";

describe("telemetry normalization", () => {
  const now = new Date("2026-09-26T12:00:00.000Z");

  it("replaces invalid, historical, and implausibly future event clocks with receipt time", () => {
    expect(normalizeEventTimestamp("1978-08-01T00:00:00.000Z", now)).toBe(now.toISOString());
    expect(normalizeEventTimestamp("not-a-date", now)).toBe(now.toISOString());
    expect(normalizeEventTimestamp("2026-09-27T00:00:00.000Z", now)).toBe(now.toISOString());
  });

  it("preserves a plausible client timestamp", () => {
    expect(normalizeEventTimestamp("2026-09-26T11:59:00.000Z", now)).toBe("2026-09-26T11:59:00.000Z");
  });

  it("drops query and fragment data and templates identifier segments", () => {
    expect(normalizeTrackedPath("/admin/users/123456?email=private@example.com#row"))
      .toBe("/admin/users/:id");
    expect(normalizeTrackedPath("https://medpruf.com/quiz?userId=secret"))
      .toBe("/quiz");
  });

  it("rejects empty or invalid route values", () => {
    expect(normalizeTrackedPath("   ")).toBeNull();
    expect(normalizeTrackedPath(null)).toBeNull();
  });

  it("removes credential and OAuth queries from third-party page paths", () => {
    expect(analyticsPagePath("/", "?tg_token=live-bearer&utm_source=telegram")).toBe("/");
    expect(analyticsPagePath("/oauth/callback", "?code=one-time-code&state=csrf-value")).toBe("/oauth/callback");
    expect(analyticsPagePath("/", "?%74g_token=encoded-bearer")).toBe("/");
    expect(hasSensitiveAnalyticsQuery("?oauth%5Bstate%5D=encoded-state")).toBe(true);
    expect(hasSensitiveAnalyticsQuery("?next=%252F%253Faccess_token%253Dnested-bearer")).toBe(true);
    expect(hasSensitiveAnalyticsLocation({ search: "", hash: "#access_token=fragment-bearer" })).toBe(true);
  });

  it("preserves ordinary campaign and navigation queries for attribution", () => {
    const query = "?utm_source=telegram&utm_medium=bot&utm_campaign=fristen&examSource=pharma";
    expect(hasSensitiveAnalyticsQuery(query)).toBe(false);
    expect(analyticsPagePath("/quiz", query)).toBe(`/quiz${query}`);
  });
});
