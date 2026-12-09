import type { ReportDraft } from "@/lib/report-draft";

/**
 * A sample report: a report's set-up (places, areas, dates or days), title
 * and subtitle, saved by me. Anyone can open it in Make a report, add their
 * own words and download it, made from the current record.
 */
export const SAMPLE_REPORT_MAX = 12;
export const SAMPLE_TITLE_MAX = 120;
export const SAMPLE_SUBTITLE_MAX = 200;
export const SAMPLE_DESCRIPTION_MAX = 400;

export interface SampleReport {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  draft: ReportDraft;
  created_at: string;
}
