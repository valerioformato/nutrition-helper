import { useCallback, useEffect, useRef, useState } from "react";
import {
  getAllTags,
  getAllTemplates,
  getWeeklyTagUsage,
} from "../lib/api";
import { Tag } from "../lib/types";
import { formatISOWeekNumber } from "../lib/utils";
import type { EntryWithDetails } from "./WeeklyView";

interface WeeklyStatsPanelProps {
  /** ISO week ("YYYY-WW") being displayed — all stats are scoped to it. */
  week: string;
  /** Flattened entries of that week (already loaded by WeeklyView). */
  entries: EntryWithDetails[];
}

interface TagRow {
  tag: Tag;
  usage: number;
  suggestion: number;
  status: "under" | "at" | "over";
}

interface TemplateRow {
  templateName: string;
  usage: number;
  limit: number;
  status: "under" | "at" | "over";
}

function statusOf(usage: number, limit: number): "under" | "at" | "over" {
  if (usage > limit) {
    return "over";
  }
  return usage === limit ? "at" : "under";
}

const STATUS_TEXT: Record<"under" | "at" | "over", string> = {
  under: "within limit",
  at: "at limit",
  over: "over limit",
};

const STATUS_CLASS: Record<"under" | "at" | "over", string> = {
  under: "text-green-700",
  at: "text-yellow-700",
  over: "text-red-700",
};

/**
 * WeeklyStatsPanel — weekly summary for the Week Summary section (Phase 6).
 *
 * Shows planned/completed totals and variety, tag frequency against each
 * tag's `weekly_suggestion` (the doctor's-plan soft limits), and usage of
 * templates that carry a hard `weekly_limit`. Entries are passed in from
 * WeeklyView (no re-fetch); tags, templates and tag usage are fetched for
 * the displayed week and re-fetched when the week changes.
 */
