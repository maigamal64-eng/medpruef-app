import { describe, expect, it, vi } from "vitest";
import { OFFLINE_IMAGE_CACHE } from "@/lib/master-pwa/offline-images";

vi.mock("@/lib/master-pwa/removed-pictures.json", () => ({ default: ["made-up/gone 1.png", "gone-2.jpg"] }));

const STORE = "https://made-up.supabase.co/storage/v1/object/public/question-images/";
const GONE = [`${STORE}made-up/gone%201.png`, `${STORE}gone-2.jpg`, `${STORE}gone-2.jpg?t=17&r=1`];
const KEPT = [`${STORE}gone-2.jpg.png`, `${STORE}still-here.png?x=gone-2.jpg`, "https://medpruf.com/question-images/gone-2.jpg", "https://medpruf.com/offline.html"];

/** Runs the worker's own script with a stand-in Cache Storage and fires `activate`. */
async function activate(broken: (name: string) => boolean = () => false) {
  const { GET } = await import("@/app/api/sw/route");
  const script = await (await GET()).text();
  const build = /const CACHE_NAME = "([^"]+)"/.exec(script)![1];
  const stores = new Map([OFFLINE_IMAGE_CACHE, build, "medpruef-old"].map((name) => [name, new Set([...GONE, ...KEPT])]));
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    open: async (name: string) => {
      if (broken(name)) throw new Error("Cache API is broken");
      const set = stores.get(name)!;
      return {
        keys: async () => [...set].map((url) => ({ url })),
        match: async () => undefined,
        delete: async (request: { url: string }) => set.delete(request.url),
      };
    },
  };
  const listeners: Record<string, (e: unknown) => void> = {};
  const claim = vi.fn(async () => {});
  const self = { addEventListener: (type: string, fn: (e: unknown) => void) => { listeners[type] = fn; }, clients: { claim, matchAll: async () => [] }, location: { origin: "https://medpruf.com" } };
  new Function("self", "caches", script)(self, caches);
  let done: Promise<unknown> = Promise.resolve();
  listeners.activate({ waitUntil: (p: Promise<unknown>) => { done = p; } });
  await done;
  return { stores, build, claim };
}

describe("activate removes the pictures that left the store", () => {
  it("the listed ones go from both stores, whatever the query; every other one stays", async () => {
    const { stores, build, claim } = await activate();
    for (const name of [OFFLINE_IMAGE_CACHE, build]) expect([...stores.get(name)!].sort()).toEqual([...KEPT].sort());
    expect(claim).toHaveBeenCalledTimes(1);
  });
  it("one broken store stops neither the other nor the activation", async () => {
    const { stores, build, claim } = await activate((name) => name === OFFLINE_IMAGE_CACHE);
    expect(stores.get(build)!.size).toBe(KEPT.length);
    expect(claim).toHaveBeenCalledTimes(1);
    await expect(activate(() => true)).resolves.toMatchObject({});
  });
  it("the offline store keeps its name", () => expect(OFFLINE_IMAGE_CACHE).toBe("medpruef-offline-images-v1"));
});

describe("the delivered list", () => {
  it("holds plain object names: no address, no query, no double", async () => {
    const { readFileSync } = await import("node:fs");
    const list: string[] = JSON.parse(readFileSync("src/lib/master-pwa/removed-pictures.json", "utf8"));
    expect(list).toHaveLength(103);
    expect(new Set(list).size).toBe(list.length);
    for (const name of list) expect(name).toMatch(/^[^/?#%\s][^?#%\s]*\.(gif|jpe?g|png|webp)$/i);
  });
});
