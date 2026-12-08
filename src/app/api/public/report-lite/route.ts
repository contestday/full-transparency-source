import { z } from "zod";
import { handle, HttpError, json, parseJson } from "@/lib/http";
import { enforceRateLimits } from "@/lib/rate-limit";
import { auditSystem } from "@/lib/audit";
import { liteRequestSchema, londonDayStartMs, staysForPlace } from "@/lib/report-lite";
import { journeyRequestSchema, toJourneyRecords } from "@/lib/report-journeys";
import { allPublishedStays, reportLiteEnabled, reportSubject, trackIntervalMinutes } from "@/lib/report-lite-server";
import { getPublicHistory } from "@/lib/public-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const requestSchema = z.union([journeyRequestSchema, liteRequestSchema]);

/**
 * Report Lite. Anyone can use it (no sign-in); only the published record is
 * used. Two kinds:
 * - stays: every published stay in each chosen place and period;
 * - journeys: every published stay and travel position on chosen dates,
 *   anywhere, at most 7 days at a time.
 * The reporter's words are written into the report in the browser and never
 * sent here.
 */
export const POST = handle(async (request: Request) => {
  if (!(await reportLiteEnabled())) throw new HttpError(404, "Reporting is not available");
  await enforceRateLimits(request, [
    { name: "report-lite:min", windowSeconds: 60, max: 10 },
    { name: "report-lite:day", windowSeconds: 86400, max: 200 },
  ]);
  const body = await parseJson(request, requestSchema);
  // Who the report is about: sent only with a prepared report, never in a page search engines read.
  const subject = await reportSubject();
  const headers = { "cache-control": "private, no-store" };

  if ("mode" in body) {
    // From the day before, so a stay that began then and runs into the period is included.
    const start = new Date(londonDayStartMs(body.from) - 86_400_000).toISOString();
    const end = new Date(londonDayStartMs(body.to) + 2 * 86_400_000).toISOString();
    const [{ records }, intervalMinutes] = await Promise.all([getPublicHistory(start, end), trackIntervalMinutes()]);
    await auditSystem("anonymous", { action: "report_lite.prepared", resourceType: "report_lite", metadata: { kind: "journeys" } });
    return json({ records: toJourneyRecords(records, body.from, body.to), intervalMinutes, subject }, { headers });
  }

  const all = await allPublishedStays();
  const stays = body.places.map((p) => staysForPlace(all, p));
  await auditSystem("anonymous", { action: "report_lite.prepared", resourceType: "report_lite" });
  return json({ stays, subject }, { headers });
});
