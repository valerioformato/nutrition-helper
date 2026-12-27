import { describe, expect, it } from "vitest";
import { getISOWeekString } from "./utils";

describe("getISOWeekString", () => {
  it("formats mid-year dates with Monday-based weeks", () => {
    // Nov 4-10, 2024 = ISO week 2024-W45 (Mon..Sun)
    expect(getISOWeekString(new Date(2024, 10, 4))).toBe("2024-45"); // Mon
    expect(getISOWeekString(new Date(2024, 10, 6))).toBe("2024-45"); // Wed
    expect(getISOWeekString(new Date(2024, 10, 10))).toBe("2024-45"); // Sun
    expect(getISOWeekString(new Date(2024, 10, 11))).toBe("2024-46"); // next Mon
  });

  it("handles year boundaries (ISO week may belong to a different calendar year)", () => {
    // 2026 has 53 ISO weeks (Jan 1, 2026 was a Thursday):
    // Jan 1-3, 2027 still belong to ISO week 2026-W53.
    expect(getISOWeekString(new Date(2027, 0, 1))).toBe("2026-53"); // Fri
    expect(getISOWeekString(new Date(2027, 0, 3))).toBe("2026-53"); // Sun
    expect(getISOWeekString(new Date(2027, 0, 4))).toBe("2027-01"); // Mon → new week

    expect(getISOWeekString(new Date(2022, 0, 2))).toBe("2021-52"); // Sun of 2021-W52
    expect(getISOWeekString(new Date(2021, 0, 1))).toBe("2020-53"); // Fri of 2020-W53
    expect(getISOWeekString(new Date(2023, 0, 1))).toBe("2022-52"); // Sun of 2022-W52
  });

  it("zero-pads single-digit weeks", () => {
    expect(getISOWeekString(new Date(2025, 0, 6))).toBe("2025-02"); // Mon Jan 6 2025
    expect(getISOWeekString(new Date(2025, 0, 5))).toBe("2025-01"); // Sun Jan 5 2025
  });
});