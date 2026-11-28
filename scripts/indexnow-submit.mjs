#!/usr/bin/env node
/**
 * IndexNow submit step for content pushes (a-answers-b6-1127).
 *
 * IndexNow tells Bing, Yandex, Seznam and Naver (and through Bing the assistant search that
 * reads its index) about new and changed URLs the same day. Google does not use it, so it does
 * not change the Search Console state of a page.
 *
 * Key: the one public/<32 hex>.txt whose file name equals its content (served at
 * https://medpruf.com/<key>.txt). The key is public by protocol and is committed on purpose.
 *
 * Usage (track-A, after a content push is live):
 *   node scripts/indexnow-submit.mjs --urls-file urls.txt            dry run, prints the payload
 *   node scripts/indexnow-submit.mjs --urls-file urls.txt --live     verifies the key file on the
 *                                                                    live site, then submits
 *   node scripts/indexnow-submit.mjs https://medpruf.com/blog/x      URLs as arguments also work
 *
 * Dry run is the default. --live is refused inside the quiet window below (Sun 29 Nov 2026 night,
 * Cairo 20:00 to 08:00), unless --ignore-quiet-window is given. Never run from a scratchpad.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const HOST = "medpruf.com";
export const ENDPOINT = "https://api.indexnow.org/indexnow";
export const MAX_URLS = 10000;
/** Sun 29 Nov 2026 night, Cairo (UTC+2) 20:00 to 08:00, in UTC. */
export const QUIET_WINDOW = { from: "2026-11-29T18:00:00Z", to: "2026-11-30T06:00:00Z" };

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The key: the single public/<key>.txt whose name equals its content and is 8 to 128 hex characters. */
export function loadKey(publicDir = join(ROOT, "public")) {
  const keys = readdirSync(publicDir)
    .filter((name) => /^[0-9a-f]{8,128}\.txt$/.test(name))
    .map((name) => name.slice(0, -4))
    .filter((key) => readFileSync(join(publicDir, `${key}.txt`), "utf8").trim() === key);
  if (keys.length !== 1) throw new Error(`expected exactly one IndexNow key file in ${publicDir}, found ${keys.length}`);
  return keys[0];
}

/** Clean, deduplicated list of https://medpruf.com URLs; anything else throws. */
export function cleanUrls(lines) {
  const out = new Set();
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    let url;
    try { url = new URL(line); } catch { throw new Error(`not a URL: ${line}`); }
    if (url.protocol !== "https:" || url.hostname !== HOST) throw new Error(`URL outside https://${HOST}: ${line}`);
    if (url.search.includes("utm_")) throw new Error(`campaign parameters do not belong in an IndexNow URL: ${line}`);
    url.hash = "";
    out.add(url.toString());
  }
  if (out.size === 0) throw new Error("no URLs to submit");
  if (out.size > MAX_URLS) throw new Error(`more than ${MAX_URLS} URLs`);
  return [...out];
}

export function buildPayload(key, urlList) {
  return { host: HOST, key, keyLocation: `https://${HOST}/${key}.txt`, urlList };
}

export function inQuietWindow(now = new Date()) {
  return now >= new Date(QUIET_WINDOW.from) && now < new Date(QUIET_WINDOW.to);
}

async function main(argv) {
  const live = argv.includes("--live");
  const ignoreQuiet = argv.includes("--ignore-quiet-window");
  const lines = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--urls-file") lines.push(...readFileSync(argv[++i], "utf8").split("\n"));
    else if (!argv[i].startsWith("--")) lines.push(argv[i]);
  }
  const key = loadKey();
  const payload = buildPayload(key, cleanUrls(lines));
  console.log(JSON.stringify(payload, null, 2));
  if (!live) {
    console.log(`dry run: ${payload.urlList.length} URLs, nothing sent (add --live to submit)`);
    return 0;
  }
  if (inQuietWindow() && !ignoreQuiet) {
    console.error("refused: inside the quiet window (Sun 29 Nov 2026 night); rerun later");
    return 2;
  }
  const keyCheck = await fetch(payload.keyLocation);
  if (!keyCheck.ok || (await keyCheck.text()).trim() !== key) {
    console.error(`refused: ${payload.keyLocation} does not serve the key (status ${keyCheck.status}); push first`);
    return 3;
  }
  const res = await fetch(ENDPOINT, { method: "POST", headers: { "content-type": "application/json; charset=utf-8" }, body: JSON.stringify(payload) });
  console.log(`IndexNow answered ${res.status} for ${payload.urlList.length} URLs at ${new Date().toISOString()}`);
  return res.status === 200 || res.status === 202 ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (err) => { console.error(`error: ${err.message}`); process.exit(1); });
}
