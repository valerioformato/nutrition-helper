import { describe, expect, it } from "vitest";
import {
    formatISOWeekLabel,
    formatISOWeekNumber,
    getCurrentWeek,
    getISOWeekStart,
    getISOWeekString,
    getWeekDates,
    isCurrentISOWeek,
    parseISOWeek,
    shiftISOWeek,
    toDateString,
} from "./utils";

function fmt(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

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


describe("ISO week navigation helpers", () => {
  it("parses week strings and rejects malformed ones", () => {
    expect(parseISOWeek("2026-53")).toEqual({ isoYear: 2026, isoWeek: 53 });
    expect(parseISOWeek("2027-01")).toEqual({ isoYear: 2027, isoWeek: 1 });
    expect(() => parseISOWeek("2026-1")).toThrow(/invalid ISO week/);
    expect(() => parseISOWeek("nonsense")).toThrow(/invalid ISO week/);
  });

  it("computes the Monday of an ISO week (Jan-4 anchor)", () => {
    // 2026: Jan 4 is a Saturday → W01 Monday = 2025-12-29
    expect(fmt(getISOWeekStart("2026-01"))).toBe("2025-12-29");
    // 2026 has 53 weeks: W53 Monday = 2026-12-28 (spans into 2027)
    expect(fmt(getISOWeekStart("2026-53"))).toBe("2026-12-28");
    // 2027: Jan 4 is a Monday → W01 Monday = 2027-01-04
    expect(fmt(getISOWeekStart("2027-01"))).toBe("2027-01-04");
    // 2022: Jan 4 is a Tuesday → W01 Monday = 2022-01-03
    expect(fmt(getISOWeekStart("2022-01"))).toBe("2022-01-03");
  });

  it("round-trips week strings through getISOWeekStart", () => {
    for (const w of ["2020-53", "2021-52", "2022-01", "2026-53", "2027-01", "2026-27"]) {
      expect(getISOWeekString(getISOWeekStart(w))).toBe(w);
    }
  });

  it("lists the seven dates of a week, Mon→Sun", () => {
    const dates = getWeekDates("2026-53");
    expect(dates).toHaveLength(7);
    expect(fmt(dates[0])).toBe("2026-12-28"); // Mon
    expect(fmt(dates[4])).toBe("2027-01-01"); // Fri
    expect(fmt(dates[6])).toBe("2027-01-03"); // Sun
    for (const d of dates.slice(0, 6)) {
      expect(d.getDay()).not.toBe(0); // no Sunday before the final day
    }
    expect(dates[0].getDay()).toBe(1); // Monday
    expect(dates[6].getDay()).toBe(0); // Sunday
  });

  it("shifts weeks across year boundaries", () => {
    expect(shiftISOWeek("2026-53", 1)).toBe("2027-01");
    expect(shiftISOWeek("2027-01", -1)).toBe("2026-53");
    expect(shiftISOWeek("2026-27", 2)).toBe("2026-29");
    expect(shiftISOWeek("2021-01", -1)).toBe("2020-53"); // 2020 has 53 weeks
  });

  it("recognises the current week", () => {
    expect(isCurrentISOWeek(getCurrentWeek())).toBe(true);
    expect(isCurrentISOWeek(shiftISOWeek(getCurrentWeek(), 1))).toBe(false);
  });

  it("formats week labels and numbers", () => {
    expect(formatISOWeekNumber("2026-53")).toBe("Week 53, 2026");
    const label = formatISOWeekLabel("2026-27"); // Jun 29 – Jul 5: spans two months
    expect(label).toContain("–");
    // A week fully inside one month: 2026-52 = Dec 21–27
    expect(formatISOWeekLabel("2026-52")).toBe("Dec 21 – 27, 2026");
    // A week spanning two months: 2026-44 = Oct 26 – Nov 1
    expect(formatISOWeekLabel("2026-44")).toBe("Oct 26 – Nov 1, 2026");
    // A week spanning two years: 2026-53 = Dec 28, 2026 – Jan 3, 2027
    expect(formatISOWeekLabel("2026-53")).toBe("Dec 28, 2026 – Jan 3, 2027");
  });

  it("formats dates as local YYYY-MM-DD (no UTC shift)", () => {
    expect(toDateString(new Date(2026, 11, 28))).toBe("2026-12-28");
    expect(toDateString(new Date(2027, 0, 3))).toBe("2027-01-03");
  });
});
