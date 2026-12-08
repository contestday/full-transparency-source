import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { getPublicHistory, type PublicHistoryRecord } from "@/lib/public-data";
import { ALL_TIME_FROM } from "@/lib/history-range";

/**
 * Report Lite on or off (owner's switch in admin Settings). Separate from the
 * full report (police_reports), so either, both or neither can be offered.
 * When on, every public page shows the Make a report banner.
 */
const KEY = "report_lite";

export async function reportLiteEnabled(): Promise<boolean> {
  try {
    const { data } = await createServiceClient().from("system_state").select("value").eq("key", KEY).maybeSingle();
    return (data?.value as { enabled?: boolean } | null)?.enabled === true;
  } catch {
    return false;
  }
}

export async function setReportLiteEnabled(enabled: boolean): Promise<void> {
  const { error } = await createServiceClient()
    .from("system_state")
    .upsert({ key: KEY, value: { enabled }, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) throw error;
}

// Every published stay (a few thousand), kept for five minutes.
let stays: { at: number; records: PublicHistoryRecord[] } | null = null;
export async function allPublishedStays(): Promise<PublicHistoryRecord[]> {
  if (stays && Date.now() - stays.at < 5 * 60_000) return stays.records;
  const h = await getPublicHistory(`${ALL_TIME_FROM}T00:00:00Z`, new Date().toISOString(), { stopsOnly: true });
  stays = { at: Date.now(), records: h.records };
  return h.records;
}
