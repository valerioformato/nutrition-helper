import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  LocationType,
  MealEntry,
  MealTemplate,
  SlotType,
} from "../lib/types";
import { WeeklyCharts } from "./WeeklyCharts";
import type { EntryWithDetails } from "./WeeklyView";

const TS = "2026-12-28T08:00:00Z";
const WEEK = "2026-53"; // Mon 2026-12-28 … Sun 2027-01-03

function makeItem(opts: {
  entryId: number;
  date: string;
  location?: LocationType;
}): EntryWithDetails {
  const entry: MealEntry = {
    id: opts.entryId,
    meal_option_id: 7,
    date: opts.date,
    slot_type: SlotType.Lunch,
    location: opts.location ?? LocationType.Home,
    servings: 1,
    notes: null,
    completed: false,
    created_at: TS,
    updated_at: TS,
  };
  const template: MealTemplate = {
    id: 3,
    name: "template",
    description: null,
    compatible_slots: [entry.slot_type],
    location_type: LocationType.Home,
    weekly_limit: null,
    created_at: TS,
    updated_at: TS,
  };
  return {
    entry,
    option: {
      id: 7,
      template_id: 3,
      name: "frittata",
      description: null,
      nutritional_notes: null,
      created_at: TS,
      updated_at: TS,
    },
    template,
  };
}

describe("WeeklyCharts", () => {
  it("shows an empty state for a week without meals", () => {
    render(<WeeklyCharts week={WEEK} entries={[]} />);

    expect(
      screen.getByText(
        "No meals planned this week — charts appear once you add meals."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText("Meals per day")).not.toBeInTheDocument();
  });

  it("counts meals per weekday and scales the bars to the busiest day", () => {
    const entries = [
      makeItem({ entryId: 1, date: "2026-12-28" }), // Mon
      makeItem({ entryId: 2, date: "2026-12-28" }), // Mon
      makeItem({ entryId: 3, date: "2026-12-30" }), // Wed
    ];
    render(<WeeklyCharts week={WEEK} entries={entries} />);

    const chart = screen.getByRole("img", { name: /Meals per day/ });
    expect(chart).toHaveAttribute(
      "aria-label",
      "Meals per day: Mon 2, Tue 0, Wed 1, Thu 0, Fri 0, Sat 0, Sun 0"
    );

    // Visible count labels.
    expect(within(chart).getByText("2")).toBeInTheDocument();
    expect(within(chart).getByText("1")).toBeInTheDocument();

    // Bar heights are relative to the busiest day (Mon = 2 meals = 100%).
    const heights = Array.from(chart.querySelectorAll("div[style]")).map(
      (el) => (el as HTMLElement).style.height
    );
    expect(heights).toEqual(["100%", "0%", "50%", "0%", "0%", "0%", "0%"]);
  });

  it("distributes meals across locations with percentages", () => {
    const entries = [
      makeItem({ entryId: 1, date: "2026-12-28", location: LocationType.Home }),
      makeItem({ entryId: 2, date: "2026-12-29", location: LocationType.Home }),
      makeItem({
        entryId: 3,
        date: "2026-12-30",
        location: LocationType.Restaurant,
      }),
    ];
    render(<WeeklyCharts week={WEEK} entries={entries} />);

    const chart = screen.getByRole("img", {
      name: /Location distribution/,
    });
    expect(chart).toHaveAttribute(
      "aria-label",
      "Location distribution: Home 2 (67%), Office 0 (0%), Restaurant 1 (33%), Any 0 (0%)"
    );

    // Row labels + counts are visible text, not color-only.
    expect(within(chart).getByText("Home")).toBeInTheDocument();
    expect(within(chart).getByText("2 (67%)")).toBeInTheDocument();
    expect(within(chart).getByText("1 (33%)")).toBeInTheDocument();

    // Fill widths mirror the percentages.
    const widths = Array.from(chart.querySelectorAll("div[style]")).map(
      (el) => (el as HTMLElement).style.width
    );
    expect(widths).toEqual(["67%", "0%", "33%", "0%"]);
  });

  it("renders both charts with headings", () => {
    render(
      <WeeklyCharts
        week={WEEK}
        entries={[makeItem({ entryId: 1, date: "2026-12-28" })]}
      />
    );

    expect(screen.getByText("Charts")).toBeInTheDocument();
    expect(screen.getByText("Meals per day")).toBeInTheDocument();
    expect(screen.getByText("Location distribution")).toBeInTheDocument();
  });
});