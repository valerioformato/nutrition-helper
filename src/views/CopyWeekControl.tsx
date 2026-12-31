import { useEffect, useRef, useState } from "react";
import { createEntry } from "../lib/api";
import { getSlotDisplayName } from "../lib/slots";
import { formatISOWeekNumber, shiftISOWeek } from "../lib/utils";
import type { EntryWithDetails } from "./WeeklyView";

interface CopyWeekControlProps {
  /** Displayed week ("YYYY-WW"); meals are copied into the next ISO week. */
  week: string;
  /** Entries of the displayed week (already loaded by WeeklyView). */
  entries: EntryWithDetails[];
  /** Called when the user wants to view the copied-into week. */
  onCopied: (targetWeek: string) => void;
}

type Phase = "idle" | "confirm" | "copying" | "done";

interface CopyFailure {
  entryId: number;
  text: string;
}

/**
 * Date + 7 days = same weekday next week. Local date arithmetic on purpose:
 * `toISOString()` would shift local-midnight dates back a day in UTC+ zones.
 */
function nextWeekDate(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00`); // local midnight
  d.setDate(d.getDate() + 7);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Human-readable reason for a failed copy. The harness/Tauri layers can
 * reject with plain objects ({type, message}) whose message is itself an
 * object (e.g. {type: "IncompatibleSlot"}), not just Error instances.
 */
function describeError(err: unknown): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (err && typeof err === "object") {
    const e = err as { message?: unknown; type?: unknown };
    if (typeof e.message === "string" && e.message) {
      return e.message;
    }
    if (e.message && typeof e.message === "object") {
      const inner = e.message as { type?: unknown };
      if (typeof inner.type === "string") {
        return inner.type;
      }
    }
    if (typeof e.type === "string") {
      return e.type;
    }
  }
  return "creation failed";
}

/**
 * CopyWeekControl — "copy this week into next week" (Phase 6, PR C).
 *
 * Duplicates every entry of the displayed week into the same weekday/slot of
 * the next ISO week, as Planned (completed: false). Sequential `createEntry`
 * calls (no backend change); per-entry failures are collected and reported
 * instead of aborting the copy. A confirm step guards the write, and results
 * are discarded if the user navigates weeks mid-copy.
 */
export function CopyWeekControl({
  week,
  entries,
  onCopied,
}: CopyWeekControlProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [copiedCount, setCopiedCount] = useState(0);
  const [failures, setFailures] = useState<CopyFailure[]>([]);

  // Same stale-guard pattern as WeeklyView/WeeklyStatsPanel: results of a
  // copy abandoned by week navigation must not paint the new week.
  const runIdRef = useRef(0);

  const targetWeek = shiftISOWeek(week, 1);

  // Navigating weeks invalidates any running/finished copy result.
  useEffect(() => {
    runIdRef.current += 1;
    setPhase("idle");
    setCopiedCount(0);
    setFailures([]);
  }, [week]);

  const startCopy = async () => {
    const runId = ++runIdRef.current;
    setPhase("copying");
    let ok = 0;
    const failed: CopyFailure[] = [];
    for (const item of entries) {
      try {
        await createEntry({
          meal_option_id: item.option.id,
          date: nextWeekDate(item.entry.date),
          slot_type: item.entry.slot_type,
          location: item.entry.location,
          servings: item.entry.servings,
          notes: item.entry.notes ?? null,
          completed: false,
        });
        ok += 1;
      } catch (err) {
        failed.push({
          entryId: item.entry.id,
          text: `${item.option.name} (${getSlotDisplayName(
            item.entry.slot_type
          )}): ${describeError(err)}`,
        });
      }
    }
    if (runId !== runIdRef.current) {
      return; // week changed mid-copy — drop the result
    }
    setCopiedCount(ok);
    setFailures(failed);
    setPhase("done");
  };

  if (phase === "idle") {
    return (
      <button
        onClick={() => setPhase("confirm")}
        disabled={entries.length === 0}
        title={
          entries.length === 0
            ? "No meals to copy this week"
            : `Copy ${entries.length} meals to ${formatISOWeekNumber(targetWeek)}`
        }
        className="px-4 py-2 text-sm bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors"
      >
        📋 Copy to next week
      </button>
    );
  }

  if (phase === "confirm") {
    const mealWord = entries.length === 1 ? "meal" : "meals";
    return (
      <div
        className="flex flex-wrap items-center justify-end gap-3"
        role="group"
        aria-label="Confirm week copy"
      >
        <p className="text-sm text-gray-700">
          Copy {entries.length} {mealWord} to {formatISOWeekNumber(targetWeek)}{" "}
          as planned (not completed)?
        </p>
        <button
          onClick={startCopy}
          disabled={entries.length === 0}
          title={
            entries.length === 0 ? "No meals to copy" : undefined
          }
          className="px-4 py-2 text-sm bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors"
        >
          Copy {entries.length} {mealWord}
        </button>
        <button
          onClick={() => setPhase("idle")}
          className="px-4 py-2 text-sm text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-md transition-colors"
        >
          Cancel
        </button>
      </div>
    );
  }

  if (phase === "copying") {
    return (
      <p className="text-sm text-gray-500" role="status">
        Copying meals to {formatISOWeekNumber(targetWeek)}…
      </p>
    );
  }

  // phase === "done"
  const allOk = failures.length === 0;
  const targetLabel = formatISOWeekNumber(targetWeek);
  return (
    <div className="flex flex-col items-end gap-2" role="status">
      {allOk ? (
        <p className="text-sm text-green-700">
          ✓ Copied {copiedCount} meal{copiedCount === 1 ? "" : "s"} to{" "}
          {targetLabel}.
        </p>
      ) : (
        <div className="text-right">
          <p className="text-sm text-yellow-700">
            Copied {copiedCount} of {copiedCount + failures.length} meals to{" "}
            {targetLabel}. {failures.length} failed:
          </p>
          <ul className="mt-1 ml-4 list-disc text-xs text-red-700">
            {failures.map((f) => (
              <li key={f.entryId}>{f.text}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex gap-3">
        <button
          onClick={() => {
            onCopied(targetWeek);
            setPhase("idle");
          }}
          className="text-sm text-blue-600 hover:text-blue-800 transition-colors"
        >
          View {targetLabel}
        </button>
        <button
          onClick={() => setPhase("idle")}
          className="text-sm text-gray-500 hover:text-gray-700 transition-colors"
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}