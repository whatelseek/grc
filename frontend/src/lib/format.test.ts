import { describe, expect, it } from "vitest";
import { criticality, hours, systems } from "./format";

/** Smoke test — proves the Vitest path. Put Phase 0 behavioural tests under src/ as *.test.ts(x). */
describe("format smoke", () => {
  it("formats hours across the questionnaire scale", () => {
    expect(hours(null)).toBe("—");
    expect(hours(2)).toBe("2 ч");
    expect(hours(48)).toBe("2 сут");
  });

  it("formats criticality and plural systems labels", () => {
    expect(criticality(0.75)).toBe("75%");
    expect(systems(1)).toBe("система");
    expect(systems(2)).toBe("системы");
    expect(systems(5)).toBe("систем");
  });
});
