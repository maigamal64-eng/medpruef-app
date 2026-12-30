/** The length of a mistakes round, its calm end and the time it names. */
import { describe, expect, it } from "vitest";
import { readMistakesWaiting } from "@/app/quiz/_parts/mistakes-round";
import { countsAgainAt, mistakeRoundTotal, planMistakeSession } from "@/lib/mistake-session";

const round = (ready: number[], waiting = 0) => ({ ready, waiting, nextAt: waiting ? "2027-01-03T08:14:00.000Z" : null });

describe("length of a mistakes round", () => {
  it("is the number of ready mistakes", () => {
    expect(planMistakeSession(mistakeRoundTotal(round([50, 51, 52], 49)))).toEqual({ target: 3, remaining: 0 });
  });
  it("a question opened from the list is one more only when it is not a ready one", () => {
    expect(mistakeRoundTotal(round([50, 51], 5), [7])).toBe(3);
    expect(mistakeRoundTotal(round([50, 51], 5), [51])).toBe(2);
    expect(mistakeRoundTotal(round([], 5), [7])).toBe(1);
  });
  it("a resumed round is what was answered plus what is ready now", () => {
    // 1 to 3 answered in it: 3 was wrong again and is ready, but not served twice.
    expect(mistakeRoundTotal(round([3, 4, 5], 2), [1, 2, 3])).toBe(5);
  });
  it("an unknown round has no length", () => {
    expect(mistakeRoundTotal(null)).toBeNull();
    expect(planMistakeSession(mistakeRoundTotal(undefined)).target).toBeNull();
  });
});

describe("the calm end", () => {
  it("is read from the empty answer only when both values are there", () => {
    expect(readMistakesWaiting(new Headers({ "x-mistakes-waiting": "49", "x-mistakes-next-at": "2027-01-03T08:14:00.000Z" }))).toEqual({ count: 49, nextAt: "2027-01-03T08:14:00.000Z" });
    expect(readMistakesWaiting(new Headers())).toBeNull();
    expect(readMistakesWaiting(new Headers({ "x-mistakes-waiting": "0", "x-mistakes-next-at": "2027-01-03T08:14:00.000Z" }))).toBeNull();
    expect(readMistakesWaiting(new Headers({ "x-mistakes-waiting": "3", "x-mistakes-next-at": "bald" }))).toBeNull();
  });
  it("names the time in Vienna, never too early", () => {
    expect(countsAgainAt("2027-01-02T08:14:00.000Z", "de")).toBe("Samstag, 2. Jänner, 09:14 Uhr (Wiener Zeit)");
    expect(countsAgainAt("2027-01-02T08:14:00.001Z", "en")).toBe("Saturday 2 January, 09:15 (Vienna time)");
    // Past midnight in Vienna, summer time.
    expect(countsAgainAt("2027-07-01T22:05:00Z", "de")).toBe("Freitag, 2. Juli, 00:05 Uhr (Wiener Zeit)");
    expect(countsAgainAt(null, "de")).toBeNull();
    expect(countsAgainAt("x", "de")).toBeNull();
  });
});
