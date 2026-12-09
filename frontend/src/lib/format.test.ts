import { describe, expect, it } from "vitest";

/** Deliberate CI red-path proof for GRC-22 — remove after the red run. */
describe("deliberate fail", () => {
  it("fails so the frontend job turns red", () => {
    expect(1).toBe(2);
  });
});
