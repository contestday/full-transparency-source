import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { SAMPLE_REPORT_TYPES, type SampleReport, type SampleReportExt } from "@/lib/sample-report-types";

/**
 * Sample reports the owner uploads for anyone to download. The files are in
 * the private "sample-reports" bucket; the list (titles, order) is in
 * system_state "sample_reports", newest last unless reordered.
 */
const KEY = "sample_reports";
export const SAMPLE_BUCKET = "sample-reports";

export async function listSampleReports(): Promise<SampleReport[]> {
  try {
    const { data } = await createServiceClient().from("system_state").select("value").eq("key", KEY).maybeSingle();
    const list = (data?.value as { items?: SampleReport[] } | null)?.items;
    return Array.isArray(list) ? list : [];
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

/** The file's type from its first bytes and name: a PDF must really be a PDF. */
export function sampleFileType(name: string, bytes: Uint8Array): SampleReportExt | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  const isPdf = bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
  if (ext === "pdf") return isPdf ? "pdf" : null;
  if (isPdf) return null;
  return ext in SAMPLE_REPORT_TYPES ? (ext as SampleReportExt) : null;
}

/** One listed sample report and its file, or null. */
export async function sampleReportFile(id: string): Promise<{ item: SampleReport; file: Blob } | null> {
  const item = (await listSampleReports()).find((i) => i.id === id);
  if (!item) return null;
  const { data, error } = await createServiceClient().storage.from(SAMPLE_BUCKET).download(`${item.id}.${item.ext}`);
  return error || !data ? null : { item, file: data };
}
