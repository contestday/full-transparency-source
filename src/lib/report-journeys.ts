// Report Lite, journeys: every published stay and every published travel
// position on chosen dates (at most 7 days), anywhere. Pure: used by the
// server and the browser. Longer periods are refused: a full list of journeys
// for more than a week is too intrusive to print.

import { z } from "zod";
import { durationText } from "@/lib/area-visits";
import { fmtDate, fmtDateTime, fmtTime, londonDayKey } from "@/lib/format";
import {
  dayText,
  esc,
  integrityLines,
  londonDayStartMs,
  PAGE_BREAK,
  sourceLines,
  subjectLines,
  titleHtml,
  titleLines,
  totalText,
  type ReportSubject,
} from "@/lib/report-lite";

export const JOURNEY_MAX_DAYS = 7;
/** No position for longer than this between two travel positions starts a new journey. */
export const JOURNEY_GAP_MS = 60 * 60_000;

const day = z.iso.date();
const dayMs = 86_400_000;
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / dayMs) + 1;

export const journeyRequestSchema = z
  .object({ mode: z.literal("journeys"), from: day, to: day })
  .refine((r) => r.from <= r.to, { message: "The From date must be on or before the To date" })
  .refine((r) => daysBetween(r.from, r.to) <= JOURNEY_MAX_DAYS, { message: `Journeys can be reported for up to ${JOURNEY_MAX_DAYS} days at a time` });
export type JourneyRequest = z.infer<typeof journeyRequestSchema>;

/** One published record (a stay or a travel position), as the report uses it. */
export interface JourneyRecord {
  kind: "visit" | "track";
  at: string;
  until: string | null;
  place: string;
  lat: number;
  lng: number;
  /** 0 = exact; otherwise the grid square's size. */
  cell_m: number;
}

/** The published history rows the server reads, trimmed to what the report needs. */
export function toJourneyRecords(
  rows: {
    kind: "visit" | "track";
    observed_at: string;
    observed_until: string | null;
    public_lat: number;
    public_lng: number;
    cell_size_m: number;
    venue_name: string | null;
    area_label: string | null;
  }[],
  from: string,
  to: string,
): JourneyRecord[] {
  const start = londonDayStartMs(from);
  const end = londonDayStartMs(new Date(Date.parse(`${to}T12:00:00Z`) + dayMs).toISOString().slice(0, 10));
  return rows
    .filter((r) => {
      const a = Date.parse(r.observed_at);
      const b = r.observed_until ? Date.parse(r.observed_until) : a;
      return a < end && b >= start;
    })
    .sort((x, y) => x.observed_at.localeCompare(y.observed_at))
    .map((r) => ({
      kind: r.kind,
      at: r.observed_at,
      until: r.kind === "visit" ? r.observed_until : null,
      // A travel position with no name is described by its position.
      place: r.venue_name || r.area_label || (r.kind === "visit" ? "Unnamed place" : ""),
      lat: r.public_lat,
      lng: r.public_lng,
      cell_m: r.cell_size_m || 0,
    }));
}

export type JourneyEntry =
  | { type: "stay"; from: string; until: string | null; record: JourneyRecord }
  | { type: "journey"; from: string; until: string; points: JourneyRecord[]; start: string | null; end: string | null };

/**
 * Stays and journeys in time order. A journey is the run of travel positions
 * between stays; a gap of more than an hour with no position starts a new one.
 * Its start and end are the stays either side, when they are within the hour.
 */
