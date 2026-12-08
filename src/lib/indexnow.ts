import "server-only";

/**
 * IndexNow: tells Bing (and other IndexNow search engines) straight away that
 * public pages have changed. The key is public by design: it is served at
 * /<key>.txt to prove the site owns it.
 */
export const INDEXNOW_KEY = "185977ad3d3add92d738080b533ace8b";

/** Ping IndexNow with these full URLs (all on one host). Never throws; returns the HTTP status or null. */
export async function pingIndexNow(urls: string[]): Promise<number | null> {
  if (!urls.length) return null;
  try {
    const host = new URL(urls[0]).host;
    if (host.startsWith("localhost") || host.startsWith("127.")) return null;
    const res = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host, key: INDEXNOW_KEY, keyLocation: `https://${host}/${INDEXNOW_KEY}.txt`, urlList: urls.slice(0, 10_000) }),
      signal: AbortSignal.timeout(10_000),
    });
    return res.status;
  } catch {
    return null;
  }
}
