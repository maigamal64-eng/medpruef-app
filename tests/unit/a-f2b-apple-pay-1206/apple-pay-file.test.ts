import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// a-f2b-apple-pay-1206: Apple fetches this file to verify medpruf.com for Apple Pay in the Whop embedded
// checkout. It must be served unchanged from Whop's apple-platform-integrator URL, so the bytes are pinned here.
// Served from the apex host only (www redirects with 308 and Apple does not follow redirects); the live check
// after a deploy is curl -i https://medpruf.com/.well-known/apple-developer-merchantid-domain-association.
const FILE = join(process.cwd(), "public/.well-known/apple-developer-merchantid-domain-association");
const SHA256 = "5d3b5ecee0a3778d40f056bf81bb80dbd36f47e83435a5b41b963f5d414def4c";

describe("Apple Pay domain association file", () => {
  it("is served from public/.well-known with Whop's exact bytes", () => {
    const bytes = readFileSync(FILE);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(SHA256);
  });
});
