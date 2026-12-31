import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MealDetailEditor } from "../components/meals/MealDetailEditor";
import { MealWizardModal } from "../components/meals/MealWizardModal";
import {
  getEntriesByDateRange,
  getOptionById,
  getTemplateById,
} from "../lib/api";
import { getSlotDisplayName, SLOT_ORDER } from "../lib/slots";
import { MealEntry, MealOption, MealTemplate, SlotType } from "../lib/types";
import {
  formatISOWeekLabel,
  formatISOWeekNumber,
  getCurrentWeek,
  getWeekDates,
  isCurrentISOWeek,
  shiftISOWeek,
  toDateString,
} from "../lib/utils";
import { CopyWeekControl } from "./CopyWeekControl";
import { WeeklyCharts } from "./WeeklyCharts";
import { WeeklyStatsPanel } from "./WeeklyStatsPanel";

/** Entry with full meal details (same shape DailyView uses). */
export interface EntryWithDetails {
  entry: MealEntry;
  option: MealOption;
  template: MealTemplate;
}

/** A (date, slot) pair targeted by the add-meal wizard. */
interface WizardTarget {
  date: string; // YYYY-MM-DD
  slot: SlotType;
}

/** Short weekday labels (Mon-first) — explicit table for deterministic output. */
const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function cellKey(date: string, slot: SlotType): string {
  return `${date}|${slot}`;
}

/**
 * WeeklyView — 7-day meal grid with ISO-week navigation (Phase 6).
 *
 * Columns are Monday→Sunday, rows are the five meal slots. Clicking a filled
 * cell opens the MealDetailEditor; an empty cell opens the add-meal wizard
 * for that exact date/slot. All data comes from the same backend commands
 * the daily view uses (get_entries_by_date_range + option/template lookups).
 */
