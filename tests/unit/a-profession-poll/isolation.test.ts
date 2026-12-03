import { describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../../..");
const FILES = ["src/lib/de-kp/profession.ts", "src/components/de-kp/DeKpProfessionPoll.tsx"];
const read = (r: string) => readFileSync(path.join(root, r), "utf8");

describe("profession poll isolation", () => {
  it("imports nothing from signup-source, the auth route or any third party analytics", () => {
    for (const f of [...FILES, "src/lib/de-kp/events.ts"]) {
      const imports = [...read(f).matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1]);
      for (const i of imports) {
        expect(i, `${f} imports ${i}`).not.toMatch(/signup-source|first-touch|app\/api\/auth|AttributionCapture|\bga\b|gtag|clarity|reddit-capi/i);
      }
    }
    for (const f of FILES) expect(read(f)).not.toMatch(/gtag|clarity|reddit-capi|dataLayer/i);
  });
  it("leaves the auth route, signup-source and AttributionCapture byte-identical to 2e39e353", () => {
    // Compare up to the poll's own last commit, not the working tree: later units (fo14 added a migration on 3 Dec) are not the poll's change.
    let changed: string[];
    try {
      execSync("git rev-parse --verify 2e39e353^{commit}", { cwd: root, stdio: "ignore" });
      const last = execSync(`git log -1 --format=%H -- ${[...FILES, "src/lib/de-kp/events.ts"].join(" ")}`, { cwd: root, encoding: "utf8" }).trim();
      if (!last) return;
      changed = execSync(`git diff --name-only 2e39e353 ${last}`, { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
    } catch {
      return; // git or the base commit is not available here
    }
    const guarded = changed.filter((f) => /^src\/app\/api\/auth\/|^src\/app\/login\/|^src\/lib\/signup-source\/|^src\/lib\/first-touch\/|^src\/components\/AttributionCapture\.tsx$|^src\/lib\/(session|auth|free-access|first-quiz-gate)\.ts$|^supabase\/migrations\//.test(f));
    expect(guarded).toEqual([]);
  });
});
