import { describe, expect, it } from "vitest";
import {
  daysBetween,
  journeyFingerprintInput,
  journeyRequestSchema,
  journeyReportCsv,
  journeyReportText,
  journeyTimeline,
  journeyVia,
  positionsDuringStays,
  toJourneyRecords,
  type JourneyRecord,
} from "@/lib/report-journeys";

const row = (kind: "visit" | "track", at: string, until: string | null, place: string) => ({
  kind,
  observed_at: at,
  observed_until: until,
  public_lat: 53.38,
  public_lng: -1.47,
  cell_size_m: kind === "visit" ? 0 : 250,
  venue_name: kind === "visit" ? place : null,
  area_label: kind === "track" ? place : null,
});

const rows = [
  row("visit", "2026-12-01T09:00:00Z", "2026-12-01T10:00:00Z", "Cafe"),
  row("track", "2026-12-01T10:05:00Z", null, "Area A"),
  row("track", "2026-12-01T10:08:00Z", null, "Area A"),
  row("track", "2026-12-01T10:11:00Z", null, "Area B"),
  row("visit", "2026-12-01T10:20:00Z", "2026-12-01T12:00:00Z", "Pub"),
  row("track", "2026-12-01T15:00:00Z", null, "Area C"), // more than an hour after the pub: its own journey
  row("track", "2026-12-05T10:00:00Z", null, "Outside"), // after the dates
];

describe("journeys report", () => {
  const records = toJourneyRecords(rows, "2026-12-01", "2026-12-02");

  it("keeps only the chosen UK days", () => {
    expect(records).toHaveLength(6);
  });

  it("groups travel positions into journeys between stays", () => {
    const t = journeyTimeline(records);
    expect(t.map((e) => e.type)).toEqual(["stay", "journey", "stay", "journey"]);
    const j = t[1] as Extract<ReturnType<typeof journeyTimeline>[number], { type: "journey" }>;
    expect([j.start, j.end, j.points.length]).toEqual(["Cafe", "Pub", 3]);
    expect(journeyVia(j.points)).toEqual(["Area A", "Area B"]);
    const lone = t[3] as typeof j;
    expect([lone.start, lone.end]).toEqual([null, null]);
  });

  it("allows at most 7 days", () => {
    expect(daysBetween("2026-12-01", "2026-12-07")).toBe(7);
    expect(journeyRequestSchema.safeParse({ mode: "journeys", from: "2026-12-01", to: "2026-12-07" }).success).toBe(true);
    expect(journeyRequestSchema.safeParse({ mode: "journeys", from: "2026-12-01", to: "2026-12-08" }).success).toBe(false);
    expect(journeyRequestSchema.safeParse({ mode: "journeys", from: "2026-12-03", to: "2026-12-01" }).success).toBe(false);
  });

  it("writes the summary, the day by day list and the appendix on a new page", () => {
    const r = {
      reason: "My words.",
      from: "2026-12-01",
      to: "2026-12-02",
      records,
      preparedAt: "2026-12-08T09:00:00Z",
      site: "https://example.test",
      intervalMinutes: 3,
    };
    const text = journeyReportText(r);
    expect(text).toContain("REPORT OF JOURNEYS AND STAYS");
    expect(text).toContain("2 stays");
    expect(text).toContain("2 journeys");
    expect(text).toContain("Journey from Cafe to Pub: 3 positions. Via: Area A, Area B.");
    expect(text).toContain("limited to 7 days at a time");
    expect(text).toContain("at most every 3 minutes");
    expect(text).toContain("\f\nAPPENDIX: EVERY RECORDED POSITION");
    expect(journeyReportCsv(r).split("\r\n")).toHaveLength(7);
  });

  it("fingerprints the dates and records, not the words", () => {
    const a = journeyFingerprintInput({ from: "2026-12-01", to: "2026-12-02", records });
    expect(journeyFingerprintInput({ from: "2026-12-01", to: "2026-12-02", records: [...records] })).toBe(a);
    const changed: JourneyRecord[] = records.map((x, i) => (i === 0 ? { ...x, place: "Elsewhere" } : x));
    expect(journeyFingerprintInput({ from: "2026-12-01", to: "2026-12-02", records: changed })).not.toBe(a);
  });

  it("treats positions recorded during a stay as part of the stay, and describes unnamed journeys by position", () => {
    const recs = toJourneyRecords(
      [
        row("visit", "2026-12-01T20:00:00Z", "2026-12-01T23:00:00Z", "Pub"),
        { ...row("track", "2026-12-01T20:03:00Z", null, ""), area_label: null },
        { ...row("track", "2026-12-01T23:03:00Z", null, ""), area_label: null },
      ],
      "2026-12-01",
      "2026-12-01",
    );
    expect(positionsDuringStays(recs).size).toBe(1);
    const t = journeyTimeline(recs);
    expect(t.map((e) => e.type)).toEqual(["stay", "journey"]);
    const text = journeyReportText({
      reason: "x",
      from: "2026-12-01",
      to: "2026-12-01",
      records: recs,
      preparedAt: "2026-12-08T09:00:00Z",
      site: "https://example.test",
    });
    expect(text).toContain("Journey from Pub: 1 position. Position 53.3800, -1.4700.");
    expect(text).toContain("During stay - Position only");
  });
});
