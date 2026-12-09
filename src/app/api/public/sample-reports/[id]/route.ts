import { handle, HttpError } from "@/lib/http";
import { sampleReportFile } from "@/lib/sample-reports";
import { SAMPLE_REPORT_TYPES } from "@/lib/sample-report-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Download one sample report. Anyone may. A PDF opens in the browser
 * (?download=1 saves it); every other type is always saved, never shown as a page.
 */
export const GET = handle(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const found = await sampleReportFile(id);
  if (!found) throw new HttpError(404, "Not found");
  const { item, file } = found;
  const save = item.ext !== "pdf" || new URL(request.url).searchParams.has("download");
  return new Response(file, {
    headers: {
      "content-type": SAMPLE_REPORT_TYPES[item.ext].mime,
      // The title as the name; plain letters for old browsers, the exact name (UTF-8) for the rest.
      "content-disposition": `${save ? "attachment" : "inline"}; filename="${item.file_name.replace(/[^\x20-\x7e]|"/g, "_")}"; filename*=UTF-8''${encodeURIComponent(item.file_name)}`,
      "x-content-type-options": "nosniff",
      "cache-control": "public, max-age=300",
      "x-robots-tag": "noindex",
    },
  });
});
