import { describe, expect, it } from "vitest";
import { titleFileName } from "@/lib/file-name";
import { reportLiteText, titleLines } from "@/lib/report-lite";

describe("report titles", () => {
  it("puts the title in capitals, then the subtitle, then the kind of report", () => {
    expect(titleLines({ title: "Stays near the school", subtitle: "For the head teacher" }, "Report of recorded stays")).toEqual([
      "STAYS NEAR THE SCHOOL",
      "For the head teacher",
      "Report of recorded stays",
    ]);
    expect(titleLines({}, "Report of recorded stays")).toEqual(["REPORT OF RECORDED STAYS"]);
  });

  it("starts the report with the title", () => {
    const text = reportLiteText({ title: "My title", subtitle: "My subtitle", reason: "", places: [], stays: [], preparedAt: new Date().toISOString(), site: "https://x" });
    expect(text.split("\n").slice(0, 3)).toEqual(["MY TITLE", "My subtitle", "Report of recorded stays"]);
  });

  it("names the file after the title as typed, without characters files can't have", () => {
    expect(titleFileName("Stays near the school", "pdf")).toBe("Stays near the school.pdf");
    expect(titleFileName('Week 1: "Nov" / Dec?', "pdf")).toBe("Week 1 Nov Dec.pdf");
    expect(titleFileName("  ...  ", "csv")).toBe("report.csv");
  });
});
