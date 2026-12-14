import { describe, expect, it } from "vitest";

import { RTO_SCALE_HOURS, currentMissing, recoveryGap, toHours } from "./recovery";

describe("recovery display mapping", () => {
  it("maps scale labels the same way as the backend", () => {
    expect(toHours(null, RTO_SCALE_HOURS)).toEqual({ hours: null, beyond: false });
    expect(toHours("  ", RTO_SCALE_HOURS)).toEqual({ hours: null, beyond: false });
    expect(toHours("не из списка", RTO_SCALE_HOURS)).toEqual({ hours: null, beyond: false });
    expect(toHours("1 час", RTO_SCALE_HOURS)).toEqual({ hours: 1, beyond: false });
    expect(toHours("более 7 суток", RTO_SCALE_HOURS)).toEqual({ hours: null, beyond: true });
  });

  it("leaves the gap unknown until both sides exist", () => {
    expect(recoveryGap(null, 24, false)).toBeNull();
    expect(recoveryGap(4, null, false)).toBeNull();
    expect(currentMissing(4, null, false)).toBe(true);
    expect(currentMissing(null, null, false)).toBe(false);
    expect(currentMissing(4, null, true)).toBe(false);
  });

  it("reports how far current capability sits past the calculated objective", () => {
    expect(recoveryGap(4, 24, false)).toBe(20);
    expect(recoveryGap(24, 4, false)).toBe(-20);
    expect(recoveryGap(24, null, true)).toBe(144);
    expect(recoveryGap(168, null, true)).toBe(168);
  });
});