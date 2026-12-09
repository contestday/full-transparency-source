import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { reportDraftSchema } from "@/lib/report-draft";
import type { SampleReport } from "@/lib/sample-report-types";

/** Sample reports (system_state "sample_reports"), in the order I set. */
const KEY = "sample_reports";

export async function listSampleReports(): Promise<SampleReport[]> {
  try {
    const { data } = await createServiceClient().from("system_state").select("value").eq("key", KEY).maybeSingle();
    const list = (data?.value as { items?: SampleReport[] } | null)?.items;
    if (!Array.isArray(list)) return [];
    // Only samples with a set-up that still reads (older file uploads are skipped).
    return list.filter((s) => s && typeof s.id === "string" && reportDraftSchema.safeParse(s.draft).success);
  } catch {
    return [];
  }
}

export async function saveSampleReports(items: SampleReport[]): Promise<void> {
  const { error } = await createServiceClient()
    .from("system_state")
    .upsert({ key: KEY, value: { items }, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) throw error;
}
