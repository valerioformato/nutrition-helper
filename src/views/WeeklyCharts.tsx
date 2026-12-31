import { getWeekDates, toDateString } from "../lib/utils";
import { LocationType } from "../lib/types";
import type { EntryWithDetails } from "./WeeklyView";

interface WeeklyChartsProps {
  /** Displayed week ("YYYY-WW") — defines the Mon→Sun columns. */
  week: string;
  /** Entries of the displayed week (same "planned meals" model as the
   *  Week Summary panel: completed or not). */
  entries: EntryWithDetails[];
}

/** Explicit day labels — no Intl (jsdom's ICU-lite diverges from browsers). */
const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** Stable order + distinct hues; labels carry the meaning, color only
 *  reinforces (no color-only information). */
const LOCATION_META: {
  value: LocationType;
  label: string;
  barClass: string;
}[] = [
  { value: LocationType.Home, label: "Home", barClass: "bg-green-500" },
  { value: LocationType.Office, label: "Office", barClass: "bg-blue-500" },
  {
    value: LocationType.Restaurant,
    label: "Restaurant",
    barClass: "bg-amber-500",
  },
  { value: LocationType.Any, label: "Any", barClass: "bg-gray-400" },
];

/**
 * WeeklyCharts — basic Phase 6 analytics for the displayed week:
 * meals per weekday + location distribution, as hand-rolled CSS bars
 * (no chart dependency). Pure derivation from the already-loaded week
 * entries — no extra API calls.
 */
export function WeeklyCharts({ week, entries }: WeeklyChartsProps) {
  if (entries.length === 0) {
    return (
      <div className="bg-white rounded-lg shadow p-4 mt-4">
        <h3 className="text-sm font-semibold text-gray-700 mb-2">Charts</h3>
        <p className="text-sm text-gray-500">
          No meals planned this week — charts appear once you add meals.
        </p>
      </div>
    );
  }

  // --- Meals per day -----------------------------------------------------
  const dates = getWeekDates(week);
  const countsByDate = new Map<string, number>();
  for (const item of entries) {
    countsByDate.set(
      item.entry.date,
      (countsByDate.get(item.entry.date) ?? 0) + 1
    );
  }
  const dayCounts = dates.map((d, i) => {
    const date = toDateString(d);
    return { label: DAY_LABELS[i], date, count: countsByDate.get(date) ?? 0 };
  });
  const maxCount = Math.max(1, ...dayCounts.map((d) => d.count));
  const dayAria = `Meals per day: ${dayCounts
    .map((d) => `${d.label} ${d.count}`)
    .join(", ")}`;

  // --- Location distribution ---------------------------------------------
  const total = entries.length;
  const locationRows = LOCATION_META.map((meta) => {
    const count = entries.filter(
      (item) => item.entry.location === meta.value
    ).length;
    const pct = total > 0 ? Math.round((count / total) * 100) : 0;
    return { ...meta, count, pct };
  });
  const locationAria = `Location distribution: ${locationRows
    .map((r) => `${r.label} ${r.count} (${r.pct}%)`)
    .join(", ")}`;

  return (
    <div className="bg-white rounded-lg shadow p-4 mt-4">
      <h3 className="text-sm font-semibold text-gray-700 mb-3">Charts</h3>
      <div className="grid gap-6 md:grid-cols-2">
        {/* Meals per day — vertical bars */}
        <section aria-label="Meals per day">
          <h4 className="text-xs font-medium text-gray-600 mb-2">
            Meals per day
          </h4>
          <div
            role="img"
            aria-label={dayAria}
            className="flex items-end gap-2 h-24"
          >
            {dayCounts.map((d) => (
              <div
                key={d.date}
                className="flex-1 flex flex-col items-center gap-1 h-full"
              >
                <span className="text-xs text-gray-600">{d.count}</span>
                <div className="w-full flex-1 flex flex-col justify-end">
                  <div
                    className={`w-full rounded-t transition-all ${
                      d.count > 0 ? "bg-blue-500" : "bg-transparent"
                    }`}
                    style={{ height: `${(d.count / maxCount) * 100}%` }}
                  />
                </div>
                <span className="text-xs text-gray-500">{d.label}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Location distribution — horizontal bars */}
        <section aria-label="Location distribution">
          <h4 className="text-xs font-medium text-gray-600 mb-2">
            Location distribution
          </h4>
          <div className="flex flex-col gap-2" role="img" aria-label={locationAria}>
            {locationRows.map((r) => (
              <div key={r.value} className="flex items-center gap-2">
                <span className="w-20 text-xs text-gray-600 shrink-0">
                  {r.label}
                </span>
                <div className="flex-1 h-4 bg-gray-100 rounded overflow-hidden">
                  <div
                    className={`h-full rounded ${r.barClass}`}
                    style={{ width: `${r.pct}%` }}
                  />
                </div>
                <span className="w-20 text-xs text-gray-500 text-right shrink-0">
                  {r.count} ({r.pct}%)
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}