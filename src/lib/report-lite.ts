// Report Lite: anyone (signed in or not) picks one or more places, each with
// its own dates and area, gives their reason, and gets a report of every
// published stay there. Pure: used by the server and the browser.
//
// Built only from the published record (the same stays anyone can see on
// History): the home area is never published, and positions are published
// positions (public venues exact, other places a grid square).

import { z } from "zod";
import { circleRing, haversineMeters } from "@/lib/geo";
import { CLOSENESS_LABEL, closeness, docToHtml, linesToBlocks, metresText, TONES, type Block, type Cell, type Tone } from "@/lib/report-doc";
import { MAP_ASPECT } from "@/lib/report-map-aspect";
import { pointInArea, type AreaGeometry } from "@/lib/geofence/area-geometry";
import { durationText } from "@/lib/area-visits";
import { fmtDate, fmtDateTime, fmtTime, londonDayKey } from "@/lib/format";

export const LITE_MAX_PLACES = 10;
export const LITE_MAX_STAYS_PER_PLACE = 3000;
export const LITE_REASON_MIN = 10;
export const LITE_REASON_MAX = 5000;
export const LITE_TITLE_MAX = 120;
export const LITE_SUBTITLE_MAX = 200;

/** Area choices around a point. */
export const LITE_RADII = [
  { m: 50, label: "50 m" },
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
    /** Stays the reporter left out (each stay's start time). Kept in the browser; listed separately in the report. */
    excluded: z.array(z.string().max(40)).max(LITE_MAX_STAYS_PER_PLACE).optional(),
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

/** The area without the place name (the name is already next to it), e.g. "within 100 m". */
export const areaShort = (p: Pick<LitePlace, "radius_m">) =>
  p.radius_m === null ? "the whole place (its outline)" : `within ${p.radius_m >= 1000 ? `${p.radius_m / 1000} km` : `${p.radius_m} m`}`;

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

export const positionText = (s: LiteStay) => `${s.lat.toFixed(5)}, ${s.lng.toFixed(5)}${s.cell_m ? ` (grid square ${s.cell_m} m)` : " (exact)"}`;

/** Who the report is about, and where the record comes from (owner's settings: system_state "report_subject"). */
export interface ReportSubject {
  name?: string;
  sex?: string;
  /** YYYY-MM-DD */
  dob?: string;
  address?: string;
  /** Google Maps Timeline covers these days (YYYY-MM-DD). */
  google_from?: string;
  google_to?: string;
  /** FollowMee live tracking from this day (YYYY-MM-DD). */
  followmee_from?: string;
}

export interface LiteReport {
  /** The reporter's title and subtitle: the top of the report; the title names the file. */
  title?: string;
  subtitle?: string;
  /** The reporter's words about the whole report (may be empty when each place has its own). */
  reason: string;
  places: LitePlace[];
  stays: LiteStay[][];
  preparedAt: string;
  site: string;
  subject?: ReportSubject | null;
  /** SHA-256 of liteFingerprintInput(): the same places, dates and record give the same value. */
  fingerprint?: string;
}

/** A line on its own that starts a new page (PDF and Word); a rule in the text file. */
export const PAGE_BREAK = "\f";

/**
 * What the fingerprint covers: the chosen places, areas and dates and every
 * stay found. Not the reporter's words or the time it was made, so making the
 * same report again gives the same fingerprint unless the record has changed.
 */
export function liteFingerprintInput(r: Pick<LiteReport, "places" | "stays">): string {
  return JSON.stringify(
    r.places.map((p, i) => ({
      name: p.name,
      lat: p.lat,
      lng: p.lng,
      radius_m: p.radius_m,
      boundary: p.radius_m === null ? (p.boundary ?? null) : null,
      from: p.from,
      to: p.to,
      stays: (r.stays[i] ?? []).map((s) => [s.from, s.until, s.place, s.lat, s.lng, s.cell_m]),
      ...(p.excluded?.length ? { left_out: [...p.excluded].sort() } : {}),
    })),
  );
}

// ── Closeness and leaving stays out ─────────────────────────────────────────

/** Is this stay one the reporter left out? */
export const isLeftOut = (p: Pick<LitePlace, "excluded">, s: Pick<LiteStay, "from">) => !!p.excluded?.includes(s.from);
/** The stays that are in the report, for place i. */
export const includedStays = (r: Pick<LiteReport, "places" | "stays">, i: number) => (r.stays[i] ?? []).filter((s) => !isLeftOut(r.places[i], s));
/** The stays the reporter left out, for place i. */
export const leftOutStays = (r: Pick<LiteReport, "places" | "stays">, i: number) => (r.stays[i] ?? []).filter((s) => isLeftOut(r.places[i], s));
/** Metres from the place's pin to the stay's published position (a grid square's centre, or the exact spot). */
export const stayDistance = (p: Pick<LitePlace, "lat" | "lng">, s: Pick<LiteStay, "lat" | "lng">) =>
  haversineMeters({ lat: p.lat, lng: p.lng }, { lat: s.lat, lng: s.lng });
/** How many stays are red, amber and blue. */
export function closenessCounts(p: Pick<LitePlace, "lat" | "lng">, list: LiteStay[]) {
  const c = { red: 0, amber: 0, blue: 0 };
  for (const s of list) c[closeness(stayDistance(p, s))] += 1;
  return c;
}
const closenessWords = (m: number) => `${metresText(m)} from the pin, ${CLOSENESS_LABEL[closeness(m)].toLowerCase()}`;

/** The reporter's own words about one place, if any. */
export const placeNote = (p: Pick<LitePlace, "note">) => p.note?.trim() || "";

/** Is there a reason, overall or for at least one place? */
export const hasReason = (reason: string, places: Pick<LitePlace, "note">[]) =>
  reason.trim().length >= LITE_REASON_MIN || places.some((p) => placeNote(p).length >= LITE_REASON_MIN);

/** One line per place for the summary. */
export function summaryLines(r: LiteReport): string[] {
  return r.places.map((p, i) => {
    const list = includedStays(r, i);
    const total = list.reduce((ms, s) => ms + stayMs(s), 0);
    const head = `${i + 1}. ${p.name}: ${areaText(p)}, ${periodText(p)}.`;
    if (!list.length) return `${head} No stays recorded.`;
    const c = closenessCounts(p, list);
    return `${head} ${list.length} ${list.length === 1 ? "stay" : "stays"}, ${totalText(total)} in all. Under 50 m from the pin: ${c.red}; 50 to 100 m: ${c.amber}; over 100 m: ${c.blue}. First: ${fmtDateTime(list[0].from)}. Last: ${fmtDateTime(list[list.length - 1].from)}.`;
  });
}

export const dayText = (d?: string) => (d ? fmtDate(`${d}T12:00:00Z`) : "");

export function subjectLines(s: ReportSubject | null | undefined): string[] {
  if (!s?.name) return [];
  return [
    "SUBJECT OF THIS REPORT",
    `Name: ${s.name}`,
    ...(s.sex ? [`Sex: ${s.sex}`] : []),
    ...(s.dob ? [`Date of birth: ${dayText(s.dob)}`] : []),
    ...(s.address ? [`Home address: ${s.address}`] : []),
    "The location record is of this person's own phone, published by them.",
    "",
  ];
}

function scopeLines(r: LiteReport): string[] {
  const one = r.places.length === 1;
  return [
    "WHAT THIS REPORT IS, AND IS NOT",
    "- This is an extract from the location record. It is not a full record of all movements.",
    `- It is filtered by place and time: it lists only stays inside the ${one ? "area" : "areas"} and dates in the summary above. Anything outside ${one ? "it" : "them"} is left out, however close.`,
    "- Journeys between stays are not listed.",
    "- The home area is never published, so time at home is not in this report.",
    "- The places, dates and any words in it were chosen by the person who made the report. The subject did not prepare, see or approve it.",
    "",
  ];
}

const STAYS_METHOD = [
  "- This report: a stay is included if its published position is inside the chosen area (a grid square counts if it overlaps a circle) and it overlaps the chosen dates (whole UK days, inclusive).",
  "- Times are UK time. Lengths run from the start to the end of each stay.",
];

/** Where the data comes from and how it is analysed; `method` says how this kind of report picks its records. */
export function sourceLines(s: ReportSubject | null | undefined, method: string[] = STAYS_METHOD): string[] {
  const g = s?.google_from && s?.google_to ? `${dayText(s.google_from)} to ${dayText(s.google_to)}` : "before the app was published";
  const f = s?.followmee_from ? `${dayText(s.followmee_from)}, when the app was published, to date` : "since the app was published";
  return [
    "WHERE THE DATA COMES FROM",
    `- History (${g}): Google Maps Timeline (Location History), exported from the subject's Android phone and imported in full. It includes the stays Google itself worked out.`,
    `- Live (${f}): FollowMee, a GPS tracking app on the subject's phone. The site's server collects its readings automatically; they are not typed in.`,
    "",
    "HOW IT IS ANALYSED",
    "- Google Timeline period: the stays are the ones Google Timeline detected, used as they are. Stays under 5 minutes are left out.",
    "- FollowMee period: a stay is where the phone stayed within 150 m for at least 10 minutes. Readings less accurate than 200 m are ignored.",
    "- Published positions: named public venues are exact; other places are shown as a grid square (its size is given).",
    ...method,
    "",
  ];
}

const STAYS_COVER =
  "  It covers the chosen places, areas and dates and every stay listed. Making the same report again gives the same fingerprint unless the record has changed; any change to the stays listed gives a different one.";

/** The steps against modification, with the report's fingerprint and what it covers. */
export function integrityLines(r: { fingerprint?: string }, cover: string = STAYS_COVER): string[] {
  return [
    "STEPS TAKEN TO PREVENT MODIFICATION",
    "- Every GPS reading is stored with its source (Google Timeline or FollowMee) and that source's own record number. The database refuses the same reading twice.",
    "- The Google Timeline file was fingerprinted (SHA-256) when imported. The fingerprint is kept with the import, and the same file cannot be imported again.",
    "- FollowMee readings are fetched by the server directly from FollowMee, not entered by hand.",
    "- Anything withdrawn from the public record is marked as withdrawn, with the time and a reason, in an activity log that cannot be edited or deleted through the site.",
    "- This report was made automatically from the record at the time shown above. The reporter's own words stay on their device and are not sent to the site.",
    ...(r.fingerprint ? [`- Report fingerprint (SHA-256): ${r.fingerprint}`, cover] : []),
    "- The record is kept by the subject. It has not been independently certified.",
    "",
  ];
}

/**
 * The top of a report: the reporter's title (in capitals) and subtitle, then
 * what kind of report it is. Without a title, the kind is the heading.
 */
export function titleLines(r: { title?: string; subtitle?: string }, kind: string): string[] {
  const title = r.title?.trim();
  if (!title) return [kind.toUpperCase()];
  const subtitle = r.subtitle?.trim();
  return [title.toUpperCase(), ...(subtitle ? [subtitle] : []), kind];
}

/** The finished report as text (the .txt file). */
export function reportLiteText(r: LiteReport): string {
  const count = r.places.reduce((n, _, i) => n + includedStays(r, i).length, 0);
  const left = r.places.reduce((n, _, i) => n + leftOutStays(r, i).length, 0);
  const lines = [
    ...titleLines(r, "Report of recorded stays"),
    `Prepared: ${fmtDateTime(r.preparedAt)} (UK time)`,
    `Source: the published location record at ${r.site}`,
    "",
    ...subjectLines(r.subject),
    ...(r.reason.trim() ? ["WHY THIS REPORT IS BEING MADE", r.reason.trim(), "(In the reporter's own words. The site did not write or check this.)", ""] : []),
    "SUMMARY",
    ...summaryLines(r).flatMap((l, i) => {
      const note = placeNote(r.places[i]);
      return note ? [l, `   Reporter's words about this place: ${note.replace(/\s*\n\s*/g, " ")}`] : [l];
    }),
    "",
    ...(r.places.some((p) => placeNote(p)) ? ["(Words about each place are the reporter's own. The site did not write or check them.)", ""] : []),
    `In all: ${count} ${count === 1 ? "stay" : "stays"} across ${r.places.length} ${r.places.length === 1 ? "place" : "places"}. Every stay is listed in the appendix.`,
    ...(left ? [leftOutText(left)] : []),
    "Closeness is measured from each place's pin to the stay's published position: under 50 m, 50 to 100 m, or over 100 m. A grid-square position is the centre of the square, so its distance is approximate.",
    "",
    ...scopeLines(r),
    ...sourceLines(r.subject),
    ...integrityLines(r),
    PAGE_BREAK,
    "APPENDIX: EVERY STAY",
  ];
  const stayLine = (p: LitePlace, s: LiteStay, n: number) =>
    `${n}. ${when(s)} (${durationText(s.from, s.until, Date.now()) || "-"}) - ${s.place} - ${positionText(s)} - ${closenessWords(stayDistance(p, s))}`;
  r.places.forEach((p, i) => {
    lines.push("", `${i + 1}. ${p.name.toUpperCase()} (${areaText(p)}, ${periodText(p)})`);
    const list = includedStays(r, i);
    if (!list.length) lines.push("No stays recorded.");
    list.forEach((s, j) => lines.push(stayLine(p, s, j + 1)));
  });
  if (left) {
    lines.push(
      "",
      "LEFT OUT BY THE REPORTER",
      "These stays are in the record and inside the chosen areas and dates, but the reporter chose to leave them out of the report above.",
    );
    r.places.forEach((p, i) =>
      leftOutStays(r, i).forEach((s, j) => lines.push(`${i + 1}.${j + 1} ${p.name}: ${stayLine(p, s, j + 1).replace(/^\d+\. /, "")}`)),
    );
  }
  return lines.join("\n");
}

const leftOutText = (n: number) =>
  `The reporter left out ${n} ${n === 1 ? "stay" : "stays"} found in the record. ${n === 1 ? "It is" : "They are"} listed at the end of the appendix, so nothing is hidden.`;

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The report's first line, large and bold in the Word file. */
export const titleHtml = (l: string) => `<p style="font-size:16pt"><b>${esc(l)}</b></p>`;

/** A place's area as a ring of [lng, lat] (its circle, or the outer edge of its outline). */
export function placeRings(p: LitePlace): [number, number][][] {
  if (p.radius_m === null && p.boundary) {
    const b = p.boundary as { type: string; coordinates: unknown };
    if (b.type === "Polygon") return [(b.coordinates as [number, number][][])[0]];
    return (b.coordinates as [number, number][][][]).map((poly) => poly[0]);
  }
  return [circleRing({ lat: p.lat, lng: p.lng }, p.radius_m ?? LITE_DEFAULT_RADIUS_M)];
}

/** What the report's map shows: each area, a numbered pin per place, and a dot per stay in its closeness colour. */
export function reportLiteMapSpec(r: Pick<LiteReport, "places" | "stays">) {
  return {
    areas: r.places.flatMap(placeRings),
    pins: r.places.map((p, i) => ({ lat: p.lat, lng: p.lng, num: i + 1 })),
    dots: r.places.flatMap((p, i) => includedStays(r, i).map((s) => ({ lat: s.lat, lng: s.lng, color: TONES[closeness(stayDistance(p, s))].dot }))),
  };
}

const CLOSENESS_KEY: { tone: Tone; label: string }[] = [
  { tone: "red", label: "Red: under 50 m from the pin" },
  { tone: "amber", label: "Amber: 50 to 100 m" },
  { tone: "blue", label: "Blue: over 100 m" },
];

/**
 * The report as blocks for the PDF and Word files: title, map and key,
 * subject, the reporter's words, the summary as key figures and a table, how
 * the record is made, then the appendix as coloured tables on a new page.
 * `map` is the map image (made in the browser), if it could be drawn.
 */
export function reportLiteDoc(r: LiteReport, map?: string | null): Block[] {
  const title = r.title?.trim();
  const counts = r.places.map((p, i) => closenessCounts(p, includedStays(r, i)));
  const count = r.places.reduce((n, _, i) => n + includedStays(r, i).length, 0);
  const left = r.places.reduce((n, _, i) => n + leftOutStays(r, i).length, 0);
  const totalMs = r.places.reduce((n, _, i) => n + includedStays(r, i).reduce((m, s) => m + stayMs(s), 0), 0);
  const blocks: Block[] = [
    { t: "title", text: title || "Report of recorded stays" },
    ...(title && r.subtitle?.trim() ? [{ t: "subtitle" as const, text: r.subtitle.trim() }] : []),
    {
      t: "meta",
      text: `${title ? "Report of recorded stays. " : ""}Prepared ${fmtDateTime(r.preparedAt)} (UK time). Source: the published location record at ${r.site}`,
    },
    { t: "h", text: map ? "MAP OF THE PLACES AND STAYS" : "THE PLACES" },
  ];
  if (map)
    blocks.push({
      t: "image",
      src: map,
      aspect: MAP_ASPECT,
      caption: "Numbered pins: the places chosen. Dashed line: the area searched. Dots: each stay in the report, coloured by closeness to its place's pin.",
    });
  blocks.push(
    { t: "key", items: r.places.map((p, i) => ({ num: i + 1, label: `${p.name}: ${areaShort(p)}, ${periodText(p)}` })) },
    { t: "key", items: CLOSENESS_KEY },
    ...linesToBlocks(subjectLines(r.subject)),
  );
  if (r.reason.trim())
    blocks.push(
      { t: "h", text: "WHY THIS REPORT IS BEING MADE" },
      { t: "p", runs: [r.reason.trim()] },
      { t: "p", runs: ["In the reporter's own words. The site did not write or check this."], italic: true, small: true },
    );

  const red = counts.reduce((n, c) => n + c.red, 0);
  const amber = counts.reduce((n, c) => n + c.amber, 0);
  blocks.push(
    { t: "h", text: "SUMMARY" },
    {
      t: "facts",
      items: [
        { label: count === 1 ? "stay in the report" : "stays in the report", value: String(count) },
        { label: "time in all", value: count ? totalText(totalMs) : "none" },
        { label: "under 50 m from a pin", value: String(red), tone: "red" },
        { label: "50 to 100 m from a pin", value: String(amber), tone: "amber" },
      ],
    },
    {
      t: "table",
      head: ["#", "Place and area", "Dates", "Stays", "Time in all", "First and last", "Under 50 m", "50-100 m", "Over 100 m"],
      widths: [4, 24, 15, 7, 11, 17, 8, 8, 8],
      rows: r.places.map((p, i) => {
        const list = includedStays(r, i);
        const c = counts[i];
        const n = (v: number, tone: Tone) => (v ? { text: String(v), bold: true, tone } : "0");
        return {
          cells: [
            { text: String(i + 1), bold: true },
            [{ text: p.name, bold: true }, `\n${areaText(p)}`],
            `${dayText(p.from)} to ${dayText(p.to)}`,
            { text: String(list.length), bold: true },
            list.length ? totalText(list.reduce((m, s) => m + stayMs(s), 0)) : "-",
            list.length ? `${fmtDateTime(list[0].from)}\n${fmtDateTime(list[list.length - 1].from)}` : "No stays recorded",
            n(c.red, "red"),
            n(c.amber, "amber"),
            n(c.blue, "blue"),
          ],
        };
      }),
    },
  );
  r.places.forEach((p, i) => {
    const note = placeNote(p);
    if (note)
      blocks.push({
        t: "p",
        runs: [
          { text: `${i + 1}. ${p.name}, in the reporter's words: `, bold: true },
          { text: note, italic: true },
        ],
      });
  });
  if (r.places.some((p) => placeNote(p)))
    blocks.push({ t: "p", runs: ["Words about each place are the reporter's own. The site did not write or check them."], italic: true, small: true });
  if (left) blocks.push({ t: "p", runs: [{ text: leftOutText(left), bold: true }] });
  blocks.push(
    {
      t: "p",
      small: true,
      runs: [
        "Closeness is measured from each place's pin to the stay's published position. A grid-square position is the centre of the square, so its distance is approximate. Every stay is listed in the appendix.",
      ],
    },
    ...linesToBlocks([...scopeLines(r), ...sourceLines(r.subject), ...integrityLines(r)]),
    { t: "break" },
    { t: "h", text: "APPENDIX: EVERY STAY" },
    { t: "key", items: CLOSENESS_KEY },
  );

  const head = ["#", "From", "To", "Length", "From the pin", "Place", "Position"];
  const widths = [4, 15, 15, 11, 10, 19, 26];
  const row = (p: LitePlace, s: LiteStay, n: string, muted = false) => {
    const d = stayDistance(p, s);
    const tone = closeness(d);
    return {
      tone: muted ? undefined : tone,
      muted,
      cells: [
        n,
        fmtDateTime(s.from),
        s.until ? fmtDateTime(s.until) : "-",
        durationText(s.from, s.until, Date.now()) || "-",
        { text: metresText(d), bold: true, tone: muted ? undefined : tone },
        s.place,
        positionText(s),
      ] as Cell[],
    };
  };
  r.places.forEach((p, i) => {
    const list = includedStays(r, i);
    blocks.push({ t: "h2", text: `${i + 1}. ${p.name}: ${areaText(p)}, ${periodText(p)} (${list.length} ${list.length === 1 ? "stay" : "stays"})` });
    if (!list.length) blocks.push({ t: "p", runs: ["No stays recorded."] });
    else blocks.push({ t: "table", small: true, head, widths, rows: list.map((s, j) => row(p, s, String(j + 1))) });
  });
  if (left) {
    blocks.push(
      { t: "h2", text: `Left out by the reporter (${left})`, tone: "grey" },
      {
        t: "p",
        small: true,
        runs: ["These stays are in the record and inside the chosen areas and dates, but the reporter chose to leave them out of the report above."],
      },
      {
        t: "table",
        small: true,
        head: ["Place", ...head.slice(1)],
        widths,
        rows: r.places.flatMap((p, i) => leftOutStays(r, i).map((s) => row(p, s, String(i + 1), true))),
      },
    );
  }
  return blocks;
}

/** The Word body: the same report as the PDF, with tables, colours and the map. */
export function reportLiteHtml(r: LiteReport, map?: string | null): string {
  return docToHtml(reportLiteDoc(r, map));
}

/** Every stay as a spreadsheet, with its distance from the pin; left-out stays are marked. */
export function reportLiteCsv(r: LiteReport): string {
  const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [
    [
      "Report place",
      "From (UTC)",
      "To (UTC)",
      "Minutes",
      "Place",
      "Latitude",
      "Longitude",
      "Grid square (m, 0 = exact)",
      "Metres from the pin",
      "Closeness",
      "Left out by the reporter",
    ]
      .map(q)
      .join(","),
  ];
  r.places.forEach((p, i) =>
    (r.stays[i] ?? []).forEach((s) => {
      const d = stayDistance(p, s);
      rows.push(
        [
          p.name,
          s.from,
          s.until ?? "",
          Math.round(stayMs(s) / 60_000),
          s.place,
          s.lat.toFixed(5),
          s.lng.toFixed(5),
          s.cell_m,
          Math.round(d),
          CLOSENESS_LABEL[closeness(d)],
          isLeftOut(p, s) ? "Yes" : "",
        ]
          .map(q)
          .join(","),
      );
    }),
  );
  return rows.join("\r\n");
}
