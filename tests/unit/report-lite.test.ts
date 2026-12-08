import { describe, expect, it } from "vitest";
import {
  hasReason,
  liteFingerprintInput,
  liteRequestSchema,
  londonDayStartMs,
  reportLiteCsv,
  reportLiteText,
  staysForPlace,
  type LitePlace,
  type StayRecord,
} from "@/lib/report-lite";

const stay = (at: string, until: string | null, lat: number, lng: number, extra: Partial<StayRecord> = {}): StayRecord => ({
  observed_at: at,
  observed_until: until,
  public_lat: lat,
  public_lng: lng,
  cell_size_m: 0,
  venue_name: "Example venue",
  area_label: null,
  ...extra,
});

const place = (extra: Partial<LitePlace> = {}): LitePlace => ({
  name: "Example",
  lat: 53.38,
  lng: -1.47,
  radius_m: 500,
  boundary: null,
  from: "2024-09-01",
  to: "2024-09-30",
  ...extra,
});

describe("londonDayStartMs", () => {
  it("is midnight UTC in winter", () => {
    expect(new Date(londonDayStartMs("2024-12-01")).toISOString()).toBe("2024-12-01T00:00:00.000Z");
  });
  it("is 23:00 UTC the day before in summer", () => {
    expect(new Date(londonDayStartMs("2024-07-01")).toISOString()).toBe("2024-06-30T23:00:00.000Z");
  });
});

describe("staysForPlace", () => {
  const all = [
    stay("2024-09-05T10:00:00Z", "2024-09-05T12:00:00Z", 53.381, -1.471), // inside, in dates
    stay("2024-09-06T10:00:00Z", "2024-09-06T11:00:00Z", 53.45, -1.47), // too far
    stay("2024-10-02T10:00:00Z", "2024-10-02T11:00:00Z", 53.38, -1.47), // after the dates
    stay("2024-08-31T22:30:00Z", "2024-08-31T23:30:00Z", 53.38, -1.47), // 23:30 UTC = 00:30 BST on 1 Sep: overlaps
    stay("2024-09-10T10:00:00Z", null, 53.3845, -1.47, { cell_size_m: 1000, venue_name: null, area_label: "Example area" }), // grid square overlapping the circle
  ];
  it("keeps stays inside the area and the UK dates", () => {
    const got = staysForPlace(all, place());
    expect(got.map((s) => s.from)).toEqual(["2024-08-31T22:30:00Z", "2024-09-05T10:00:00Z", "2024-09-10T10:00:00Z"]);
    expect(got[2].place).toBe("Example area");
  });
  it("uses an outline when given", () => {
    const box = {
      type: "Polygon" as const,
      coordinates: [
        [
          [-1.5, 53.3],
          [-1.4, 53.3],
          [-1.4, 53.5],
          [-1.5, 53.5],
          [-1.5, 53.3],
        ] as [number, number][],
      ],
    };
    expect(staysForPlace(all, place({ radius_m: null, boundary: box })).length).toBe(4);
  });
});

describe("the report", () => {
  it("puts the reason, the summary and every stay in", () => {
    const p = place();
    const stays = staysForPlace([stay("2024-09-05T10:00:00Z", "2024-09-05T12:00:00Z", 53.381, -1.471)], p);
    const r = { reason: "My own words.", places: [p], stays: [stays], preparedAt: "2024-10-01T09:00:00Z", site: "https://example.test" };
    const text = reportLiteText(r);
    expect(text).toContain("WHY THIS REPORT IS BEING MADE\nMy own words.");
    expect(text).toContain("1 stay, 2 h in all");
    expect(text).toContain("\f\nAPPENDIX: EVERY STAY");
    expect(text).toContain("not a full record of all movements");
    expect(text).not.toContain("SUBJECT OF THIS REPORT");
    expect(reportLiteCsv(r).split("\r\n")).toHaveLength(2);
  });
  it("puts each place's own words under that place, and needs a reason somewhere", () => {
    const a = place({ name: "First", note: "Words about the first place." });
    const b = place({ name: "Second", note: "Words about the second\nplace." });
    const text = reportLiteText({ reason: "", places: [a, b], stays: [[], []], preparedAt: "2024-10-01T09:00:00Z", site: "https://example.test" });
    expect(text).not.toContain("WHY THIS REPORT IS BEING MADE");
    expect(text).toContain("1. First:");
    expect(text).toContain("Reporter's words about this place: Words about the first place.");
    expect(text).toContain("Reporter's words about this place: Words about the second place.");
    expect(hasReason("", [a])).toBe(true);
    expect(hasReason("", [place()])).toBe(false);
  });
  it("names the subject, the sources and the fingerprint when given", () => {
    const r = {
      reason: "Words here.",
      places: [place()],
      stays: [[]],
      preparedAt: "2024-10-01T09:00:00Z",
      site: "https://example.test",
      fingerprint: "ab12",
      subject: {
        name: "A Person",
        sex: "Male",
        dob: "1980-01-02",
        address: "1 Example Street",
        google_from: "2018-11-21",
        google_to: "2026-11-17",
        followmee_from: "2026-11-17",
      },
    };
    const text = reportLiteText(r);
    expect(text).toContain("SUBJECT OF THIS REPORT\nName: A Person\nSex: Male\nDate of birth: 2 Jan 1980\nHome address: 1 Example Street");
    expect(text).toContain("Google Maps Timeline");
    expect(text).toContain("Report fingerprint (SHA-256): ab12");
    expect(text.indexOf("STEPS TAKEN TO PREVENT MODIFICATION")).toBeLessThan(text.indexOf("APPENDIX"));
  });
  it("fingerprints places and stays, not the words", () => {
    const a = liteFingerprintInput({ places: [place({ note: "one" })], stays: [[]] });
    expect(liteFingerprintInput({ places: [place({ note: "two" })], stays: [[]] })).toBe(a);
    expect(liteFingerprintInput({ places: [place({ to: "2024-09-29" })], stays: [[]] })).not.toBe(a);
  });
  it("allows at most 10 places and needs From before To", () => {
    expect(liteRequestSchema.safeParse({ places: Array(11).fill(place()) }).success).toBe(false);
    expect(liteRequestSchema.safeParse({ places: [place({ from: "2024-10-01", to: "2024-09-01" })] }).success).toBe(false);
    expect(liteRequestSchema.safeParse({ places: [place()] }).success).toBe(true);
  });
});
