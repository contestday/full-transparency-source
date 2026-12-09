import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { titleFileName } from "@/lib/file-name";
import { handle, HttpError, json, parseJson } from "@/lib/http";
import { auditStaff } from "@/lib/audit";
import { createServiceClient } from "@/lib/supabase/server";
import { listSampleReports, sampleFileType, saveSampleReports, SAMPLE_BUCKET } from "@/lib/sample-reports";
import { SAMPLE_REPORT_MAX, SAMPLE_REPORT_MAX_BYTES, SAMPLE_REPORT_TYPES, type SampleReport } from "@/lib/sample-report-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Sample reports anyone can download (admin only): list, upload, edit, reorder, remove. */
export const GET = handle(async () => {
  await requireRole(["admin"]);
  return json({ items: await listSampleReports() });
});

const text = (max: number) => z.string().trim().max(max);

/** Upload one file (multipart: file, title, subtitle, description). */
export const POST = handle(async (request: Request) => {
  const { user, supabase } = await requireRole(["admin"]);
  if (!(request.headers.get("content-type") ?? "").includes("multipart/form-data")) throw new HttpError(415, "Expected a file upload");
  const form = await request.formData();
  const file = form.get("file");
  if (!file || typeof file === "string" || file.size === 0) throw new HttpError(400, "Choose a file");
  if (file.size > SAMPLE_REPORT_MAX_BYTES) throw new HttpError(413, "The file must be 4 MB or smaller");
  const title = text(120)
    .min(1, "Give it a title")
    .parse(form.get("title") ?? "");
  const subtitle = text(200)
    .min(1, "Give it a subtitle")
    .parse(form.get("subtitle") ?? "");
  const description = text(400)
    .min(1, "Give it a description")
    .parse(form.get("description") ?? "");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = sampleFileType(file.name, bytes);
  if (!ext) throw new HttpError(415, "The file must be a PDF, Word (.doc), text (.txt) or CSV file");

  const items = await listSampleReports();
  if (items.length >= SAMPLE_REPORT_MAX) throw new HttpError(400, `There can be at most ${SAMPLE_REPORT_MAX} sample reports. Remove one first.`);
  const id = crypto.randomUUID();
  const { error } = await createServiceClient()
    .storage.from(SAMPLE_BUCKET)
    .upload(`${id}.${ext}`, bytes, { contentType: SAMPLE_REPORT_TYPES[ext].mime.split(";")[0], upsert: false });
  if (error) throw new HttpError(500, "Could not store the file");

  const item: SampleReport = {
    id,
    title,
    subtitle,
    description,
    ext,
    file_name: titleFileName(title, ext, "sample-report"),
    size_bytes: file.size,
    uploaded_at: new Date().toISOString(),
  };
  await saveSampleReports([...items, item]);
  await auditStaff(supabase, user.id, { action: "sample_report.uploaded", resourceType: "sample_report", resourceId: id, metadata: { title } });
  return json({ items: [...items, item] }, { status: 201 });
});

/** Change titles, subtitles and descriptions, or the order (the full list of ids). */
export const PATCH = handle(async (request: Request) => {
  const { user, supabase } = await requireRole(["admin"]);
  const body = await parseJson(
    request,
    z.object({
      order: z.array(z.string()).optional(),
      item: z
        .object({
          id: z.string(),
          title: text(120).min(1, "Give it a title"),
          subtitle: text(200).min(1, "Give it a subtitle"),
          description: text(400).min(1, "Give it a description"),
        })
        .optional(),
    }),
  );
  let items = await listSampleReports();
  if (body.item) {
    const { id, title, subtitle, description } = body.item;
    if (!items.some((i) => i.id === id)) throw new HttpError(404, "Not found");
    items = items.map((i) => (i.id === id ? { ...i, title, subtitle, description, file_name: titleFileName(title, i.ext, "sample-report") } : i));
  }
  if (body.order) {
    const byId = new Map(items.map((i) => [i.id, i]));
    const ordered = body.order.map((id) => byId.get(id)).filter((i): i is SampleReport => !!i);
    items = [...ordered, ...items.filter((i) => !body.order!.includes(i.id))];
  }
  await saveSampleReports(items);
  await auditStaff(supabase, user.id, { action: "sample_report.edited", resourceType: "sample_report", resourceId: body.item?.id ?? null });
  return json({ items });
});

export const DELETE = handle(async (request: Request) => {
  const { user, supabase } = await requireRole(["admin"]);
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const items = await listSampleReports();
  const item = items.find((i) => i.id === id);
  if (!item) throw new HttpError(404, "Not found");
  await createServiceClient()
    .storage.from(SAMPLE_BUCKET)
    .remove([`${item.id}.${item.ext}`]);
  const rest = items.filter((i) => i.id !== id);
  await saveSampleReports(rest);
  await auditStaff(supabase, user.id, { action: "sample_report.removed", resourceType: "sample_report", resourceId: id, metadata: { title: item.title } });
  return json({ items: rest });
});
