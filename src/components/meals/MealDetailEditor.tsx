import { useEffect, useState } from "react";
import { deleteEntry, updateEntry } from "../../lib/api";
import {
    LocationType,
    MealEntry,
    MealOption,
    MealTemplate,
} from "../../lib/types";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { Modal } from "../common/Modal";

interface MealDetailEditorProps {
  onClose: () => void;
  entry: MealEntry;
  option: MealOption;
  template: MealTemplate;
  slotName: string;
  /** Called after a successful save or delete; parent should refresh and close. */
  onSuccess: () => void;
}

const LOCATION_OPTIONS: Array<{ value: LocationType; label: string }> = [
  { value: LocationType.Home, label: "Home" },
  { value: LocationType.Office, label: "Office" },
  { value: LocationType.Restaurant, label: "Restaurant" },
  { value: LocationType.Any, label: "Any" },
];

function formatTimestamp(iso: string): string {
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? iso : parsed.toLocaleString();
}

/**
 * MealDetailEditor - edit or delete an existing meal entry (Phase 4).
 * Opened from DailyView when a filled meal slot is clicked.
 *
 * Rendered conditionally by the parent; `isOpen` is therefore always true here.
 */
export function MealDetailEditor({
  onClose,
  entry,
  option,
  template,
  slotName,
  onSuccess,
}: MealDetailEditorProps) {
  const [completed, setCompleted] = useState(entry.completed);
  const [servingsInput, setServingsInput] = useState(String(entry.servings));
  const [location, setLocation] = useState<LocationType>(entry.location);
  const [notes, setNotes] = useState(entry.notes ?? "");
  const [busyAction, setBusyAction] = useState<"save" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const busy = busyAction !== null;

  // Reset the form whenever a different entry is opened
  useEffect(() => {
    setCompleted(entry.completed);
    setServingsInput(String(entry.servings));
    setLocation(entry.location);
    setNotes(entry.notes ?? "");
    setError(null);
    setConfirmOpen(false);
  }, [entry]);

  const handleSave = async () => {
    const servings = Number.parseFloat(servingsInput);
    if (Number.isNaN(servings) || servings <= 0) {
      setError("Servings must be a positive number");
      return;
    }

    setBusyAction("save");
    setError(null);
    try {
      await updateEntry(entry.id, {
        completed,
        servings,
        location,
        // Empty notes are sent as "" — the backend's Option<Option<String>>
        // cannot express "clear to NULL" over JSON IPC (serde maps JSON null
        // to "field absent"), so an empty string is the closest equivalent.
        notes: notes.trim(),
      });
      onSuccess();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update meal entry"
      );
      setBusyAction(null);
    }
  };

  const handleDelete = async () => {
    setBusyAction("delete");
    setError(null);
    try {
      await deleteEntry(entry.id);
      onSuccess();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete meal entry"
      );
      setBusyAction(null);
    }
  };

  const statusButtonClass = (active: boolean) =>
    `flex-1 px-4 py-2 rounded-md border text-sm font-medium transition-colors ${
      active
        ? "bg-blue-600 border-blue-600 text-white"
        : "bg-white border-gray-300 text-gray-700 hover:bg-gray-50"
    }`;

  return (
    <Modal isOpen onClose={onClose} title="Edit Meal">
      <div className="max-w-xl mx-auto space-y-5">
        {/* Meal context */}
        <div>
          <p className="text-lg font-medium text-gray-900">{template.name}</p>
          <p className="text-sm text-gray-600">
            {option.name} · {slotName} · {entry.date}
          </p>
        </div>

        {/* Planned / Consumed toggle */}
        <div>
          <span className="block text-sm font-medium text-gray-700 mb-2">
            Status
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setCompleted(false)}
              disabled={busy}
              aria-pressed={!completed}
              className={statusButtonClass(!completed)}
            >
              Planned
            </button>
            <button
              type="button"
              onClick={() => setCompleted(true)}
              disabled={busy}
              aria-pressed={completed}
              className={statusButtonClass(completed)}
            >
              Consumed
            </button>
          </div>
        </div>

        {/* Portion size */}
        <div>
          <label
            htmlFor="meal-detail-servings"
            className="block text-sm font-medium text-gray-700 mb-2"
          >
            Portion size (servings)
          </label>
          <input
            id="meal-detail-servings"
            type="number"
            min="0.1"
            step="0.1"
            value={servingsInput}
            onChange={(e) => setServingsInput(e.target.value)}
            disabled={busy}
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
          />
        </div>

        {/* Location override */}
        <div>
          <label
            htmlFor="meal-detail-location"
            className="block text-sm font-medium text-gray-700 mb-2"
          >
            Location
          </label>
          <select
            id="meal-detail-location"
            value={location}
            onChange={(e) => setLocation(e.target.value as LocationType)}
            disabled={busy}
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
          >
            {LOCATION_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Notes */}
        <div>
          <label
            htmlFor="meal-detail-notes"
            className="block text-sm font-medium text-gray-700 mb-2"
          >
            Notes
          </label>
          <textarea
            id="meal-detail-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            disabled={busy}
            placeholder="Optional notes about this meal"
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 disabled:bg-gray-100"
          />
        </div>

        {/* Timestamps */}
        <p className="text-xs text-gray-500">
          Created {formatTimestamp(entry.created_at)} · Updated{" "}
          {formatTimestamp(entry.updated_at)}
        </p>

        {/* Error message */}
        {error && (
          <div
            role="alert"
            className="bg-red-50 border border-red-200 rounded-md p-3 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center justify-between pt-4 border-t border-gray-200">
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            disabled={busy}
            className="px-4 py-2 text-sm font-medium text-red-600 hover:text-red-800 hover:bg-red-50 rounded-md transition-colors disabled:opacity-50"
          >
            Delete meal…
          </button>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="px-4 py-2 border border-gray-300 text-gray-700 rounded-md hover:bg-gray-50 transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={busy}
              className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors disabled:opacity-50"
            >
              {busyAction === "delete"
                ? "Deleting…"
                : busyAction === "save"
                  ? "Saving…"
                  : "Save"}
            </button>
          </div>
        </div>
      </div>

      {/* Delete confirmation */}
      {confirmOpen && (
        <ConfirmDialog
          title="Delete meal entry"
          message={`Delete "${template.name} — ${option.name}" from ${entry.date}? This cannot be undone.`}
          confirmLabel="Delete"
          confirmVariant="danger"
          onConfirm={() => {
            setConfirmOpen(false);
            handleDelete();
          }}
          onCancel={() => setConfirmOpen(false)}
        />
      )}
    </Modal>
  );
}