// Report Lite: anyone (signed in or not) picks one or more places, each with
// its own dates and area, gives their reason, and gets a report of every
// published stay there. Pure: used by the server and the browser.
//
// Built only from the published record (the same stays anyone can see on
// History): the home area is never published, and positions are published
// positions (public venues exact, other places a grid square).

import { z } from "zod";
import { haversineMeters } from "@/lib/geo";
import { pointInArea, type AreaGeometry } from "@/lib/geofence/area-geometry";
import { durationText } from "@/lib/area-visits";
import { fmtDate, fmtDateTime, fmtTime, londonDayKey } from "@/lib/format";

export const LITE_MAX_PLACES = 10;
export const LITE_MAX_STAYS_PER_PLACE = 3000;
export const LITE_REASON_MIN = 10;
export const LITE_REASON_MAX = 5000;

/** Area choices around a point. */
export const LITE_RADII = [
  { m: 100, label: "100 m" },
  { m: 250, label: "250 m" },
  { m: 500, label: "500 m" },
  { m: 1000, label: "1 km" },
  { m: 2000, label: "2 km" },
  { m: 5000, label: "5 km" },
  { m: 10000, label: "10 km" },
] as const;
export const LITE_DEFAULT_RADIUS_M = 500;

const day = z.iso.date();
const position = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const ring = z.array(position).min(4).max(4000);
const boundary = z.union([
  z.object({ type: z.literal("Polygon"), coordinates: z.array(ring).min(1).max(50) }),
  z.object({ type: z.literal("MultiPolygon"), coordinates: z.array(z.array(ring).min(1).max(50)).min(1).max(200) }),
]);

export const litePlaceSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    /** A circle around the point, or null when `boundary` (a town's or island's outline) is used. */
    radius_m: z.number().int().min(50).max(50_000).nullable(),
    boundary: boundary.nullable().optional(),
    from: day,
    to: day,
    /** Why this place is in the report, in the reporter's own words. Kept in the browser: never sent to the server. */
    note: z.string().max(LITE_REASON_MAX).optional(),
  })
  .refine((p) => p.from <= p.to, { message: "The From date must be on or before the To date" })
  .refine((p) => p.radius_m !== null || !!p.boundary, { message: "Choose an area" });
export type LitePlace = z.infer<typeof litePlaceSchema>;

export const liteRequestSchema = z.object({ places: z.array(litePlaceSchema).min(1).max(LITE_MAX_PLACES) });

/** One published stay, as the report shows it. */
export interface LiteStay {
  from: string;
  until: string | null;
  place: string;
  lat: number;
  lng: number;
  /** 0 for public venues (exact); otherwise the grid square's size. */
  cell_m: number;
}

/** The minimum a published stay needs for matching. */
export interface StayRecord {
  observed_at: string;
  observed_until: string | null;
  public_lat: number;
  public_lng: number;
  cell_size_m: number;
  venue_name: string | null;
  area_label: string | null;
}

/** London midnight at the start of a day (YYYY-MM-DD), in ms. */
export function londonDayStartMs(dayKey: string): number {
  const utc = Date.parse(`${dayKey}T00:00:00Z`);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", hourCycle: "h23" }).format(new Date(utc)));
  // British Summer Time: London midnight is 23:00 UTC the day before.
  return hour === 0 ? utc : utc - hour * 3_600_000 + (hour > 12 ? 24 * 3_600_000 : 0);
}

/** Is the stay's published position inside the place's area? */
export function stayInPlace(s: StayRecord, p: Pick<LitePlace, "lat" | "lng" | "radius_m" | "boundary">): boolean {
  const pos = { lat: s.public_lat, lng: s.public_lng };
  if (p.radius_m === null && p.boundary) return pointInArea(pos, p.boundary as AreaGeometry);
  // A grid square counts if it overlaps the circle (its centre is within the radius plus half the square).
  return haversineMeters({ lat: p.lat, lng: p.lng }, pos) <= (p.radius_m ?? 0) + (s.cell_size_m || 0) / 2;
}

