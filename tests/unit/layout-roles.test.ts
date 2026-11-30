import { describe, expect, it } from "vitest";
import { layoutRoles } from "@/modules/facilities/layout-roles";

const r = (id: string, units: string[], facilityCategory = "indoor_football") => ({ id, units, facilityCategory });

describe("layoutRoles", () => {
  it("3-pitch dome: pitches + full dome", () => {
    const m = layoutRoles([r("P1", ["IN-1"]), r("P2", ["IN-2"]), r("P3", ["IN-3"]), r("FD", ["IN-1", "IN-2", "IN-3"]), r("O1", ["OUT-1"], "outdoor_football")]);
    expect(m.get("P1")!.role).toBe("pitch");
    expect(m.get("FD")!.role).toBe("fullDome");
    expect(m.get("O1")!.role).toBe("other");
  });
  it("9-pitch dome: minis belong to their pitch", () => {
    const minis = [1, 2, 3].flatMap((n) => ["A", "B", "C"].map((x) => r(`M${n}${x}`, [`IN-${n}${x}`])));
    const pitches = [1, 2, 3].map((n) => r(`P${n}`, [`IN-${n}`, `IN-${n}A`, `IN-${n}B`, `IN-${n}C`]));
    const fd = r("FD", pitches.flatMap((p) => p.units));
    const m = layoutRoles([...minis, ...pitches, fd]);
    expect(m.get("M2B")).toEqual({ role: "mini", parentId: "P2" });
    expect(m.get("P3")!.role).toBe("pitch");
    expect(m.get("FD")!.role).toBe("fullDome");
  });
});
