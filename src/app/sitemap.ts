import type { MetadataRoute } from "next";
import { reportLiteEnabled } from "@/lib/report-lite-server";

const base = (process.env.APP_BASE_URL || "http://localhost:3000").replace(/\/$/, "");

export const dynamic = "force-dynamic";

/** The public pages, for search engines. Private pages are never listed. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const page = (path: string, changeFrequency: "hourly" | "daily" | "weekly" | "monthly", priority: number) => ({
    url: `${base}${path}`,
    lastModified: now,
    changeFrequency,
    priority,
  });
  return [
    page("/", "hourly", 1),
    page("/history", "daily", 0.9),
    page("/plans", "daily", 0.9),
    page("/plans/calendar", "daily", 0.6),
    page("/plans/map", "daily", 0.6),
    page("/events", "daily", 0.7),
    ...((await reportLiteEnabled()) ? [page("/reporting", "monthly", 0.7)] : []),
    page("/report", "monthly", 0.5),
    page("/geofences/submit", "monthly", 0.5),
    page("/sample", "monthly", 0.4),
    page("/about", "monthly", 0.6),
    page("/privacy", "monthly", 0.4),
    page("/privacy/policy", "monthly", 0.3),
  ];
}
