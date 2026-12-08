import { handle, json, requireBearer } from "@/lib/http";
import { optionalEnv } from "@/lib/env";
import { processPublication } from "@/lib/jobs/process-publication";
import { pingIndexNow } from "@/lib/indexnow";
import sitemap from "@/app/sitemap";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const GET = handle(async (request: Request) => {
  requireBearer(request, optionalEnv("CRON_SECRET"));
  const result = await processPublication();
  // The public pages have new records: tell Bing and other IndexNow search engines. Never fails the job.
  const indexNow = await pingIndexNow((await sitemap()).map((p) => p.url));
  return json({ ...result, indexNow });
});
