import { z } from "zod";
import { JOURNEY_MAX_DAYS } from "@/lib/report-journeys";
import { LITE_MAX_PLACES, LITE_REASON_MAX, LITE_SUBTITLE_MAX, LITE_TITLE_MAX, litePlaceSchema } from "@/lib/report-lite";

/**
 * A report's set-up and words, without the record itself: what is saved in
 * the browser, in a report file, or as a sample. Opening it prepares the
 * report again from the current record.
 */
const words = {
  title: z.string().max(LITE_TITLE_MAX).default(""),
  subtitle: z.string().max(LITE_SUBTITLE_MAX).default(""),
  reason: z.string().max(LITE_REASON_MAX).default(""),
};

export const staysDraftSchema = z.object({
  kind: z.literal("stays"),
  ...words,
  places: z.array(litePlaceSchema).max(LITE_MAX_PLACES),
});

export const journeysDraftSchema = z.object({
  kind: z.literal("journeys"),
  ...words,
  from: z.iso.date(),
  days: z.number().int().min(1).max(JOURNEY_MAX_DAYS),
  excluded: z.array(z.string().max(60)).max(10_000).default([]),
});

export const reportDraftSchema = z.discriminatedUnion("kind", [staysDraftSchema, journeysDraftSchema]);
export type StaysDraft = z.infer<typeof staysDraftSchema>;
export type JourneysDraft = z.infer<typeof journeysDraftSchema>;
export type ReportDraft = z.infer<typeof reportDraftSchema>;

/** A sample keeps the set-up, title and subtitle, not anyone's own words. */
export function sampleDraft(d: ReportDraft): ReportDraft {
  if (d.kind === "stays") return { ...d, reason: "", places: d.places.map((p) => ({ ...p, note: undefined })) };
  return { ...d, reason: "" };
}

// ── Report files ────────────────────────────────────────────────────────────

const FILE_APP = "full-transparency-report";

/** A report file: the set-up and words as JSON, to open again later (on any device). */
export function draftFileText(d: ReportDraft): string {
  return JSON.stringify({ app: FILE_APP, version: 1, saved_at: new Date().toISOString(), report: d }, null, 2);
}

/** Read a report file; throws a plain-English error if it isn't one. */
export function parseDraftFile(text: string): ReportDraft {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("That file isn't a report file from this site.");
  }
  const o = data as { app?: unknown; report?: unknown };
  if (o?.app !== FILE_APP) throw new Error("That file isn't a report file from this site.");
  const r = reportDraftSchema.safeParse(o.report);
  if (!r.success) throw new Error("That report file is damaged or from a newer version of the site.");
  return r.data;
}

// ── Saved in this browser ───────────────────────────────────────────────────

export interface SavedReport {
  id: string;
  savedAt: string;
  draft: ReportDraft;
}

const KEY = "ft-saved-reports";
const MAX_SAVED = 30;

export function listSavedReports(): SavedReport[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((x) => {
      const d = reportDraftSchema.safeParse((x as SavedReport)?.draft);
      return d.success && typeof x.id === "string" ? [{ id: x.id, savedAt: String(x.savedAt), draft: d.data }] : [];
    });
  } catch {
    return [];
  }
}

/** Save (or update, with `id`) a report in this browser; returns its id, or null if the browser won't store it. */
export function saveReport(draft: ReportDraft, id?: string | null): string | null {
  try {
    const list = listSavedReports().filter((x) => x.id !== id);
    const key = id ?? (crypto.randomUUID?.() || String(Date.now()));
    localStorage.setItem(KEY, JSON.stringify([{ id: key, savedAt: new Date().toISOString(), draft }, ...list].slice(0, MAX_SAVED)));
    return key;
  } catch {
    return null;
  }
}

export function deleteSavedReport(id: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(listSavedReports().filter((x) => x.id !== id)));
  } catch {
    // Nothing to do: the browser won't store it.
  }
}
