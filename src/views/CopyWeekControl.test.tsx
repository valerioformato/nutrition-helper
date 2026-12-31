import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createEntry } from "../lib/api";
import {
  LocationType,
  MealEntry,
  MealTemplate,
  SlotType,
} from "../lib/types";
import { CopyWeekControl } from "./CopyWeekControl";
import type { EntryWithDetails } from "./WeeklyView";

vi.mock("../lib/api", () => ({
  createEntry: vi.fn(),
}));

const mockedCreate = vi.mocked(createEntry);

const TS = "2026-12-28T08:00:00Z";
const WEEK = "2026-53"; // Mon 2026-12-28 … Sun 2027-01-03
const TARGET = "2027-01"; // → "Week 1, 2027"

function makeItem(opts: {
  entryId: number;
  optionId: number;
  templateId: number;
  date: string;
  slot?: SlotType;
  location?: LocationType;
  servings?: number;
  notes?: string | null;
  completed?: boolean;
}): EntryWithDetails {
  const entry: MealEntry = {
    id: opts.entryId,
    meal_option_id: opts.optionId,
    date: opts.date,
    slot_type: opts.slot ?? SlotType.Lunch,
    location: opts.location ?? LocationType.Home,
    servings: opts.servings ?? 1,
    notes: opts.notes ?? null,
    completed: opts.completed ?? false,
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
  return {
    entry,
    option: {
      id: opts.optionId,
      template_id: opts.templateId,
      name: `option-${opts.optionId}`,
      description: null,
      nutritional_notes: null,
      created_at: TS,
      updated_at: TS,
    },
    template,
  };
}

function createdEntry(id: number): MealEntry {
  return {
    id,
    meal_option_id: 1,
    date: "2027-01-04",
    slot_type: SlotType.Lunch,
    location: LocationType.Home,
    servings: 1,
    notes: null,
    completed: false,
    created_at: TS,
    updated_at: TS,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedCreate.mockResolvedValue({ entry: createdEntry(1), warnings: [] });
});

describe("CopyWeekControl", () => {
  it("is disabled when the week has no meals", async () => {
    const user = userEvent.setup();
    render(
      <CopyWeekControl week={WEEK} entries={[]} onCopied={vi.fn()} />
    );

    const button = screen.getByText("📋 Copy to next week");
    expect(button).toBeDisabled();

    await user.click(button);
    expect(
      screen.queryByText(/as planned \(not completed\)\?/)
    ).not.toBeInTheDocument();
  });

  it("asks for confirmation before writing anything", async () => {
    const user = userEvent.setup();
    const onCopied = vi.fn();
    const entries = [
      makeItem({ entryId: 1, optionId: 7, templateId: 10, date: "2026-12-28" }),
      makeItem({ entryId: 2, optionId: 9, templateId: 11, date: "2026-12-29" }),
    ];
    render(<CopyWeekControl week={WEEK} entries={entries} onCopied={onCopied} />);

    await user.click(screen.getByText("📋 Copy to next week"));

    expect(
      screen.getByText("Copy 2 meals to Week 1, 2027 as planned (not completed)?")
    ).toBeInTheDocument();
    expect(mockedCreate).not.toHaveBeenCalled();

    // Cancel returns to idle without writing.
    await user.click(screen.getByText("Cancel"));
    expect(screen.getByText("📋 Copy to next week")).toBeInTheDocument();
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it("copies every meal into the same weekday of the next week, as planned", async () => {
    const user = userEvent.setup();
    const onCopied = vi.fn();
    const entries = [
      makeItem({
        entryId: 1,
        optionId: 7,
        templateId: 10,
        date: "2026-12-28", // Monday of W53 → Monday of W01
        slot: SlotType.Lunch,
        location: LocationType.Home,
        servings: 1.5,
        notes: "Extra serving",
        completed: true, // completed source must NOT stay completed
      }),
      makeItem({
        entryId: 2,
        optionId: 9,
        templateId: 11,
        date: "2026-12-29",
        slot: SlotType.Dinner,
        location: LocationType.Office,
        servings: 1,
        notes: null,
      }),
    ];
    render(
      <CopyWeekControl week={WEEK} entries={entries} onCopied={onCopied} />
    );

    await user.click(screen.getByText("📋 Copy to next week"));
    await user.click(screen.getByText("Copy 2 meals"));

    expect(mockedCreate).toHaveBeenCalledTimes(2);
    expect(mockedCreate).toHaveBeenNthCalledWith(1, {
      meal_option_id: 7,
      date: "2027-01-04",
      slot_type: SlotType.Lunch,
      location: LocationType.Home,
      servings: 1.5,
      notes: "Extra serving",
      completed: false,
    });
    expect(mockedCreate).toHaveBeenNthCalledWith(2, {
      meal_option_id: 9,
      date: "2027-01-05",
      slot_type: SlotType.Dinner,
      location: LocationType.Office,
      servings: 1,
      notes: null,
      completed: false,
    });

    expect(
      await screen.findByText("✓ Copied 2 meals to Week 1, 2027.")
    ).toBeInTheDocument();

    await user.click(screen.getByText("View Week 1, 2027"));
    expect(onCopied).toHaveBeenCalledWith(TARGET);
  });

  it("reports per-meal failures without aborting the copy", async () => {
    const user = userEvent.setup();
    const entries = [
      makeItem({ entryId: 1, optionId: 7, templateId: 10, date: "2026-12-28" }),
      makeItem({ entryId: 2, optionId: 9, templateId: 11, date: "2026-12-29" }),
    ];
    mockedCreate
      .mockResolvedValueOnce({ entry: createdEntry(101), warnings: [] })
      .mockRejectedValueOnce({
        type: "BusinessValidationError",
        message: { type: "WeeklyLimitExceeded" },
      });
    render(
      <CopyWeekControl week={WEEK} entries={entries} onCopied={vi.fn()} />
    );

    await user.click(screen.getByText("📋 Copy to next week"));
    await user.click(screen.getByText("Copy 2 meals"));

    expect(
      await screen.findByText(
        "Copied 1 of 2 meals to Week 1, 2027. 1 failed:"
      )
    ).toBeInTheDocument();
    // The failure row names the meal and the backend error type.
    expect(screen.getByText(/option-9 \(Lunch\): WeeklyLimitExceeded/)).toBeInTheDocument();
    expect(mockedCreate).toHaveBeenCalledTimes(2);
  });

  it("disables the confirm button if the entries vanish mid-confirm", async () => {
    const user = userEvent.setup();
    const item = makeItem({
      entryId: 1,
      optionId: 7,
      templateId: 10,
      date: "2026-12-28",
    });
    const { rerender } = render(
      <CopyWeekControl week={WEEK} entries={[item]} onCopied={vi.fn()} />
    );

    await user.click(screen.getByText("📋 Copy to next week"));
    // A background reload starts: the entries prop empties mid-confirm.
    rerender(<CopyWeekControl week={WEEK} entries={[]} onCopied={vi.fn()} />);

    const confirmButton = screen.getByText("Copy 0 meals");
    expect(confirmButton).toBeDisabled();
    // Clicking the disabled button is a no-op — nothing is written.
    await user.click(confirmButton);
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it("resets when the user navigates to another week", async () => {
    const user = userEvent.setup();
    const entries = [
      makeItem({ entryId: 1, optionId: 7, templateId: 10, date: "2026-12-28" }),
    ];
    const { rerender } = render(
      <CopyWeekControl week={WEEK} entries={entries} onCopied={vi.fn()} />
    );

    await user.click(screen.getByText("📋 Copy to next week"));
    await user.click(screen.getByText("Copy 1 meal"));
    expect(
      await screen.findByText("✓ Copied 1 meal to Week 1, 2027.")
    ).toBeInTheDocument();

    rerender(
      <CopyWeekControl week={TARGET} entries={entries} onCopied={vi.fn()} />
    );

    await waitFor(() => {
      expect(screen.getByText("📋 Copy to next week")).toBeInTheDocument();
    });
    expect(
      screen.queryByText(/✓ Copied 1 meal to Week 1, 2027\./)
    ).not.toBeInTheDocument();
  });
});