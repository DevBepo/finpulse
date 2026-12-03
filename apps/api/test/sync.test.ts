import { expect, it } from "vitest";
import { syncWindowStart } from "../src/domain/sync.js";

it("uses 90 days initially and a 15 day overlap after a success", () => {
  expect(
    syncWindowStart(new Date("2026-12-01T12:00:00Z"), null).toISOString(),
  ).toBe("2026-09-02T12:00:00.000Z");
  expect(
    syncWindowStart(
      new Date("2026-12-01T12:00:00Z"),
      new Date("2026-11-30T12:00:00Z"),
    ).toISOString(),
  ).toBe("2026-11-15T12:00:00.000Z");
});
