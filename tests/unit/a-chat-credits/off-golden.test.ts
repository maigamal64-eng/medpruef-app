/**
 * a-chat-credits rule 1: with the switch off every request, ledger row, answer, 402 and /usage body is
 * what commit 6e1ebc312 produced, for free and paying accounts. The fixture was recorded on that commit,
 * before any code of this feature (GOLDEN_RECORD=1 writes it; never record again with the feature in place).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { goldenRun } from "./setup";

const FILE = resolve(__dirname, "fixtures/switch-off.json");

describe("switch off: byte for byte the behaviour of 6e1ebc312", () => {
  it.runIf(process.env.GOLDEN_RECORD === "1")("records the fixture", async () => {
    writeFileSync(FILE, `${JSON.stringify(await goldenRun(), null, 1)}\n`);
  });

  it("golden requests, ledger rows, replies and usage are unchanged", async () => {
    expect(existsSync(FILE)).toBe(true);
    expect(JSON.stringify(await goldenRun())).toBe(JSON.stringify(JSON.parse(readFileSync(FILE, "utf8"))));
  });
});