export function journeyTimeline(records: JourneyRecord[]): JourneyEntry[] {
  const out: JourneyEntry[] = [];
  const during = positionsDuringStays(records);
  for (const r of records) {
    if (during.has(r)) continue;
    const last = out[out.length - 1];
    if (r.kind === "visit") {
      out.push({ type: "stay", from: r.at, until: r.until, record: r });
      continue;
    }
    if (last?.type === "journey" && Date.parse(r.at) - Date.parse(last.until) <= JOURNEY_GAP_MS) {
      last.points.push(r);
      last.until = r.at;
      continue;
    }
    const prevStay = last?.type === "stay" && Date.parse(r.at) - Date.parse(last.until ?? last.from) <= JOURNEY_GAP_MS ? last.record.place : null;
    out.push({ type: "journey", from: r.at, until: r.at, points: [r], start: prevStay, end: null });
  }
  out.forEach((e, i) => {
    const next = out[i + 1];
    if (e.type === "journey" && next?.type === "stay" && Date.parse(next.from) - Date.parse(e.until) <= JOURNEY_GAP_MS) e.end = next.record.place;
  });
  return out;
}

/** Positions recorded while a stay was going on: part of the stay, not a journey. */
export function positionsDuringStays(records: JourneyRecord[]): Set<JourneyRecord> {
  const stays = records.filter((r) => r.kind === "visit" && r.until).map((r) => [Date.parse(r.at), Date.parse(r.until!)] as const);
  return new Set(
    records.filter((r) => {
      if (r.kind !== "track") return false;
      const t = Date.parse(r.at);
      return stays.some(([a, b]) => t >= a && t <= b);
    }),
  );
}

/** The named places a journey passed, in order, each once in a row. */
export function journeyVia(points: JourneyRecord[]): string[] {
  const via: string[] = [];
  for (const p of points) if (p.place && via[via.length - 1] !== p.place) via.push(p.place);
  return via;
}

export interface JourneyReport {
  title?: string;
  subtitle?: string;
  reason: string;
  from: string;
  to: string;
  records: JourneyRecord[];
  preparedAt: string;
  site: string;
  subject?: ReportSubject | null;
  fingerprint?: string;
  /** Travel positions are published at most this often (minutes). */
  intervalMinutes?: number;
}

/** What the fingerprint covers: the dates and every record listed. */
export function journeyFingerprintInput(r: Pick<JourneyReport, "from" | "to" | "records">): string {
  return JSON.stringify({ from: r.from, to: r.to, records: r.records.map((x) => [x.kind, x.at, x.until, x.place, x.lat, x.lng, x.cell_m]) });
}

const shortPos = (r: JourneyRecord) => `${r.lat.toFixed(4)}, ${r.lng.toFixed(4)}`;
const posText = (r: JourneyRecord) => `${r.lat.toFixed(5)}, ${r.lng.toFixed(5)}${r.cell_m ? ` (grid square ${r.cell_m} m)` : " (exact)"}`;
const spanMs = (a: string, b: string | null) => (b ? Math.max(0, Date.parse(b) - Date.parse(a)) : 0);
const dur = (a: string, b: string | null) => (b && Date.parse(b) > Date.parse(a) ? durationText(a, b, Date.now()) : "") || "under a minute";
const range = (a: string, b: string | null) => `${fmtTime(a)}${b && b !== a ? ` to ${londonDayKey(b) === londonDayKey(a) ? fmtTime(b) : fmtDateTime(b)}` : ""}`;
const dayHeading = (k: string) => fmtDate(`${k}T12:00:00Z`, { dateStyle: "full" }).replace(/,/g, "").toUpperCase();

function viaText(points: JourneyRecord[]): string {
  const via = journeyVia(points);
  if (via.length) return `Via: ${via.join(", ")}.`;
  const a = points[0];
  const b = points[points.length - 1];
  return a === b ? `Position ${shortPos(a)}.` : `First position ${shortPos(a)}, last ${shortPos(b)}.`;
}

/** What a record was, for the appendix: a stay, a position while travelling, or a position during a stay. */
export const recordWhat = (x: JourneyRecord, during: Set<JourneyRecord>) => (x.kind === "visit" ? "Stay" : during.has(x) ? "During stay" : "Travelling");
const placeOrPos = (x: JourneyRecord) => x.place || "Position only";

