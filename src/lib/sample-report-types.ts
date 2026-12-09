/** Sample reports: what the browser and server both need to know. */
export const SAMPLE_REPORT_TYPES = {
  pdf: { mime: "application/pdf", label: "PDF" },
  doc: { mime: "application/msword", label: "Word" },
  txt: { mime: "text/plain; charset=utf-8", label: "Text" },
  csv: { mime: "text/csv; charset=utf-8", label: "CSV" },
} as const;
export type SampleReportExt = keyof typeof SAMPLE_REPORT_TYPES;

export const SAMPLE_REPORT_MAX_BYTES = 4 * 1024 * 1024;
export const SAMPLE_REPORT_MAX = 12;

export interface SampleReport {
  id: string;
  title: string;
  /** Under the title (older uploads may have none). */
  subtitle?: string;
  description: string;
  ext: SampleReportExt;
  /** The file name people get when they download it: the title, as typed. */
  file_name: string;
  size_bytes: number;
  uploaded_at: string;
}

export const sampleSizeText = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