/** Every stay in the place that overlaps its dates (UK days, inclusive), oldest first. */
export function staysForPlace(all: StayRecord[], p: LitePlace): LiteStay[] {
  const start = londonDayStartMs(p.from);
  const end = londonDayStartMs(new Date(Date.parse(`${p.to}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10));
  return all
    .filter((s) => {
      const a = Date.parse(s.observed_at);
      const b = s.observed_until ? Date.parse(s.observed_until) : a;
      return a < end && b >= start && stayInPlace(s, p);
    })
    .sort((x, y) => x.observed_at.localeCompare(y.observed_at))
    .slice(0, LITE_MAX_STAYS_PER_PLACE)
    .map((s) => ({
      from: s.observed_at,
      until: s.observed_until,
      place: s.venue_name || s.area_label || "Unnamed place",
      lat: s.public_lat,
      lng: s.public_lng,
      cell_m: s.cell_size_m || 0,
    }));
}

// ── The report ─────────────────────────────────────────────────────────────

export const areaText = (p: Pick<LitePlace, "radius_m" | "boundary" | "name">) =>
  p.radius_m === null ? `the whole of ${p.name} (its outline)` : `within ${p.radius_m >= 1000 ? `${p.radius_m / 1000} km` : `${p.radius_m} m`} of ${p.name}`;

const periodText = (p: Pick<LitePlace, "from" | "to">) => `${fmtDate(`${p.from}T12:00:00Z`)} to ${fmtDate(`${p.to}T12:00:00Z`)}`;

const stayMs = (s: LiteStay) => (s.until ? Math.max(0, Date.parse(s.until) - Date.parse(s.from)) : 0);

/** "3 days 4 h" style total. */
export function totalText(ms: number): string {
  if (ms <= 0) return "under a minute";
  return durationText(new Date(0).toISOString(), new Date(ms).toISOString(), 0) || "under a minute";
}

const when = (s: LiteStay) =>
  `${fmtDateTime(s.from)}${s.until ? ` to ${londonDayKey(s.until) === londonDayKey(s.from) ? fmtTime(s.until) : fmtDateTime(s.until)}` : ""}`;

const positionText = (s: LiteStay) => `${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}${s.cell_m ? ` (grid square ${s.cell_m} m)` : " (exact)"}`;

export interface LiteReport {
  /** The reporter's words about the whole report (may be empty when each place has its own). */
  reason: string;
  places: LitePlace[];
  stays: LiteStay[][];
  preparedAt: string;
  site: string;
}

/** The reporter's own words about one place, if any. */
export const placeNote = (p: Pick<LitePlace, "note">) => p.note?.trim() || "";

/** Is there a reason, overall or for at least one place? */
export const hasReason = (reason: string, places: Pick<LitePlace, "note">[]) =>
  reason.trim().length >= LITE_REASON_MIN || places.some((p) => placeNote(p).length >= LITE_REASON_MIN);

/** One line per place for the summary. */
export function summaryLines(r: LiteReport): string[] {
  return r.places.map((p, i) => {
    const list = r.stays[i] ?? [];
    const total = list.reduce((ms, s) => ms + stayMs(s), 0);
    const head = `${i + 1}. ${p.name}: ${areaText(p)}, ${periodText(p)}.`;
    if (!list.length) return `${head} No stays recorded.`;
    return `${head} ${list.length} ${list.length === 1 ? "stay" : "stays"}, ${totalText(total)} in all. First: ${fmtDateTime(list[0].from)}. Last: ${fmtDateTime(list[list.length - 1].from)}.`;
  });
}

const NOTES = [
  "Stays are times the record shows staying in one place. Journeys between them are not listed.",
  "Positions are as published: public venues are exact; other places are shown as a grid square (its size is given).",
  "The home area is never published, so time at home is not in this report.",
  "Times are UK time.",
];

/** The finished report as text (also used for the PDF and Word files). */
export function reportLiteText(r: LiteReport): string {
  const count = r.stays.reduce((n, l) => n + l.length, 0);
  const lines = [
    "REPORT",
    `Prepared: ${fmtDateTime(r.preparedAt)} (UK time)`,
    `Source: the published location record at ${r.site}`,
    "",
    ...(r.reason.trim()
      ? ["WHY THIS REPORT IS BEING MADE", r.reason.trim(), "(In the reporter's own words. The site did not write or check this.)", ""]
      : []),
    "SUMMARY",
    ...summaryLines(r).flatMap((l, i) => {
      const note = placeNote(r.places[i]);
      return note ? [l, `   Reporter's words about this place: ${note.replace(/\s*\n\s*/g, " ")}`] : [l];
    }),
    "",
    ...(r.places.some((p) => placeNote(p)) ? ["(Words about each place are the reporter's own. The site did not write or check them.)", ""] : []),
    `In all: ${count} ${count === 1 ? "stay" : "stays"} across ${r.places.length} ${r.places.length === 1 ? "place" : "places"}.`,
    "",
    "ABOUT THE RECORD",
    ...NOTES.map((n) => `- ${n}`),
    "",
    "APPENDIX (EVERY STAY)",
  ];
  r.places.forEach((p, i) => {
    lines.push("", `${i + 1}. ${p.name.toUpperCase()} (${areaText(p)}, ${periodText(p)})`);
    const list = r.stays[i] ?? [];
    if (!list.length) lines.push("No stays recorded.");
    list.forEach((s, j) => lines.push(`${j + 1}. ${when(s)} (${durationText(s.from, s.until, Date.now()) || "-"}) - ${s.place} - ${positionText(s)}`));
  });
  return lines.join("\n");
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The Word body: the same report, with the appendix as tables. */
export function reportLiteHtml(r: LiteReport): string {
  const text = reportLiteText(r);
  const top = text.split("\nAPPENDIX (EVERY STAY)")[0];
  const p = (l: string) => (l.trim() === "" ? "<p>&nbsp;</p>" : /^[A-Z ]+$/.test(l) ? `<p><b>${esc(l)}</b></p>` : `<p>${esc(l)}</p>`);
  let html = top.split("\n").map(p).join("") + "<p>&nbsp;</p><p><b>APPENDIX (EVERY STAY)</b></p>";
  r.places.forEach((pl, i) => {
    html += `<p>&nbsp;</p><p><b>${i + 1}. ${esc(pl.name)}</b> (${esc(areaText(pl))}, ${esc(periodText(pl))})</p>`;
    if (placeNote(pl)) html += `<p><i>Reporter's words: ${esc(placeNote(pl))}</i></p>`;
    const list = r.stays[i] ?? [];
    if (!list.length) {
      html += "<p>No stays recorded.</p>";
      return;
    }
    html += "<table><tr><th>#</th><th>From</th><th>To</th><th>Length</th><th>Place</th><th>Position</th></tr>";
    list.forEach((s, j) => {
      html += `<tr><td>${j + 1}</td><td>${esc(fmtDateTime(s.from))}</td><td>${esc(s.until ? fmtDateTime(s.until) : "-")}</td><td>${esc(durationText(s.from, s.until, Date.now()) || "-")}</td><td>${esc(s.place)}</td><td>${esc(positionText(s))}</td></tr>`;
    });
    html += "</table>";
  });
  return html;
}

/** Every stay as a spreadsheet. */
export function reportLiteCsv(r: LiteReport): string {
  const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [["Report place", "From (UTC)", "To (UTC)", "Minutes", "Place", "Latitude", "Longitude", "Grid square (m, 0 = exact)"].map(q).join(",")];
  r.places.forEach((p, i) =>
    (r.stays[i] ?? []).forEach((s) =>
      rows.push([p.name, s.from, s.until ?? "", Math.round(stayMs(s) / 60_000), s.place, s.lat.toFixed(5), s.lng.toFixed(5), s.cell_m].map(q).join(",")),
    ),
  );
  return rows.join("\r\n");
}
