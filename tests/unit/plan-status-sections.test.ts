import { describe, expect, it } from "vitest";
import { plansByStatusSection, type PlanStatus } from "@/lib/plans";

const p = (id: string, status: PlanStatus) => ({ id, status });

describe("plansByStatusSection", () => {
  it("puts confirmed first, then planned, changed and drafts, then cancelled, then completed, keeping order", () => {
    const got = plansByStatusSection([
      p("a", "cancelled"),
      p("b", "planned"),
      p("c", "confirmed"),
      p("d", "changed"),
      p("e", "draft"),
      p("f", "confirmed"),
      p("g", "completed"),
    ]);
    expect(got.map((s) => [s.title, s.items.map((x) => x.id).join("")])).toEqual([
      ["Confirmed", "cf"],
      ["Planned", "bde"],
      ["Cancelled", "a"],
      ["Completed", "g"],
    ]);
  });
  it("leaves out empty sections", () => {
    expect(plansByStatusSection([p("a", "planned")]).map((s) => s.key)).toEqual(["planned"]);
  });
});
