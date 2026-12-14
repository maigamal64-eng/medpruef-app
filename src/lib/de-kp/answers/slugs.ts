/**
 * Sitemap list of the Germany answer pages, kept as plain literals so the flag reader
 * (src/lib/de-kp/index.ts, imported by client components and the sitemap) does not pull the page
 * data into a bundle. A unit test asserts this list equals the data files.
 */
export const DE_KP_ANSWER_SITEMAP: readonly { path: string; checked_on: string }[] = [];
