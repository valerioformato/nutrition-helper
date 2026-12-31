import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  getEntriesByDate,
  getOptionById,
  getTemplateById,
  updateEntry,
} from "../lib/api";
import {
  LocationType,
  MealEntry,
  MealOption,
  MealTemplate,
  SlotType,
} from "../lib/types";
import { toDateString } from "../lib/utils";
import { DailyView } from "./DailyView";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
// Every api function statically imported anywhere in DailyView's render
// tree (editor, wizard modals) must exist in the factory.
vi.mock("../lib/api", () => ({
  getEntriesByDate: vi.fn(),
  getOptionById: vi.fn(),
  getTemplateById: vi.fn(),
  getAllTags: vi.fn(),
  getAllTemplates: vi.fn(),
  getRecentEntries: vi.fn(),
  getWeeklyUsage: vi.fn(),
  createEntry: vi.fn(),
  updateEntry: vi.fn(),
  deleteEntry: vi.fn(),
}));

const mockedRange = vi.mocked(getEntriesByDate);
const mockedOption = vi.mocked(getOptionById);
const mockedTemplate = vi.mocked(getTemplateById);
const mockedUpdateEntry = vi.mocked(updateEntry);

const TS = "2026-12-31T08:00:00Z";
const TODAY = toDateString(new Date());

interface Item {
  entry: MealEntry;
  option: MealOption;
  template: MealTemplate;
}

function makeItem(opts: {
  id: number;
  optionId: number;
  templateId: number;
  slot?: SlotType;
}): Item {
  const entry: MealEntry = {
    id: opts.id,
    meal_option_id: opts.optionId,
    date: TODAY, // DailyView loads today by default
    slot_type: opts.slot ?? SlotType.Lunch,
    location: LocationType.Home,
    servings: 1,
    notes: null,
    completed: false,
    created_at: TS,
    updated_at: TS,
  };
  const option: MealOption = {
    id: opts.optionId,
    template_id: opts.templateId,
    name: `option-${opts.optionId}`,
    description: null,
    nutritional_notes: null,
    created_at: TS,
    updated_at: TS,
  };
  const template: MealTemplate = {
    id: opts.templateId,
    name: `template-${opts.templateId}`,
    description: null,
    compatible_slots: [entry.slot_type],
    location_type: LocationType.Home,
    weekly_limit: null,
    created_at: TS,
    updated_at: TS,
  };
  return { entry, option, template };
}

/** Resolve option/template lookups per id from the given items. */
function mockDetails(items: Item[]) {
  mockedOption.mockImplementation(async (id: number) =>
    items.find((i) => i.option.id === id)?.option ?? null
  );
  mockedTemplate.mockImplementation(async (id: number) =>
    items.find((i) => i.template.id === id)?.template ?? null
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedRange.mockResolvedValue([]);
  mockedOption.mockResolvedValue(null);
  mockedTemplate.mockResolvedValue(null);
});

describe("DailyView", () => {
  it("shows every meal when a slot holds several entries", async () => {
    // The regression: Map<SlotType, EntryWithDetails> was last-wins, so the
    // second lunch silently replaced the first one on screen.
    const items = [
      makeItem({ id: 1, optionId: 7, templateId: 3 }),
      makeItem({ id: 2, optionId: 9, templateId: 4 }),
    ];
    mockedRange.mockResolvedValue(items.map((i) => i.entry));
    mockDetails(items);
    render(<DailyView />);

    expect(await screen.findByText("option-7")).toBeInTheDocument();
    expect(screen.getByText("option-9")).toBeInTheDocument();
  });

  it("opens the editor for the clicked entry when a slot holds several", async () => {
    const user = userEvent.setup();
    const items = [
      makeItem({ id: 1, optionId: 7, templateId: 3 }),
      makeItem({ id: 2, optionId: 9, templateId: 4 }),
    ];
    mockedRange.mockResolvedValue(items.map((i) => i.entry));
    mockDetails(items);
    render(<DailyView />);

    await user.click(await screen.findByText("option-9"));

    expect(await screen.findByText("Edit Meal")).toBeInTheDocument();
    // The editor identifies the clicked entry (option · slot · date).
    expect(screen.getByText(/option-9 · Lunch ·/)).toBeInTheDocument();
  });

  it("offers Add Meal on every empty slot", async () => {
    mockedRange.mockResolvedValue([]);
    render(<DailyView />);

    const addButtons = await screen.findAllByText("+ Add Meal");
    expect(addButtons).toHaveLength(5);
  });

  it("fails the whole load when an entry's details cannot be loaded", async () => {
    // Same decision as the weekly grid: a missing option/template must not
    // silently hide an existing meal.
    const items = [makeItem({ id: 1, optionId: 7, templateId: 3 })];
    mockedRange.mockResolvedValue(items.map((i) => i.entry));
    mockedOption.mockResolvedValue(null);
    render(<DailyView />);

    expect(
      await screen.findByText("Failed to load meals. Please try again.")
    ).toBeInTheDocument();
    expect(screen.queryByText("option-7")).not.toBeInTheDocument();
  });

  it("drops a stale load from a slower earlier day", async () => {
    // Navigate to the next day while today's fetch is still pending: the
    // late response must not paint yesterday's… er, today's meals under
    // tomorrow's header.
    const item = makeItem({ id: 1, optionId: 7, templateId: 3 });
    let resolveToday!: (entries: MealEntry[]) => void;
    mockedRange.mockImplementation((date: string) => {
      if (date === TODAY) {
        return new Promise<MealEntry[]>((resolve) => {
          resolveToday = resolve;
        });
      }
      return Promise.resolve([]);
    });
    mockDetails([item]);

    render(<DailyView />);
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Next day"));

    // Tomorrow's (empty) load lands first…
    await waitFor(() => {
      expect(mockedRange).toHaveBeenCalledTimes(2);
    });
    // …then today's late response arrives.
    act(() => {
      resolveToday([item.entry]);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(screen.queryByText("option-7")).not.toBeInTheDocument();
  });

  it("drops a late editor reload triggered after the user changed day", async () => {
    // Edge case from the Copilot agent review: an editor save is still in
    // flight when the user closes the editor and navigates to another day;
    // the save's onSuccess must not reload the old day under the new header.
    const item = makeItem({ id: 1, optionId: 7, templateId: 3 });
    mockedRange.mockImplementation((date: string) =>
      Promise.resolve(date === TODAY ? [item.entry] : [])
    );
    mockDetails([item]);
    let resolveSave!: (value: MealEntry) => void;
    mockedUpdateEntry.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSave = resolve;
        }) as unknown as Promise<MealEntry>
    );

    render(<DailyView />);
    const user = userEvent.setup();
    await user.click(await screen.findByText("option-7")); // open the editor
    await user.click(screen.getByRole("button", { name: "Save" })); // start the save

    // Close the editor while the save is still running…
    await user.keyboard("{Escape}");
    // …and navigate to the next day.
    await user.click(screen.getByLabelText("Next day"));
    await waitFor(() => {
      expect(mockedRange).toHaveBeenCalledTimes(2);
    });

    // The save resolves late; its onSuccess must not paint the old day…
    act(() => {
      resolveSave(item.entry);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(screen.queryByText("option-7")).not.toBeInTheDocument();
    // …and must not strand the view in a loading state either: the new
    // (empty) day's slots are still on screen.
    expect(screen.getAllByText("+ Add Meal")).toHaveLength(5);
  });
});