export function WeeklyView() {
  const [week, setWeek] = useState<string>(() => getCurrentWeek());
  const [wizardTarget, setWizardTarget] = useState<WizardTarget | null>(null);
  const [editingEntry, setEditingEntry] = useState<EntryWithDetails | null>(
    null
  );
  const [entriesBySlot, setEntriesBySlot] = useState<
    Map<string, EntryWithDetails[]>
  >(new Map());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Guards against stale week requests: only the latest loadEntries call may
  // update state (rapid prev/next navigation can otherwise let an older,
  // slower request overwrite the newer week's entries).
  const loadIdRef = useRef(0);

  // The most recently rendered week. Callbacks captured by a superseded
  // week's closure (e.g. the meal editor's onSuccess firing after the user
  // navigated away) hold the old `week` — and a late call takes a FRESH
  // loadId, so loadIdRef can't catch it. Cross-check against this ref.
  const weekRef = useRef(week);
  weekRef.current = week;

  const weekDates = getWeekDates(week);

  const loadEntries = useCallback(async () => {
    if (week !== weekRef.current) {
      return; // superseded week's callback — the current week's load owns state
    }
    const loadId = ++loadIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const dates = getWeekDates(week);
      const entries = await getEntriesByDateRange(
        toDateString(dates[0]),
        toDateString(dates[6])
      );

      // Resolve option + template details for every entry (in parallel).
      // A failed lookup FAILS THE WHOLE LOAD on purpose: silently dropping
      // an entry would render its cell as an empty "Add meal" slot and hide
      // an existing meal from the user.
      const withDetails = await Promise.all(
        entries.map(async (entry): Promise<EntryWithDetails> => {
          const option = await getOptionById(entry.meal_option_id);
          if (!option) {
            throw new Error(
              `Meal details unavailable for entry ${entry.id} (option missing)`
            );
          }
          const template = await getTemplateById(option.template_id);
          if (!template) {
            throw new Error(
              `Meal details unavailable for entry ${entry.id} (template missing)`
            );
          }
          return { entry, option, template };
        })
      );

      if (loadId !== loadIdRef.current) {
        return; // a newer request superseded this one — drop stale results
      }

      const map = new Map<string, EntryWithDetails[]>();
      for (const item of withDetails) {
        // The DB allows multiple entries per date/slot — keep them all
        // (a Map keyed by cell would silently hide every but the last).
        const key = cellKey(item.entry.date, item.entry.slot_type);
        const bucket = map.get(key);
        if (bucket) {
          bucket.push(item);
        } else {
          map.set(key, [item]);
        }
      }
      setEntriesBySlot(map);
    } catch (err) {
      if (loadId !== loadIdRef.current) {
        return; // superseded — don't clobber the newer request's state
      }
      console.error("Failed to load weekly entries:", err);
      setError("Failed to load the week. Please try again.");
    } finally {
      if (loadId === loadIdRef.current) {
        setLoading(false);
      }
    }
  }, [week]);

  useEffect(() => {
    // A new week must not inherit the previous week's entries: clear them
    // before loading so neither the grid nor the copy control can pair the
    // new week with stale entries (write-safety). Manual reloads (toggle,
    // wizard onSuccess) call loadEntries directly and don't re-run this
    // effect, so they keep their in-place refresh without a flash.
    setEntriesBySlot(new Map());
    loadEntries();
  }, [loadEntries]);

  // Flat list of the week's entries for the stats panel.
  const weekEntries = useMemo(
    () => Array.from(entriesBySlot.values()).flat(),
    [entriesBySlot]
  );

  const todayString = toDateString(new Date());

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white shadow">
        <div className="max-w-7xl mx-auto px-4 py-6">
          <h1 className="text-3xl font-bold text-gray-900">
            Nutrition Helper
          </h1>
          <p className="text-gray-600 mt-1">Weekly Meal Planner</p>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Week Navigator */}
        <div className="bg-white rounded-lg shadow-md p-4 mb-6">
          <div className="flex items-center justify-between">
            <button
              onClick={() => setWeek(shiftISOWeek(week, -1))}
              className="px-4 py-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-md transition-colors"
              aria-label="Previous week"
            >
              <svg
                className="w-6 h-6"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M15 19l-7-7 7-7"
                />
              </svg>
            </button>

            <div className="flex flex-col items-center">
              <h2 className="text-xl font-semibold text-gray-900">
                {formatISOWeekNumber(week)}
                <span className="text-gray-500 font-normal">
                  {" "}
                  · {formatISOWeekLabel(week)}
                </span>
              </h2>
              {!isCurrentISOWeek(week) && (
                <button
                  onClick={() => setWeek(getCurrentWeek())}
                  className="mt-1 text-sm text-blue-600 hover:text-blue-800 transition-colors"
                >
                  Go to this week
                </button>
              )}
            </div>

            <button
              onClick={() => setWeek(shiftISOWeek(week, 1))}
              className="px-4 py-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-md transition-colors"
              aria-label="Next week"
            >
              <svg
                className="w-6 h-6"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 5l7 7-7 7"
                />
              </svg>
            </button>
          </div>

          {/* Copy this week into the next week (Phase 6, PR C). Gated on
              loading/error: the write path must never act on entries that
              don't belong to the displayed week. */}
          <div className="mt-3 flex justify-end">
            <CopyWeekControl
              week={week}
              entries={loading || error ? [] : weekEntries}
              onCopied={setWeek}
            />
          </div>
        </div>

        {/* Weekly Grid */}
        {loading && (
          <div className="text-center py-8 text-gray-500">Loading week...</div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-md p-4">
            <p className="text-red-800">{error}</p>
            <button
              onClick={loadEntries}
              className="mt-2 text-sm text-red-600 hover:text-red-800 underline"
            >
              Try again
            </button>
          </div>
        )}

        {!loading && !error && (
          <>
            <div className="bg-white rounded-lg shadow-md overflow-x-auto">
            <div
              className="grid min-w-[900px]"
              style={{
                gridTemplateColumns: "8rem repeat(7, minmax(0, 1fr))",
              }}
            >
              {/* Corner + day headers */}
              <div className="p-2 border-b border-gray-200 bg-gray-50" />
              {weekDates.map((d, i) => {
                const dateStr = toDateString(d);
                const isToday = dateStr === todayString;
                return (
                  <div
                    key={dateStr}
                    className={`p-2 border-b border-l border-gray-200 text-center ${
                      isToday ? "bg-blue-50" : "bg-gray-50"
                    }`}
                  >
                    <div className="text-xs font-medium text-gray-500 uppercase">
                      {WEEKDAY_SHORT[i]}
                    </div>
                    <div
                      className={`text-sm font-semibold ${
                        isToday ? "text-blue-700" : "text-gray-900"
                      }`}
                    >
                      {d.getDate()}
                    </div>
                  </div>
                );
              })}

              {/* One row per meal slot */}
              {SLOT_ORDER.map((slot) => (
                <Fragment key={slot}>
                  <div className="p-2 border-b border-gray-200 bg-gray-50 text-sm font-medium text-gray-700 flex items-center">
                    {getSlotDisplayName(slot)}
                  </div>
                  {weekDates.map((d) => {
                    const dateStr = toDateString(d);
                    const items =
                      entriesBySlot.get(cellKey(dateStr, slot)) ?? [];
                    return items.length > 0 ? (
                      <div
                        key={dateStr}
                        className="border-b border-l border-gray-200 flex flex-col divide-y divide-gray-100"
                      >
                        {items.map((item) => (
                          <button
                            key={item.entry.id}
                            onClick={() => setEditingEntry(item)}
                            className="p-2 text-left hover:bg-blue-50 transition-colors"
                            aria-label={`${item.option.name} (${item.template.name}), ${getSlotDisplayName(
                              slot
                            )} on ${dateStr}${
                              item.entry.completed ? " (completed)" : ""
                            }`}
                            title={`${item.option.name} — ${item.template.name}${
                              item.entry.completed ? " (completed)" : ""
                            }`}
                          >
                            <div className="text-sm font-medium text-gray-900 truncate">
                              {item.entry.completed ? "✓ " : ""}
                              {item.option.name}
                            </div>
                            <div className="text-xs text-gray-500 truncate">
                              {item.template.name}
                            </div>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <button
                        key={dateStr}
                        onClick={() => setWizardTarget({ date: dateStr, slot })}
                        className="p-2 border-b border-l border-gray-200 text-center text-gray-300 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                        aria-label={`Add meal to ${getSlotDisplayName(
                          slot
                        )} on ${dateStr}`}
                      >
                        +
                      </button>
                    );
                  })}
                </Fragment>
              ))}
            </div>
            </div>

            <WeeklyStatsPanel week={week} entries={weekEntries} />
            <WeeklyCharts week={week} entries={weekEntries} />
          </>
        )}
      </div>

      {/* Add-meal wizard for the targeted date/slot. The week prop keeps the
          wizard's weekly-limit checks scoped to the week being planned, not
          the current one. */}
      {wizardTarget && (
        <MealWizardModal
          key={`wizard-${wizardTarget.date}-${wizardTarget.slot}`}
          isOpen={true}
          onClose={() => setWizardTarget(null)}
          slotType={wizardTarget.slot}
          slotName={getSlotDisplayName(wizardTarget.slot)}
          date={wizardTarget.date}
          week={week}
          onSuccess={() => {
            setWizardTarget(null);
            loadEntries();
          }}
        />
      )}

      {/* Meal detail editor (Phase 4 component, reused as-is) */}
      {editingEntry && (
        <MealDetailEditor
          onClose={() => setEditingEntry(null)}
          entry={editingEntry.entry}
          option={editingEntry.option}
          template={editingEntry.template}
          slotName={getSlotDisplayName(editingEntry.entry.slot_type)}
          onSuccess={() => {
            setEditingEntry(null);
            loadEntries();
          }}
        />
      )}
    </div>
  );
}