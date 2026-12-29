/** a-small-release-1230: the privacy page names the first page path the way the code handles it. */
import fs from "node:fs";
import { describe, expect, it } from "vitest";

const page = fs.readFileSync("src/app/privacy/page.tsx", "utf8");
const line = page.slice(page.indexOf("data-first-page-path"), page.indexOf("</li>", page.indexOf("data-first-page-path")));

describe("privacy line on the first page path", () => {
  it("says path only, kept after Decline, sent at sign-up and Telegram sign-in, saved once (DE and EN)", () => {
    for (const part of ["nur ihr Pfad", "ohne angehängte Parameter", "auch wenn Sie im Cookie-Banner „Ablehnen“ wählen", "bei der Registrierung und bei der Anmeldung über Telegram", "nur einmal"]) expect(line).toContain(part);
    for (const part of ["only its path", "without any parameters", "even if you choose “Decline”", "when you register and when you sign in via Telegram", "only once"]) expect(line).toContain(part);
    expect(line).not.toMatch(/[–—]/);
  });

  it("matches the code: no consent check before storing, no path in the email sign-in", () => {
    const client = fs.readFileSync("src/lib/signup-source/client.ts", "utf8");
    const mount = fs.readFileSync("src/components/AttributionCapture.tsx", "utf8");
    expect(client).toContain("sanitizeLandingPath(window.location.pathname)");
    expect(client).not.toMatch(/consent/i);
    expect(mount.indexOf("captureFirstLandingPath();")).toBeGreaterThan(-1);
    expect(fs.readFileSync("src/app/login/page.tsx", "utf8")).toContain("? { emailLogin: { email: email.trim(), password } }\n");
  });
});