export function WeeklyStatsPanel({ week, entries }: WeeklyStatsPanelProps) {
  const [tags, setTags] = useState<Tag[]>([]);
  // tag_id -> usage count for the displayed week (tags without entries are
  // absent from the map).
  const [usageByTag, setUsageByTag] = useState<Map<number, number>>(
    new Map()
  );
  const [templateLimits, setTemplateLimits] = useState<
    Map<number, { name: string; limit: number }>
  >(new Map());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Same stale-request guard as WeeklyView: a superseded load may not
  // update state (rapid week navigation).
  const loadIdRef = useRef(0);

  const loadStats = useCallback(async () => {
    const loadId = ++loadIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const [allTags, allTemplates] = await Promise.all([
        getAllTags(),
        getAllTemplates(),
      ]);
      if (loadId !== loadIdRef.current) {
        return; // superseded by a newer week — drop stale results
      }

      // The backend reports tag usage per tag; fetch it for every tag in
      // parallel (small N in practice). null => no entries that week.
      const usageResults = await Promise.all(
        allTags.map((t) => getWeeklyTagUsage(t.id, week))
      );
      if (loadId !== loadIdRef.current) {
        return;
      }

      setTags(allTags);
      const usageMap = new Map<number, number>();
      usageResults.forEach((u, i) => {
        if (u && u.usage_count > 0) {
          usageMap.set(allTags[i].id, u.usage_count);
        }
      });
      setUsageByTag(usageMap);

      const limits = new Map<number, { name: string; limit: number }>();
      for (const t of allTemplates) {
        if (t.weekly_limit !== null) {
          limits.set(t.id, { name: t.name, limit: t.weekly_limit });
        }
      }
      setTemplateLimits(limits);
    } catch (err) {
      if (loadId !== loadIdRef.current) {
        return;
      }
      console.error("Failed to load weekly stats:", err);
      setError("Failed to load the week summary. Please try again.");
    } finally {
      if (loadId === loadIdRef.current) {
        setLoading(false);
      }
    }
  }, [week]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  // ---- derived values ----------------------------------------------------

  const completed = entries.filter((e) => e.entry.completed).length;
  const distinctOptions = new Set(entries.map((e) => e.option.id)).size;

  // Template usage counted from the week's entries (client-side; the
  // authoritative per-tag usage comes from the backend command).
  const templateUsage = new Map<number, number>();
  for (const e of entries) {
    const tid = e.option.template_id;
    templateUsage.set(tid, (templateUsage.get(tid) ?? 0) + 1);
  }

  const tagRows: TagRow[] = tags
    .filter((t) => t.weekly_suggestion !== null)
    .map((t) => {
      const suggestion = t.weekly_suggestion as number;
      const usage = usageByTag.get(t.id) ?? 0;
      return { tag: t, usage, suggestion, status: statusOf(usage, suggestion) };
    })
    .sort((a, b) => {
      // Over-limit first, then highest usage, then name.
      const rank = { over: 0, at: 1, under: 2 } as const;
      if (rank[a.status] !== rank[b.status]) {
        return rank[a.status] - rank[b.status];
      }
      if (b.usage !== a.usage) {
        return b.usage - a.usage;
      }
      return a.tag.display_name.localeCompare(b.tag.display_name);
    });

  const templateRows: TemplateRow[] = [];
  for (const [tid, count] of templateUsage) {
    const limitInfo = templateLimits.get(tid);
    if (!limitInfo) {
      continue; // only templates with a hard weekly_limit are listed
    }
    templateRows.push({
      templateName: limitInfo.name,
      usage: count,
      limit: limitInfo.limit,
      status: statusOf(count, limitInfo.limit),
    });
  }
  templateRows.sort((a, b) => b.usage / b.limit - a.usage / a.limit);

  // Tags with at least one entry this week (only positive counts are in the
  // map, so its size IS the variety count).
  const tagsUsed = usageByTag.size;

  // ---- render ------------------------------------------------------------

  return (
    <div className="mt-6 bg-white rounded-lg shadow-md p-6">
      <h2 className="text-xl font-semibold text-gray-900">
        Week Summary
        <span className="text-gray-500 font-normal text-base">
          {" "}
          · {formatISOWeekNumber(week)}
        </span>
      </h2>

      {loading && (
        <p className="mt-3 text-gray-500">Loading week summary...</p>
      )}

      {error && (
        <div className="mt-3">
          <p className="text-red-800">{error}</p>
          <button
            onClick={loadStats}
            className="mt-1 text-sm text-red-600 hover:text-red-800 underline"
          >
            Try again
          </button>
        </div>
      )}

      {!loading && !error && (
        <div className="mt-4 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {/* Overview */}
          <section aria-label="Week overview">
            <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">
              Overview
            </h3>
            {entries.length === 0 ? (
              <p className="mt-2 text-gray-500">
                No meals planned this week yet.
              </p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm text-gray-800">
                <li>
                  {entries.length} meal{entries.length === 1 ? "" : "s"} planned
                </li>
                <li>{completed} completed</li>
                <li>{entries.length - completed} still planned</li>
                <li>
                  {distinctOptions} distinct meal{distinctOptions === 1 ? "" : "s"}
                  {" · "}
                  {tagsUsed} ingredient tag{tagsUsed === 1 ? "" : "s"} used
                </li>
              </ul>
            )}
          </section>

          {/* Tag suggestions (doctor's-plan soft limits) */}
          <section aria-label="Weekly suggestions">
            <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">
              Weekly suggestions
            </h3>
            {tagRows.length === 0 ? (
              <p className="mt-2 text-gray-500">
                No tags with weekly suggestions configured.
              </p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {tagRows.map(({ tag, usage, suggestion, status }) => (
                  <li key={tag.id} className="flex justify-between gap-2">
                    <span className="text-gray-800">{tag.display_name}</span>
                    <span className={STATUS_CLASS[status]}>
                      {usage}/{suggestion}
                      <span className="sr-only"> {STATUS_TEXT[status]}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Hard template limits */}
          <section aria-label="Limit usage">
            <h3 className="text-sm font-semibold text-gray-700 uppercase tracking-wide">
              Limit usage
            </h3>
            {templateRows.length === 0 ? (
              <p className="mt-2 text-gray-500">
                No limited meals used this week.
              </p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm">
                {templateRows.map(({ templateName, usage, limit, status }) => (
                  <li
                    key={templateName}
                    className="flex justify-between gap-2"
                  >
                    <span className="text-gray-800 truncate" title={templateName}>
                      {templateName}
                    </span>
                    <span className={STATUS_CLASS[status]}>
                      {usage}/{limit}
                      <span className="sr-only"> {STATUS_TEXT[status]}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}