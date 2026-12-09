import { describe, expect, it } from "vitest";
import { closeness, docToHtml, linesToBlocks } from "@/lib/report-doc";
import { includedStays, leftOutStays, liteFingerprintInput, reportLiteCsv, reportLiteDoc, reportLiteMapSpec, reportLiteText, type LitePlace, type LiteReport } from "@/lib/report-lite";
import { journeyFingerprintInput, journeyReportText, recordKey, type JourneyRecord } from "@/lib/report-journeys";
import { draftFileText, parseDraftFile, sampleDraft, type ReportDraft } from "@/lib/report-draft";

const place: LitePlace = { name: "Example", lat: 53.38, lng: -1.47, radius_m: 250, boundary: null, from: "2026-11-01", to: "2026-11-30", note: "My words." };
// About 0 m, 70 m and 220 m north of the pin.
const stay = (i: number, dLat: number) => ({
  from: `2026-11-0${i}T19:00:00Z`,
  until: `2026-11-0${i}T21:00:00Z`,
  place: "Example",
  lat: 53.38 + dLat,
  lng: -1.47,
  cell_m: 0,
});
const report = (p: LitePlace = place): LiteReport => ({
  title: "T",
  subtitle: "S",
  reason: "Because.",
  places: [p],
  stays: [[stay(1, 0), stay(2, 0.00063), stay(3, 0.002)]],
  preparedAt: "2026-12-01T12:00:00Z",
  site: "https://x",
});

describe("closeness", () => {
  it("is red under 50 m, amber to 100 m, blue beyond", () => {
    expect([closeness(0), closeness(49.9), closeness(50), closeness(100), closeness(100.1)]).toEqual(["red", "red", "amber", "amber", "blue"]);
  });

  it("colours the summary, the appendix rows and the map dots", () => {
    const doc = reportLiteDoc(report());
    const summary = doc.find((b) => b.t === "table")!;
    expect(summary.t === "table" && summary.rows[0].cells.slice(-3)).toEqual([
      { text: "1", bold: true, tone: "red" },
      { text: "1", bold: true, tone: "amber" },
      { text: "1", bold: true, tone: "blue" },
    ]);
    const appendix = doc.filter((b) => b.t === "table")[1];
    expect(appendix.t === "table" && appendix.rows.map((r) => r.tone)).toEqual(["red", "amber", "blue"]);
    expect(reportLiteMapSpec(report()).dots.map((d) => d.color)).toEqual(["#DC2626", "#F59E0B", "#2563EB"]);
    expect(reportLiteText(report())).toContain("0 m from the pin, under 50 m");
  });

  it("puts the map first when there is one, and the appendix after a page break", () => {
    const doc = reportLiteDoc(report(), "data:image/jpeg;base64,AAAA");
    expect(doc.findIndex((b) => b.t === "image")).toBeLessThan(doc.findIndex((b) => b.t === "h" && b.text === "SUMMARY"));
    expect(doc.findIndex((b) => b.t === "break")).toBeLessThan(doc.findIndex((b) => b.t === "h" && b.text === "APPENDIX: EVERY STAY"));
    expect(docToHtml(doc)).toContain('<img src="data:image/jpeg;base64,AAAA"');
  });
});

describe("leaving stays out", () => {
  const p = { ...place, excluded: [stay(2, 0).from] };
  it("leaves them out of the report but lists them at the end", () => {
    const r = report(p);
    expect(includedStays(r, 0)).toHaveLength(2);
    expect(leftOutStays(r, 0)).toHaveLength(1);
    const text = reportLiteText(r);
    expect(text).toContain("The reporter left out 1 stay");
    expect(text).toContain("LEFT OUT BY THE REPORTER");
    expect(reportLiteCsv(r).split("\r\n").filter((l) => l.endsWith('"Yes"'))).toHaveLength(1);
  });

  it("changes the fingerprint", () => {
    expect(liteFingerprintInput(report(p))).not.toBe(liteFingerprintInput(report()));
  });

  it("does the same for journeys", () => {
    const rec: JourneyRecord = { kind: "visit", at: "2026-12-01T10:00:00Z", until: "2026-12-01T11:00:00Z", place: "Cafe", lat: 53.38, lng: -1.47, cell_m: 0 };
    const base = { reason: "x", from: "2026-12-01", to: "2026-12-01", records: [rec], preparedAt: "2026-12-01T12:00:00Z", site: "https://x" };
    expect(journeyReportText({ ...base, excluded: [recordKey(rec)] })).toContain("The reporter left out 1 record");
    expect(journeyFingerprintInput({ ...base, excluded: [recordKey(rec)] })).not.toBe(journeyFingerprintInput(base));
  });
});

describe("saved reports and samples", () => {
  const draft: ReportDraft = { kind: "stays", title: "T", subtitle: "S", reason: "Mine", places: [{ ...place, excluded: ["2026-11-02T19:00:00Z"] }] };

  it("opens a report file it wrote", () => {
    expect(parseDraftFile(draftFileText(draft))).toEqual(draft);
    expect(() => parseDraftFile("{}")).toThrow("isn't a report file");
    expect(() => parseDraftFile("not json")).toThrow("isn't a report file");
  });

  it("keeps a sample's set-up but not anyone's words", () => {
    const s = sampleDraft(draft);
    expect(s.reason).toBe("");
    expect(s.kind === "stays" && s.places[0].note).toBeUndefined();
    expect(s.kind === "stays" && s.places[0].excluded).toEqual(["2026-11-02T19:00:00Z"]);
  });
});

describe("text lines as blocks", () => {
  it("makes headings and bold labels", () => {
    expect(linesToBlocks(["SUBJECT OF THIS REPORT", "Name: A Person", "", "- Live (today): FollowMee"])).toEqual([
      { t: "h", text: "SUBJECT OF THIS REPORT" },
      { t: "p", runs: ["", { text: "Name:", bold: true }, " A Person"] },
      { t: "p", runs: ["- ", { text: "Live (today):", bold: true }, " FollowMee"] },
    ]);
  });
});
