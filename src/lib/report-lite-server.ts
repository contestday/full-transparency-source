import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { getPublicHistory, type PublicHistoryRecord } from "@/lib/public-data";
import { ALL_TIME_FROM } from "@/lib/history-range";
import type { ReportSubject } from "@/lib/report-lite";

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

/** Who reports are about and where the record comes from (system_state "report_subject"), or null. */
export async function reportSubject(): Promise<ReportSubject | null> {
  try {
    const { data } = await createServiceClient().from("system_state").select("value").eq("key", "report_subject").maybeSingle();
    const v = data?.value as Record<string, unknown> | null;
    if (!v || typeof v !== "object") return null;
    const pick = (k: keyof ReportSubject) => (typeof v[k] === "string" && (v[k] as string).trim() ? (v[k] as string).trim().slice(0, 300) : undefined);
    return {
      name: pick("name"),
      sex: pick("sex"),
      dob: pick("dob"),
      address: pick("address"),
      google_from: pick("google_from"),
      google_to: pick("google_to"),
      followmee_from: pick("followmee_from"),
    };
  } catch {
    return null;
  }
}

/** How often travel positions are published (minutes), for the journeys report; null if not known. */
export async function trackIntervalMinutes(): Promise<number | null> {
  try {
    const { data } = await createServiceClient()
      .from("publication_rules")
      .select("configuration")
      .eq("rule_type", "publish_tracks")
      .eq("enabled", true)
      .maybeSingle();
    const m = Number((data?.configuration as { interval_minutes?: unknown } | null)?.interval_minutes);
    return Number.isFinite(m) && m > 0 ? Math.max(3, m) : null;
  } catch {
    return null;
  }
}

// Every published stay (a few thousand), kept for five minutes.
let stays: { at: number; records: PublicHistoryRecord[] } | null = null;
export async function allPublishedStays(): Promise<PublicHistoryRecord[]> {
  if (stays && Date.now() - stays.at < 5 * 60_000) return stays.records;
  const h = await getPublicHistory(`${ALL_TIME_FROM}T00:00:00Z`, new Date().toISOString(), { stopsOnly: true });
  stays = { at: Date.now(), records: h.records };
  return h.records;
}