/** The period line, e.g. "1 Dec 2026 to 3 Dec 2026 (3 days)". */
export const journeyPeriodText = (r: Pick<JourneyReport, "from" | "to">) => {
  const n = daysBetween(r.from, r.to);
  return `${dayText(r.from)} to ${dayText(r.to)} (${n} ${n === 1 ? "day" : "days"})`;
};

/** The summary, as lines. */
export function journeySummary(r: JourneyReport): string[] {
  const t = journeyTimeline(r.records);
  const stays = t.filter((e) => e.type === "stay");
  const journeys = t.filter((e) => e.type === "journey");
  const stayMs = stays.reduce((n, e) => n + spanMs(e.from, e.until), 0);
  const travelMs = journeys.reduce((n, e) => n + spanMs(e.from, e.until), 0);
  const during = positionsDuringStays(r.records).size;
  const positions = r.records.filter((x) => x.kind === "track").length - during;
  return [
    `Period: ${journeyPeriodText(r)}, UK time.`,
    `${stays.length} ${stays.length === 1 ? "stay" : "stays"} (${totalText(stayMs)} in all).`,
    `${journeys.length} ${journeys.length === 1 ? "journey" : "journeys"} (${totalText(travelMs)} between first and last position), with ${positions} recorded ${positions === 1 ? "position" : "positions"} while travelling.`,
    ...(during ? [`${during} more ${during === 1 ? "position was" : "positions were"} recorded during stays (listed in the appendix).`] : []),
  ];
}

/** One line per stay or journey, grouped by day. */
export function journeyDayLines(r: JourneyReport): { day: string; lines: string[] }[] {
  const days: { day: string; lines: string[] }[] = [];
  for (const e of journeyTimeline(r.records)) {
    const k = londonDayKey(e.from);
    if (days[days.length - 1]?.day !== k) days.push({ day: k, lines: [] });
    const line =
      e.type === "stay"
        ? `${range(e.from, e.until)} (${dur(e.from, e.until)})  Stay: ${e.record.place}${e.record.place === "Unnamed place" ? ` (${shortPos(e.record)})` : ""}`
        : `${range(e.from, e.until)} (${dur(e.from, e.until)})  Journey${e.start ? ` from ${e.start}` : ""}${e.end ? ` to ${e.end}` : ""}: ${e.points.length} ${
            e.points.length === 1 ? "position" : "positions"
          }. ${viaText(e.points)}`;
    days[days.length - 1].lines.push(line);
  }
  return days;
}

function scopeLines(r: JourneyReport): string[] {
  const every = r.intervalMinutes ? `at most every ${r.intervalMinutes} minutes` : "at intervals";
  return [
    "WHAT THIS REPORT IS, AND IS NOT",
    "- This lists every published stay and every published position while travelling on the dates chosen, anywhere. It is not filtered by place.",
    `- It is limited to ${JOURNEY_MAX_DAYS} days at a time. A full list of journeys for a longer period would be too intrusive to print. For longer periods, use the stays report for chosen places.`,
    `- Positions while travelling are published ${every}, so the exact route between two positions is not shown.`,
    "- The home area is never published, so time at home is not listed, and journeys to or from home start or end at the edge of that area.",
    "- The dates and any words in it were chosen by the person who made the report. The subject did not prepare, see or approve it.",
    "",
  ];
}

const METHOD = [
  "- This report: every published stay and travel position whose time falls within the chosen dates (whole UK days, inclusive). A journey is the run of travel positions between stays; more than an hour with no position starts a new journey.",
  "- Times are UK time. Journey lengths run from the first to the last position recorded.",
];
const COVER =
  "  It covers the chosen dates and every stay and position listed. Making the same report again gives the same fingerprint unless the record has changed; any change to what is listed gives a different one.";

