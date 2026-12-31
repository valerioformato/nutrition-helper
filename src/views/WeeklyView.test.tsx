import { render, screen, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";

import { MealSelectionModal } from "../components/meals/MealSelectionModal";
import {
  getAllTags,
  getAllTemplates,
  getEntriesByDateRange,
  getOptionById,
  getOptionsByTemplateWithTags,
  getRecentEntries,
  getTemplateById,
  getWeeklyUsage,
  updateEntry,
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
  getAllTags: vi.fn(),
  getAllTemplates: vi.fn(),
  getOptionsByTemplateWithTags: vi.fn(),
  getRecentEntries: vi.fn(),
  getWeeklyUsage: vi.fn(),
  createEntry: vi.fn(),
  updateEntry: vi.fn(),
}));

const mockedRange = vi.mocked(getEntriesByDateRange);
const mockedOption = vi.mocked(getOptionById);
const mockedTemplate = vi.mocked(getTemplateById);
const mockedInvoke = vi.mocked(invoke);
const mockedAllTags = vi.mocked(getAllTags);
const mockedAllTemplates = vi.mocked(getAllTemplates);
const mockedOptionsWithTags = vi.mocked(getOptionsByTemplateWithTags);
const mockedRecentEntries = vi.mocked(getRecentEntries);
const mockedWeeklyUsage = vi.mocked(getWeeklyUsage);
const mockedUpdateEntry = vi.mocked(updateEntry);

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
  mockedAllTags.mockResolvedValue([]);
  mockedAllTemplates.mockResolvedValue([]);
  mockedOptionsWithTags.mockResolvedValue([]);
  mockedRecentEntries.mockResolvedValue([]);
  mockedWeeklyUsage.mockResolvedValue(null);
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

  it("disables the copy control while the new week is loading", async () => {
    mockWeekWithEntry();
    render(<WeeklyView />);
    const user = userEvent.setup();

    // The first week has one meal, so the copy control is enabled.
    await screen.findByText(/frittata/);
    const copyButton = screen.getByText("📋 Copy to next week");
    await waitFor(() => expect(copyButton).toBeEnabled());

    // Navigate, keeping the new week's fetch pending: until it resolves, the
    // previous week's entries must not be copyable (write-safety), and the
    // stale entries must not linger in the grid under the new week's header.
    mockedRange.mockReturnValue(new Promise(() => {}));
    await user.click(screen.getByLabelText("Next week"));

    await waitFor(() => {
      expect(screen.getByText("📋 Copy to next week")).toBeDisabled();
    });
    expect(screen.queryByText(/frittata/)).not.toBeInTheDocument();
  });

  it("drops a late editor reload from a superseded week", async () => {
    // Week A's range always resolves with the entry; any other range is
    // empty — so a late reload of week A would resurrect "frittata".
    const weekA = getCurrentWeek();
    const aDates = getWeekDates(weekA);
    mockedRange.mockImplementation(async (start: string) =>
      start === toDateString(aDates[0]) ? [makeEntry()] : []
    );
    mockedOption.mockResolvedValue(makeOption());
    mockedTemplate.mockResolvedValue(makeTemplate());

    let resolveUpdate!: (entry: MealEntry) => void;
    mockedUpdateEntry.mockReturnValue(
      new Promise<MealEntry>((resolve) => {
        resolveUpdate = resolve;
      })
    );

    render(<WeeklyView />);
    const user = userEvent.setup();

    // Open week A's meal editor and leave the save pending.
    await screen.findByText(/frittata/);
    await user.click(screen.getByText(/frittata/));
    await user.click(await screen.findByRole("button", { name: "Save" }));

    // Escape closes the editor; navigate to the next week before the save
    // resolves.
    await user.keyboard("{Escape}");
    await user.click(screen.getByLabelText("Next week"));

    // Week B is shown, empty.
    await waitFor(() => {
      expect(screen.queryByText(/frittata/)).not.toBeInTheDocument();
    });
    const callsAfterNav = mockedRange.mock.calls.length;

    // The late save resolves: the old week's onSuccess → loadEntries must
    // not resurrect week A's entries under week B's header — it shouldn't
    // even issue a fetch for the superseded week.
    act(() => {
      resolveUpdate(makeEntry());
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(mockedRange).toHaveBeenCalledTimes(callsAfterNav);
    expect(screen.queryByText(/frittata/)).not.toBeInTheDocument();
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

  it("fails the whole week when an entry's details cannot be loaded", async () => {
    // Copilot review: a rejected lookup must NOT render the cell as an empty
    // "Add meal" slot — that would silently hide an existing meal.
    mockedRange.mockResolvedValue([makeEntry()]);
    mockedOption.mockRejectedValue(new Error("lookup failed"));
    render(<WeeklyView />);

    expect(
      await screen.findByText("Failed to load the week. Please try again.")
    ).toBeInTheDocument();
    expect(screen.queryByText(/frittata/)).not.toBeInTheDocument();
  });

  it("drops a stale week response that lands after a newer one", async () => {
    // Copilot review: rapid navigation can leave an older request in flight;
    // if it resolves last it must not overwrite the newer week's state.
    const current = getCurrentWeek();
    const next = shiftISOWeek(current, 1);
    const tueCurrent = toDateString(getWeekDates(current)[1]);
    const tueNext = toDateString(getWeekDates(next)[1]);

    let resolveSlow!: (value: MealEntry[]) => void;
    const slowPromise = new Promise<MealEntry[]>((resolve) => {
      resolveSlow = resolve;
    });

    mockedRange
      .mockReturnValueOnce(slowPromise) // load #1 (current week) — slow
      .mockResolvedValueOnce([
        makeEntry({ date: tueNext, meal_option_id: 7 }), // load #2 — fast
      ]);

    const user = userEvent.setup();
    render(<WeeklyView />);

    // Navigate while the first week is still loading.
    await user.click(screen.getByLabelText("Next week"));

    // The newer week's entries render…
    expect(await screen.findByText(/frittata/)).toBeInTheDocument();

    // …then the stale first-week response lands and must be ignored.
    await act(async () => {
      resolveSlow([makeEntry({ date: tueCurrent })]);
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(screen.getByText(/frittata/)).toBeInTheDocument();
    expect(
      screen.queryByText("Failed to load the week. Please try again.")
    ).not.toBeInTheDocument();
  });

  it("labels filled cells with option, slot and date for screen readers", async () => {
    // Copilot review: filled-cell buttons must be distinguishable by day,
    // like the empty cells' aria-labels.
    mockWeekWithEntry();
    render(<WeeklyView />);

    const tuesday = toDateString(getWeekDates(getCurrentWeek())[1]);
    expect(
      await screen.findByLabelText(
        `frittata (Uova e verdura), Lunch on ${tuesday} (completed)`
      )
    ).toBeInTheDocument();
  });

  it("renders the week summary panel below the grid", async () => {
    mockWeekWithEntry();
    render(<WeeklyView />);

    expect(await screen.findByText("Week Summary")).toBeInTheDocument();
    expect(screen.getByText("1 meal planned")).toBeInTheDocument();
    expect(
      screen.getByText("No limited meals used this week.")
    ).toBeInTheDocument();
  });

  it("renders the charts section below the week summary", async () => {
    mockWeekWithEntry();
    render(<WeeklyView />);

    expect(await screen.findByText("Charts")).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: /Meals per day/ })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: /Location distribution/ })
    ).toBeInTheDocument();
  });

  it("renders multiple entries in the same date/slot cell", async () => {
    // Copilot review (round 2): the DB allows several entries per date/slot;
    // a per-cell Map would silently hide every but the last one.
    const tuesday = toDateString(getWeekDates(getCurrentWeek())[1]);
    mockedRange.mockResolvedValue([
      makeEntry({ id: 1, date: tuesday, meal_option_id: 7 }),
      makeEntry({
        id: 2,
        date: tuesday,
        meal_option_id: 8,
        completed: false,
      }),
    ]);
    mockedOption.mockImplementation(async (id: number) =>
      id === 7
        ? makeOption()
        : makeOption({ id: 8, name: "insalata", template_id: 3 })
    );
    mockedTemplate.mockResolvedValue(makeTemplate());

    render(<WeeklyView />);

    // Both meals are visible…
    expect(await screen.findByText(/frittata/)).toBeInTheDocument();
    expect(screen.getByText(/insalata/)).toBeInTheDocument();

    // …and each opens its own editor.
    const user = userEvent.setup();
    await user.click(screen.getByText(/insalata/));
    expect(await screen.findByText("Edit Meal")).toBeInTheDocument();
  });
});

