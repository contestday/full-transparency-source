import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { handle, HttpError, json, parseJson } from "@/lib/http";
import { auditStaff } from "@/lib/audit";
import { reportDraftSchema, sampleDraft } from "@/lib/report-draft";
import { listSampleReports, saveSampleReports } from "@/lib/sample-reports";
import { SAMPLE_DESCRIPTION_MAX, SAMPLE_REPORT_MAX, SAMPLE_SUBTITLE_MAX, SAMPLE_TITLE_MAX, type SampleReport } from "@/lib/sample-report-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Sample reports anyone can open in Make a report (admin only): list, add, edit, reorder, remove. */
export const GET = handle(async () => {
  await requireRole(["admin"]);
  return json({ items: await listSampleReports() });
});

const words = {
  title: z.string().trim().min(1, "Give it a title").max(SAMPLE_TITLE_MAX),
  subtitle: z.string().trim().min(1, "Give it a subtitle").max(SAMPLE_SUBTITLE_MAX),
  description: z.string().trim().min(1, "Give it a description").max(SAMPLE_DESCRIPTION_MAX),
};

/** Save a report's set-up as a sample (from Make a report). Anyone's own words are not kept. */
export const POST = handle(async (request: Request) => {
  const { user, supabase } = await requireRole(["admin"]);
  const body = await parseJson(request, z.object({ ...words, draft: reportDraftSchema }));
  const items = await listSampleReports();
  if (items.length >= SAMPLE_REPORT_MAX) throw new HttpError(400, `There can be at most ${SAMPLE_REPORT_MAX} sample reports. Remove one first.`);
  const item: SampleReport = {
    id: crypto.randomUUID(),
    title: body.title,
    subtitle: body.subtitle,
    description: body.description,
    draft: { ...sampleDraft(body.draft), title: body.title, subtitle: body.subtitle },
    created_at: new Date().toISOString(),
  };
  await saveSampleReports([...items, item]);
  await auditStaff(supabase, user.id, { action: "sample_report.added", resourceType: "sample_report", resourceId: item.id, metadata: { title: item.title } });
  return json({ items: [...items, item] }, { status: 201 });
});

/** Change a sample's title, subtitle and description, or the order (the full list of ids). */
export const PATCH = handle(async (request: Request) => {
  const { user, supabase } = await requireRole(["admin"]);
  const body = await parseJson(
    request,
    z.object({ order: z.array(z.string()).optional(), item: z.object({ id: z.string(), ...words, draft: reportDraftSchema.optional() }).optional() }),
  );
  let items = await listSampleReports();
  if (body.item) {
    const { id, title, subtitle, description, draft } = body.item;
    if (!items.some((i) => i.id === id)) throw new HttpError(404, "Not found");
    // A new set-up (from Make a report) replaces the old one; anyone's own words are not kept.
    items = items.map((i) => (i.id === id ? { ...i, title, subtitle, description, draft: { ...(draft ? sampleDraft(draft) : i.draft), title, subtitle } } : i));
  }
  if (body.order) {
    const byId = new Map(items.map((i) => [i.id, i]));
    const ordered = body.order.map((id) => byId.get(id)).filter((i): i is SampleReport => !!i);
    items = [...ordered, ...items.filter((i) => !body.order!.includes(i.id))];
  }
  await saveSampleReports(items);
  await auditStaff(supabase, user.id, {
    action: "sample_report.edited",
    resourceType: "sample_report",
    resourceId: body.item?.id ?? null,
    metadata: { setup_changed: !!body.item?.draft },
  });
  return json({ items });
});

export const DELETE = handle(async (request: Request) => {
  const { user, supabase } = await requireRole(["admin"]);
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const items = await listSampleReports();
  const item = items.find((i) => i.id === id);
  if (!item) throw new HttpError(404, "Not found");
  const rest = items.filter((i) => i.id !== id);
  await saveSampleReports(rest);
  await auditStaff(supabase, user.id, { action: "sample_report.removed", resourceType: "sample_report", resourceId: id, metadata: { title: item.title } });
  return json({ items: rest });
});
