import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(process.cwd(), "scripts/indexnow-submit.mjs");
const run = (args: string[]) => spawnSync("node", [SCRIPT, ...args], { encoding: "utf8", cwd: process.cwd() });

describe("a-answers-b6-1127 deliverable 4: IndexNow", () => {
  it("exactly one public key file whose name equals its content", () => {
    const keys = readdirSync(join(process.cwd(), "public")).filter((n) => /^[0-9a-f]{8,128}\.txt$/.test(n));
    expect(keys).toHaveLength(1);
    expect(readFileSync(join(process.cwd(), "public", keys[0]), "utf8").trim()).toBe(keys[0].slice(0, -4));
  });

  it("dry run is the default: prints the payload for deduplicated medpruf.com URLs and sends nothing", () => {
    const dir = mkdtempSync(join(tmpdir(), "indexnow-"));
    const file = join(dir, "urls.txt");
    writeFileSync(file, "# comment\nhttps://medpruf.com/exam-formats/sip4a\nhttps://medpruf.com/exam-formats/sip4a\nhttps://medpruf.com/blog/x?lang=en\n");
    const r = run(["--urls-file", file]);
    expect(r.status).toBe(0);
    const payload = JSON.parse(r.stdout.slice(0, r.stdout.lastIndexOf("}") + 1));
    expect(payload.host).toBe("medpruf.com");
    expect(payload.keyLocation).toBe(`https://medpruf.com/${payload.key}.txt`);
    expect(payload.urlList).toEqual(["https://medpruf.com/exam-formats/sip4a", "https://medpruf.com/blog/x?lang=en"]);
    expect(r.stdout).toMatch(/dry run: 2 URLs, nothing sent/);
  });

  it.each([
    ["a foreign host", "https://example.com/x"],
    ["plain http", "http://medpruf.com/x"],
    ["a campaign parameter", "https://medpruf.com/x?utm_source=a"],
    ["not a URL", "medpruf.com/x"],
  ])("rejects %s", (_name, url) => {
    const r = run([url]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/error:/);
  });

  it("refuses an empty list", () => {
    expect(run([]).status).toBe(1);
  });
});