describe("MealSelectionModal weekly-usage week scoping", () => {
  it("scopes usage lookups to the provided week", async () => {
    // Copilot review: planning a different week must check limits against
    // THAT week, not the current one.
    mockedAllTemplates.mockResolvedValue([makeTemplate()]);
    mockedInvoke.mockImplementation(async (command: string) => {
      if (command === "get_options_by_template_with_tags") {
        return [{ ...makeOption(), tags: [] }];
      }
      return [];
    });

    render(
      <MealSelectionModal
        isOpen={true}
        onClose={() => {}}
        slotType={SlotType.Dinner}
        slotName="Dinner"
        week="2027-01"
        onSelectTemplate={() => {}}
      />
    );

    await waitFor(() => {
      expect(mockedWeeklyUsage).toHaveBeenCalled();
    });
    for (const call of mockedWeeklyUsage.mock.calls) {
      expect(call[1]).toBe("2027-01");
    }
  });

  it("falls back to the current week when none is provided", async () => {
    mockedAllTemplates.mockResolvedValue([makeTemplate()]);
    mockedInvoke.mockImplementation(async (command: string) => {
      if (command === "get_options_by_template_with_tags") {
        return [{ ...makeOption(), tags: [] }];
      }
      return [];
    });

    render(
      <MealSelectionModal
        isOpen={true}
        onClose={() => {}}
        slotType={SlotType.Dinner}
        slotName="Dinner"
        onSelectTemplate={() => {}}
      />
    );

    await waitFor(() => {
      expect(mockedWeeklyUsage).toHaveBeenCalled();
    });
    for (const call of mockedWeeklyUsage.mock.calls) {
      expect(call[1]).toBe(getCurrentWeek());
    }
  });
});