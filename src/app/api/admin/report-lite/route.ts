import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { handle, json, parseJson } from "@/lib/http";
import { reportLiteEnabled, setReportLiteEnabled } from "@/lib/report-lite-server";
import { auditStaff } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Report Lite on or off (admin only). */
export const GET = handle(async () => {
  await requireRole(["admin"]);
  return json({ enabled: await reportLiteEnabled() });
});

export const POST = handle(async (request: Request) => {
  const { user, supabase } = await requireRole(["admin"]);
  const { enabled } = await parseJson(request, z.object({ enabled: z.boolean() }));
  await setReportLiteEnabled(enabled);
  await auditStaff(supabase, user.id, { action: enabled ? "report_lite.on" : "report_lite.off", resourceType: "system_state" });
  return json({ enabled });
});
