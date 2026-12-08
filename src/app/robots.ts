import type { MetadataRoute } from "next";

const base = (process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "");

/**
 * Public pages may be crawled and listed by search engines. Private pages
 * (admin, watchers' own links, police report pages, sign-in, contact links)
 * are kept out; they also carry noindex.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/api/", "/login", "/watch/", "/history/watched", "/contacts/", "/plans/*/police"],
    },
    sitemap: `${base}/sitemap.xml`,
    host: base,
  };
}
