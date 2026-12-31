import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  getAllTags,
  getAllTemplates,
  getWeeklyTagUsage,
} from "../lib/api";
import {
  LocationType,
  MealTemplate,
  SlotType,
  Tag,
  TagCategory,
  WeeklyTagUsage,
} from "../lib/types";
import type { EntryWithDetails } from "./WeeklyView";
import { WeeklyStatsPanel } from "./WeeklyStatsPanel";

vi.mock("../lib/api", () => ({
  getAllTags: vi.fn(),
  getAllTemplates: vi.fn(),
  getWeeklyTagUsage: vi.fn(),
}));

const mockedTags = vi.mocked(getAllTags);
const mockedTemplates = vi.mocked(getAllTemplates);
const mockedTagUsage = vi.mocked(getWeeklyTagUsage);

const TS = "2026-12-28T08:00:00Z";
const WEEK = "2026-53";

function makeTag(overrides: Partial<Tag> = {}): Tag {
  return {
    id: 1,
    name: "pesce",
    display_name: "Pesce",
    category: TagCategory.Ingredient,
    weekly_suggestion: null,
    parent_tag_id: null,
    created_at: TS,
    ...overrides,
  };
}

function makeTemplate(overrides: Partial<MealTemplate> = {}): MealTemplate {
  return {
    id: 10,
    name: "Pesce al forno",
    description: null,
    compatible_slots: [SlotType.Lunch],
    location_type: LocationType.Home,
    weekly_limit: null,
    created_at: TS,
    updated_at: TS,
    ...overrides,
  };
}

function makeItem(opts: {
  optionId: number;
  templateId: number;
  templateName?: string;
  completed?: boolean;
  date?: string;
}): EntryWithDetails {
  return {
    entry: {
      id: opts.optionId * 10,
      meal_option_id: opts.optionId,
      date: opts.date ?? "2026-12-29",
      slot_type: SlotType.Lunch,
      location: LocationType.Home,
      servings: 1,
      notes: null,
      completed: opts.completed ?? false,
      created_at: TS,
      updated_at: TS,
    },
    option: {
      id: opts.optionId,
      template_id: opts.templateId,
      name: `option-${opts.optionId}`,
      description: null,
      nutritional_notes: null,
      created_at: TS,
      updated_at: TS,
    },
    template: makeTemplate({
      id: opts.templateId,
      name: opts.templateName ?? "Pesce al forno",
    }),
  };
}

function usage(tagId: number, count: number): WeeklyTagUsage {
  return { tag_id: tagId, tag_name: `tag-${tagId}`, week: WEEK, usage_count: count };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedTags.mockResolvedValue([]);
  mockedTemplates.mockResolvedValue([]);
  mockedTagUsage.mockResolvedValue(null);
});

describe("WeeklyStatsPanel", () => {
  it("shows planning totals and variety for the week", async () => {
    mockedTags.mockResolvedValue([makeTag({ id: 1 })]);
    mockedTagUsage.mockImplementation(async (id: number) =>
      id === 1 ? usage(1, 1) : null
    );
    const entries = [
      makeItem({ optionId: 7, templateId: 10, completed: true }),
      makeItem({ optionId: 8, templateId: 10 }),
    ];

    render(<WeeklyStatsPanel week={WEEK} entries={entries} />);

    expect(await screen.findByText("2 meals planned")).toBeInTheDocument();
    expect(screen.getByText("1 completed")).toBeInTheDocument();
    expect(screen.getByText("1 still planned")).toBeInTheDocument();
    expect(screen.getByText(/2 distinct meals/)).toBeInTheDocument();
    expect(screen.getByText(/1 ingredient tag/)).toBeInTheDocument();
  });

  it("shows a friendly empty state for a week without meals", async () => {
    render(<WeeklyStatsPanel week={WEEK} entries={[]} />);

    expect(
      await screen.findByText("No meals planned this week yet.")
    ).toBeInTheDocument();
    expect(
      screen.getByText("No limited meals used this week.")
    ).toBeInTheDocument();
  });

  it("lists tag suggestions with over-limit rows first", async () => {
    mockedTags.mockResolvedValue([
      makeTag({ id: 1, name: "pesce", display_name: "Pesce", weekly_suggestion: 2 }),
      makeTag({ id: 2, name: "uova", display_name: "Uova", weekly_suggestion: 1 }),
      makeTag({ id: 3, name: "pasta", display_name: "Pasta", weekly_suggestion: null }),
    ]);
    mockedTagUsage.mockImplementation(async (id: number) => {
      if (id === 1) {
        return usage(1, 1);
      }
      if (id === 2) {
        return usage(2, 2);
      }
      return null;
    });

    render(
      <WeeklyStatsPanel
        week={WEEK}
        entries={[makeItem({ optionId: 7, templateId: 10 })]}
      />
    );

    const section = await screen.findByLabelText("Weekly suggestions");
    const rows = within(section).getAllByRole("listitem");

    // Over-limit (Uova 2/1) sorts before within-limit (Pesce 1/2)…
    expect(rows[0]).toHaveTextContent("Uova");
    expect(rows[0]).toHaveTextContent("2/1");
    expect(rows[1]).toHaveTextContent("Pesce");
    expect(rows[1]).toHaveTextContent("1/2");
    // …and tags without a suggestion (Pasta) are not listed at all.
    expect(rows).toHaveLength(2);
  });

  it("counts template usage against hard weekly limits only", async () => {
    mockedTemplates.mockResolvedValue([
      makeTemplate({ id: 10, name: "Pesce al forno", weekly_limit: 3 }),
      makeTemplate({ id: 11, name: "Minestrone", weekly_limit: null }),
    ]);
    const entries = [
      makeItem({ optionId: 7, templateId: 10, templateName: "Pesce al forno" }),
      makeItem({ optionId: 8, templateId: 10, templateName: "Pesce al forno" }),
      makeItem({ optionId: 9, templateId: 11, templateName: "Minestrone" }),
    ];

    render(<WeeklyStatsPanel week={WEEK} entries={entries} />);

    const section = await screen.findByLabelText("Limit usage");
    const rows = within(section).getAllByRole("listitem");

    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("Pesce al forno");
    expect(rows[0]).toHaveTextContent("2/3");
  });

  it("shows an error state and retries on demand", async () => {
    mockedTags.mockRejectedValue(new Error("db offline"));
    render(
      <WeeklyStatsPanel
        week={WEEK}
        entries={[makeItem({ optionId: 7, templateId: 10 })]}
      />
    );

    expect(
      await screen.findByText("Failed to load the week summary. Please try again.")
    ).toBeInTheDocument();

    mockedTags.mockResolvedValue([makeTag({ id: 1 })]);
    mockedTagUsage.mockResolvedValue(null);
    const user = userEvent.setup();
    await user.click(screen.getByText("Try again"));

    await waitFor(() => {
      expect(screen.getByText("1 meal planned")).toBeInTheDocument();
    });
  });
});