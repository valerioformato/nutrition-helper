import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  getAllTags,
  getAllTemplates,
  getOptionsByTemplateWithTags,
} from "../lib/api";
import {
  LocationType,
  MealOptionWithTags,
  MealTemplate,
  SlotType,
  Tag,
  TagCategory,
} from "../lib/types";
import type { EntryWithDetails } from "./WeeklyView";
import { WeeklyStatsPanel } from "./WeeklyStatsPanel";

vi.mock("../lib/api", () => ({
  getAllTags: vi.fn(),
  getAllTemplates: vi.fn(),
  getOptionsByTemplateWithTags: vi.fn(),
}));

const mockedTags = vi.mocked(getAllTags);
const mockedTemplates = vi.mocked(getAllTemplates);
const mockedOptionsWithTags = vi.mocked(getOptionsByTemplateWithTags);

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

function optWithTags(
  id: number,
  templateId: number,
  tags: number[]
): MealOptionWithTags {
  return {
    id,
    template_id: templateId,
    name: `option-${id}`,
    description: null,
    nutritional_notes: null,
    created_at: TS,
    updated_at: TS,
    tags,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedTags.mockResolvedValue([]);
  mockedTemplates.mockResolvedValue([]);
  mockedOptionsWithTags.mockResolvedValue([]);
});

describe("WeeklyStatsPanel", () => {
  it("shows planning totals and variety for the week", async () => {
    mockedTags.mockResolvedValue([makeTag({ id: 1 })]);
    mockedOptionsWithTags.mockResolvedValue([
      optWithTags(7, 10, [1]),
      optWithTags(8, 10, []),
    ]);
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

  it("counts only ingredient-category tags in the variety metric", async () => {
    mockedTags.mockResolvedValue([
      makeTag({ id: 1, name: "pesce", display_name: "Pesce" }),
      makeTag({
        id: 2,
        name: "vegetariano",
        display_name: "Vegetariano",
        category: TagCategory.Dietary,
      }),
    ]);
    mockedOptionsWithTags.mockResolvedValue([optWithTags(7, 10, [1, 2])]);

    render(
      <WeeklyStatsPanel
        week={WEEK}
        entries={[makeItem({ optionId: 7, templateId: 10 })]}
      />
    );

    // One ingredient + one dietary tag used, but only the ingredient counts.
    expect(await screen.findByText(/1 ingredient tag/)).toBeInTheDocument();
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

  it("lists tag suggestions from planned meals, over-limit rows first", async () => {
    mockedTags.mockResolvedValue([
      makeTag({ id: 1, name: "pesce", display_name: "Pesce", weekly_suggestion: 2 }),
      makeTag({ id: 2, name: "uova", display_name: "Uova", weekly_suggestion: 1 }),
      makeTag({ id: 3, name: "pasta", display_name: "Pasta", weekly_suggestion: null }),
    ]);
    mockedOptionsWithTags.mockResolvedValue([
      optWithTags(7, 10, [1]),
      optWithTags(8, 10, [2]),
    ]);
    // Planned (not yet completed) meals must count toward the suggestions:
    // one pesce meal, two uova meals.
    const entries = [
      makeItem({ optionId: 7, templateId: 10 }),
      makeItem({ optionId: 8, templateId: 10 }),
      makeItem({ optionId: 8, templateId: 10, date: "2026-12-30" }),
    ];

    render(<WeeklyStatsPanel week={WEEK} entries={entries} />);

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

  it("counts meals toward ancestor tags (pasta_integrale -> pasta)", async () => {
    // DEVELOPMENT_PLAN.md: a meal tagged pasta_integrale counts toward
    // "Pasta" as well as toward "Pasta Integrale".
    mockedTags.mockResolvedValue([
      makeTag({ id: 1, name: "pasta", display_name: "Pasta", weekly_suggestion: 3 }),
      makeTag({
        id: 2,
        name: "pasta_integrale",
        display_name: "Pasta Integrale",
        weekly_suggestion: 2,
        parent_tag_id: 1,
      }),
    ]);
    mockedOptionsWithTags.mockResolvedValue([optWithTags(7, 10, [2])]);

    render(
      <WeeklyStatsPanel
        week={WEEK}
        entries={[makeItem({ optionId: 7, templateId: 10 })]}
      />
    );

    const section = await screen.findByLabelText("Weekly suggestions");
    const rows = within(section).getAllByRole("listitem");

    expect(rows).toHaveLength(2);
    // Both statuses are "under" with equal usage, so rows sort by name.
    expect(rows[0]).toHaveTextContent("Pasta");
    expect(rows[0]).toHaveTextContent("1/3");
    expect(rows[1]).toHaveTextContent("Pasta Integrale");
    expect(rows[1]).toHaveTextContent("1/2");
  });

  it("does not double-count when both parent and child tags are assigned", async () => {
    mockedTags.mockResolvedValue([
      makeTag({ id: 1, name: "pasta", display_name: "Pasta", weekly_suggestion: 3 }),
      makeTag({
        id: 2,
        name: "pasta_integrale",
        display_name: "Pasta Integrale",
        weekly_suggestion: 2,
        parent_tag_id: 1,
      }),
    ]);
    // One entry explicitly tagged with BOTH parent and child.
    mockedOptionsWithTags.mockResolvedValue([optWithTags(7, 10, [1, 2])]);

    render(
      <WeeklyStatsPanel
        week={WEEK}
        entries={[makeItem({ optionId: 7, templateId: 10 })]}
      />
    );

    const section = await screen.findByLabelText("Weekly suggestions");
    const rows = within(section).getAllByRole("listitem");

    expect(rows[0]).toHaveTextContent("Pasta");
    expect(rows[0]).toHaveTextContent("1/3"); // not 2/3
    expect(rows[1]).toHaveTextContent("Pasta Integrale");
    expect(rows[1]).toHaveTextContent("1/2");
  });

  it("renders separate rows for same-named templates with different ids", async () => {
    // Template names are not unique; rows must be keyed by id so React
    // reconciles them separately.
    mockedTemplates.mockResolvedValue([
      makeTemplate({ id: 10, name: "Special", weekly_limit: 3 }),
      makeTemplate({ id: 11, name: "Special", weekly_limit: 1 }),
    ]);
    const entries = [
      makeItem({ optionId: 7, templateId: 10, templateName: "Special" }),
      makeItem({ optionId: 8, templateId: 11, templateName: "Special" }),
    ];

    render(<WeeklyStatsPanel week={WEEK} entries={entries} />);

    const section = await screen.findByLabelText("Limit usage");
    const rows = within(section).getAllByRole("listitem");

    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Special");
    expect(rows[0]).toHaveTextContent("1/1");
    expect(rows[1]).toHaveTextContent("1/3");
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
    const user = userEvent.setup();
    await user.click(screen.getByText("Try again"));

    await waitFor(() => {
      expect(screen.getByText("1 meal planned")).toBeInTheDocument();
    });
  });
});