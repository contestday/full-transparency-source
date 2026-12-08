import { handle, HttpError, json, parseJson } from "@/lib/http";
import { enforceRateLimits } from "@/lib/rate-limit";
import { auditSystem } from "@/lib/audit";
import { liteRequestSchema, staysForPlace } from "@/lib/report-lite";
import { allPublishedStays, reportLiteEnabled, reportSubject } from "@/lib/report-lite-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Report Lite: every published stay in each chosen place and period. Anyone
 * can use it (no sign-in). Only the published record is used. The reason is
 * written into the report in the browser and never sent here.
 */
export const POST = handle(async (request: Request) => {
  if (!(await reportLiteEnabled())) throw new HttpError(404, "Reporting is not available");
  await enforceRateLimits(request, [
    { name: "report-lite:min", windowSeconds: 60, max: 10 },
    { name: "report-lite:day", windowSeconds: 86400, max: 200 },
  ]);
  const { places } = await parseJson(request, liteRequestSchema);
  const all = await allPublishedStays();
  const stays = places.map((p) => staysForPlace(all, p));
  // Who the report is about: sent only with a prepared report, never in a page search engines read.
  const subject = await reportSubject();
  await auditSystem("anonymous", { action: "report_lite.prepared", resourceType: "report_lite" });
  return json({ stays, subject }, { headers: { "cache-control": "private, no-store" } });
});
