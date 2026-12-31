import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { deleteEntry, updateEntry } from "../../lib/api";
import {
  LocationType,
  MealEntry,
  MealOption,
  MealTemplate,
  SlotType,
} from "../../lib/types";
import { MealDetailEditor } from "./MealDetailEditor";

vi.mock("../../lib/api", () => ({
  updateEntry: vi.fn(),
  deleteEntry: vi.fn(),
}));

const mockedUpdateEntry = vi.mocked(updateEntry);
const mockedDeleteEntry = vi.mocked(deleteEntry);

const TIMESTAMP = "2026-12-27T08:00:00Z";

function makeEntry(overrides: Partial<MealEntry> = {}): MealEntry {
  return {
    id: 42,
    meal_option_id: 7,
    date: "2026-12-27",
    slot_type: SlotType.Lunch,
    location: LocationType.Home,
    servings: 1.5,
    notes: "test notes",
    completed: false,
    created_at: TIMESTAMP,
    updated_at: TIMESTAMP,
    ...overrides,
  };
}

function makeOption(overrides: Partial<MealOption> = {}): MealOption {
  return {
    id: 7,
    template_id: 3,
    name: "ricotta",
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
    name: "Pane con marmellata",
    description: null,
    compatible_slots: [SlotType.Breakfast, SlotType.Lunch],
    location_type: LocationType.Home,
    weekly_limit: null,
    created_at: TIMESTAMP,
    updated_at: TIMESTAMP,
    ...overrides,
  };
}

function renderEditor(entry: MealEntry = makeEntry()) {
  const onSuccess = vi.fn();
  const onClose = vi.fn();
  render(
    <MealDetailEditor
      onClose={onClose}
      entry={entry}
      option={makeOption()}
      template={makeTemplate()}
      slotName="Lunch"
      onSuccess={onSuccess}
    />
  );
  return { onSuccess, onClose };
}

describe("MealDetailEditor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("prefills the form from the entry", () => {
    renderEditor(
      makeEntry({ servings: 2, notes: "with jam", completed: true })
    );

    expect(screen.getByLabelText(/portion size/i)).toHaveValue(2);
    expect(screen.getByLabelText(/notes/i)).toHaveValue("with jam");
    expect(screen.getByLabelText(/^location$/i)).toHaveValue("home");
    expect(screen.getByRole("button", { name: "Consumed" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(screen.getByRole("button", { name: "Planned" })).toHaveAttribute(
      "aria-pressed",
      "false"
    );
  });

  it("shows meal context and timestamps", () => {
    renderEditor();

    expect(screen.getByText("Pane con marmellata")).toBeInTheDocument();
    expect(
      screen.getByText(/ricotta · Lunch · 2026-12-27/)
    ).toBeInTheDocument();
    expect(screen.getByText(/Created .* · Updated .*/)).toBeInTheDocument();
  });

  it("saves changes via updateEntry and reports success", async () => {
    const user = userEvent.setup();
    const { onSuccess } = renderEditor();

    const servingsInput = screen.getByLabelText(/portion size/i);
    await user.clear(servingsInput);
    await user.type(servingsInput, "2.5");

    const notesInput = screen.getByLabelText(/notes/i);
    await user.clear(notesInput);
    await user.type(notesInput, "extra portion");

    await user.selectOptions(screen.getByLabelText(/^location$/i), "office");
    await user.click(screen.getByRole("button", { name: "Consumed" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(mockedUpdateEntry).toHaveBeenCalledWith(42, {
        completed: true,
        servings: 2.5,
        location: LocationType.Office,
        notes: "extra portion",
      });
    });
    expect(onSuccess).toHaveBeenCalled();
  });

  it("sends an empty string when notes are cleared", async () => {
    const user = userEvent.setup();
    renderEditor();

    const notesInput = screen.getByLabelText(/notes/i);
    await user.clear(notesInput);
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(mockedUpdateEntry).toHaveBeenCalledWith(42, {
        completed: false,
        servings: 1.5,
        location: LocationType.Home,
        notes: "",
      });
    });
  });

  it("rejects non-positive servings without calling the API", async () => {
    const user = userEvent.setup();
    renderEditor();

    const servingsInput = screen.getByLabelText(/portion size/i);
    await user.clear(servingsInput);
    await user.type(servingsInput, "0");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /positive number/i
    );
    expect(mockedUpdateEntry).not.toHaveBeenCalled();
  });

  it("deletes after confirmation", async () => {
    const user = userEvent.setup();
    const { onSuccess } = renderEditor();

    await user.click(screen.getByRole("button", { name: /delete meal/i }));
    expect(screen.getByText("Delete meal entry")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      expect(mockedDeleteEntry).toHaveBeenCalledWith(42);
    });
    expect(onSuccess).toHaveBeenCalled();
  });

  it("does not delete when confirmation is cancelled", async () => {
    const user = userEvent.setup();
    renderEditor();

    await user.click(screen.getByRole("button", { name: /delete meal/i }));

    // The confirm dialog's Cancel button is the last "Cancel" in the document
    const cancelButtons = screen.getAllByRole("button", { name: "Cancel" });
    await user.click(cancelButtons[cancelButtons.length - 1]);

    expect(screen.queryByText("Delete meal entry")).not.toBeInTheDocument();
    expect(mockedDeleteEntry).not.toHaveBeenCalled();
  });
});