/** The finished journeys report as text (also used for the PDF and Word files). */
export function journeyReportText(r: JourneyReport): string {
  const lines = [
    ...titleLines(r, "Report of journeys and stays"),
    `Prepared: ${fmtDateTime(r.preparedAt)} (UK time)`,
    `Source: the published location record at ${r.site}`,
    "",
    ...subjectLines(r.subject),
    ...(r.reason.trim() ? ["WHY THIS REPORT IS BEING MADE", r.reason.trim(), "(In the reporter's own words. The site did not write or check this.)", ""] : []),
    "SUMMARY",
    ...journeySummary(r),
    "Every position is listed in the appendix.",
    "",
    "DAY BY DAY",
  ];
  const days = journeyDayLines(r);
  if (!days.length) lines.push("Nothing recorded on these dates.");
  for (const d of days) lines.push("", dayHeading(d.day), ...d.lines);
  lines.push("", ...scopeLines(r), ...sourceLines(r.subject, METHOD), ...integrityLines(r, COVER), PAGE_BREAK, "APPENDIX: EVERY RECORDED POSITION");
  const during = positionsDuringStays(r.records);
  let n = 0;
  let current = "";
  for (const x of r.records) {
    const k = londonDayKey(x.at);
    if (k !== current) {
      lines.push("", dayHeading(k));
      current = k;
    }
    n += 1;
    lines.push(
      x.kind === "visit"
        ? `${n}. ${range(x.at, x.until)} Stay - ${x.place} - ${posText(x)}`
        : `${n}. ${fmtTime(x.at)} ${recordWhat(x, during)} - ${placeOrPos(x)} - ${posText(x)}`,
    );
  }
  if (!r.records.length) lines.push("", "Nothing recorded on these dates.");
  return lines.join("\n");
}

/** The Word body: the same report, with the appendix as tables on a new page. */
export function journeyReportHtml(r: JourneyReport): string {
  const top = journeyReportText(r).split(`\n${PAGE_BREAK}\n`)[0];
  const p = (l: string) => (l.trim() === "" ? "<p>&nbsp;</p>" : /^[A-Z0-9 ,:]+$/.test(l) ? `<p><b>${esc(l)}</b></p>` : `<p>${esc(l)}</p>`);
  let html =
    top
      .split("\n")
      .map((l, i) => (i === 0 ? titleHtml(l) : p(l)))
      .join("") + `<p style="page-break-before:always"><b>APPENDIX: EVERY RECORDED POSITION</b></p>`;
  const byDay = new Map<string, JourneyRecord[]>();
  for (const x of r.records) byDay.set(londonDayKey(x.at), [...(byDay.get(londonDayKey(x.at)) ?? []), x]);
  const during = positionsDuringStays(r.records);
  let n = 0;
  for (const [k, list] of byDay) {
    html += `<p>&nbsp;</p><p><b>${esc(dayHeading(k))}</b></p><table><tr><th>#</th><th>Time</th><th>What</th><th>Place</th><th>Position</th></tr>`;
    for (const x of list) {
      n += 1;
      html += `<tr><td>${n}</td><td>${esc(x.kind === "visit" ? range(x.at, x.until) : fmtTime(x.at))}</td><td>${recordWhat(x, during)}</td><td>${esc(placeOrPos(x))}</td><td>${esc(posText(x))}</td></tr>`;
    }
    html += "</table>";
  }
  if (!r.records.length) html += "<p>Nothing recorded on these dates.</p>";
  return html;
}

/** Every stay and position as a spreadsheet. */
export function journeyReportCsv(r: JourneyReport): string {
  const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const during = positionsDuringStays(r.records);
  const rows = [["What", "From (UTC)", "To (UTC)", "Place", "Latitude", "Longitude", "Grid square (m, 0 = exact)"].map(q).join(",")];
  for (const x of r.records) rows.push([recordWhat(x, during), x.at, x.until ?? "", x.place, x.lat.toFixed(5), x.lng.toFixed(5), x.cell_m].map(q).join(","));
  return rows.join("\r\n");
}
