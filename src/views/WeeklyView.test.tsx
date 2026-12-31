import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";

import {
  getEntriesByDateRange,
  getOptionById,
  getTemplateById,
} from "../lib/api";
import {
  LocationType,
  MealEntry,
  MealOption,
  MealTemplate,
  SlotType,
} from "../lib/types";
import {
  formatISOWeekNumber,
  getCurrentWeek,
  getWeekDates,
  shiftISOWeek,
  toDateString,
} from "../lib/utils";
import { WeeklyView } from "./WeeklyView";

vi.mock("../lib/api", () => ({
  getEntriesByDateRange: vi.fn(),
  getOptionById: vi.fn(),
  getTemplateById: vi.fn(),
}));

const mockedRange = vi.mocked(getEntriesByDateRange);
const mockedOption = vi.mocked(getOptionById);
const mockedTemplate = vi.mocked(getTemplateById);
const mockedInvoke = vi.mocked(invoke);

const TIMESTAMP = "2026-12-28T08:00:00Z";

function makeEntry(overrides: Partial<MealEntry> = {}): MealEntry {
  const tuesday = toDateString(getWeekDates(getCurrentWeek())[1]);
  return {
    id: 42,
    meal_option_id: 7,
    date: tuesday,
    slot_type: SlotType.Lunch,
    location: LocationType.Home,
    servings: 1,
    notes: null,
    completed: true,
    created_at: TIMESTAMP,
    updated_at: TIMESTAMP,
    ...overrides,
  };
}

function makeOption(overrides: Partial<MealOption> = {}): MealOption {
  return {
    id: 7,
    template_id: 3,
    name: "frittata",
    description: null,
    nutritional_notes: null,
    created_at: TIMESTAMP,
    updated_at: TIMESTAMP,
    ...overrides,
  };
}

function makeTemplate(overrides: Partial<MealTemplate> = {}): MealTemplate {
  return {
    id: 3,
    name: "Uova e verdura",
    description: null,
    compatible_slots: [SlotType.Lunch],
    location_type: LocationType.Home,
    weekly_limit: null,
    created_at: TIMESTAMP,
    updated_at: TIMESTAMP,
    ...overrides,
  };
}

function mockWeekWithEntry() {
  mockedRange.mockResolvedValue([makeEntry()]);
  mockedOption.mockResolvedValue(makeOption());
  mockedTemplate.mockResolvedValue(makeTemplate());
}

beforeEach(() => {
  vi.clearAllMocks();
  // Components that call invoke directly (wizard selection modals) get an
  // empty-but-valid payload so they render without hitting error paths.
  mockedInvoke.mockResolvedValue([]);
  mockedRange.mockResolvedValue([]);
  mockedOption.mockResolvedValue(makeOption());
  mockedTemplate.mockResolvedValue(makeTemplate());
});

describe("WeeklyView", () => {
  it("renders the seven day headers of the current ISO week", async () => {
    render(<WeeklyView />);

    for (const day of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) {
      expect(await screen.findByText(day)).toBeInTheDocument();
    }
    // All five slots are listed as row labels.
    for (const slot of [
      "Breakfast",
      "Morning Snack",
      "Lunch",
      "Afternoon Snack",
      "Dinner",
    ]) {
      expect(screen.getByText(slot)).toBeInTheDocument();
    }
  });

  it("renders entries in their day/slot cell with a completion marker", async () => {
    mockWeekWithEntry();
    render(<WeeklyView />);

    const optionName = await screen.findByText(/frittata/);
    expect(optionName.textContent).toContain("✓");
    expect(screen.getByText("Uova e verdura")).toBeInTheDocument();

    // The entry was requested for exactly the current week's Monday→Sunday.
    const dates = getWeekDates(getCurrentWeek());
    expect(mockedRange).toHaveBeenCalledWith(
      toDateString(dates[0]),
      toDateString(dates[6])
    );
  });

  it("opens the meal editor when an entry cell is clicked", async () => {
    mockWeekWithEntry();
    const user = userEvent.setup();
    render(<WeeklyView />);

    const cell = await screen.findByText(/frittata/);
    await user.click(cell);

    expect(await screen.findByText("Edit Meal")).toBeInTheDocument();
    expect(screen.getByText("Portion size (servings)")).toBeInTheDocument();
  });

  it("opens the add-meal wizard for the clicked date and slot", async () => {
    render(<WeeklyView />);
    const user = userEvent.setup();

    const monday = toDateString(getWeekDates(getCurrentWeek())[0]);
    const emptyCell = await screen.findByLabelText(
      `Add meal to Breakfast on ${monday}`
    );
    await user.click(emptyCell);

    expect(
      await screen.findByText("Add Meal to Breakfast")
    ).toBeInTheDocument();
  });

  it("navigates to the next week and offers a way back", async () => {
    render(<WeeklyView />);
    const user = userEvent.setup();

    const current = getCurrentWeek();
    expect(
      screen.getByText(formatISOWeekNumber(current))
    ).toBeInTheDocument();

    await user.click(screen.getByLabelText("Next week"));

    const next = shiftISOWeek(current, 1);
    expect(await screen.findByText(formatISOWeekNumber(next))).toBeInTheDocument();
    const nextDates = getWeekDates(next);
    await waitFor(() => {
      expect(mockedRange).toHaveBeenCalledWith(
        toDateString(nextDates[0]),
        toDateString(nextDates[6])
      );
    });

    // Coming back from a different week shows the shortcut.
    const goBack = screen.getByText("Go to this week");
    await user.click(goBack);
    expect(await screen.findByText(formatISOWeekNumber(current))).toBeInTheDocument();
  });

  it("shows an error state and retries on demand", async () => {
    mockedRange.mockRejectedValue(new Error("db offline"));
    render(<WeeklyView />);

    expect(
      await screen.findByText("Failed to load the week. Please try again.")
    ).toBeInTheDocument();

    // Recover and retry.
    mockWeekWithEntry();
    const user = userEvent.setup();
    await user.click(screen.getByText("Try again"));

    expect(await screen.findByText(/frittata/)).toBeInTheDocument();
  });
});