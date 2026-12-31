import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getAllTags,
  getAllTemplates,
  getOptionsByTemplateWithTags,
} from "../lib/api";
import { Tag, TagCategory } from "../lib/types";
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
  templateId: number;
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

/**
 * The tag itself plus every ancestor via `parent_tag_id` (cycle-safe).
 * Per DEVELOPMENT_PLAN.md, a meal tagged with a child counts toward the
 * child AND each ancestor (pasta_integrale counts toward "Pasta" too).
 */
function tagAncestorChain(
  tagId: number,
  tagsById: Map<number, Tag>
): number[] {
  const chain: number[] = [];
  const seen = new Set<number>();
  let current = tagsById.get(tagId);
  while (current !== undefined && !seen.has(current.id)) {
    seen.add(current.id);
    chain.push(current.id);
    current =
      current.parent_tag_id !== null
        ? tagsById.get(current.parent_tag_id)
        : undefined;
  }
  return chain;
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
 * WeeklyView (no re-fetch); tags, templates and option→tag mappings are
 * fetched once per template set. All usage counts are computed from the
 * week's entries — planned meals, completed or not — so the whole panel
 * shares one semantics (the backend `weekly_tag_usage` view counts
 * completed meals only, which would disagree with the overview).
 */
export function WeeklyStatsPanel({ week, entries }: WeeklyStatsPanelProps) {
  const [tags, setTags] = useState<Tag[]>([]);
  // option_id -> tag ids for the templates used this week; tag usage is
  // derived from `entries` at render time so edits apply immediately.
  const [tagsByOption, setTagsByOption] = useState<Map<number, number[]>>(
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

  // Re-fetch the option→tag mapping when the set of templates used by the
  // week changes; edits that keep the same template set need no re-fetch
  // (usage is derived from `entries` at render time).
  const templateKey = useMemo(
    () =>
      [...new Set(entries.map((e) => e.option.template_id))].sort().join(","),
    [entries]
  );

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
        return; // superseded by a newer load — drop stale results
      }

      // Option -> tag ids for every template used this week (parallel;
      // small N in practice).
      const templateIds = templateKey ? templateKey.split(",").map(Number) : [];
      const optionResults = await Promise.all(
        templateIds.map((tid) => getOptionsByTemplateWithTags(tid))
      );
      if (loadId !== loadIdRef.current) {
        return;
      }

      const optionTagMap = new Map<number, number[]>();
      for (const opts of optionResults) {
        for (const o of opts) {
          optionTagMap.set(o.id, o.tags);
        }
      }

      setTags(allTags);
      setTagsByOption(optionTagMap);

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
  }, [templateKey]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  // ---- derived values ----------------------------------------------------

  const completed = entries.filter((e) => e.entry.completed).length;
  const distinctOptions = new Set(entries.map((e) => e.option.id)).size;

  // Template usage counted from the week's entries (client-side, planned
  // meals — completed or not).
  const templateUsage = new Map<number, number>();
  for (const e of entries) {
    const tid = e.option.template_id;
    templateUsage.set(tid, (templateUsage.get(tid) ?? 0) + 1);
  }

  // Tag usage counted from the week's entries the same way, so the
  // suggestions section agrees with the overview and limit sections.
  // Per DEVELOPMENT_PLAN.md a meal counts toward its directly assigned
  // tags AND their ancestors (pasta_integrale -> pasta); each unique tag
  // is counted once per entry, so assigning both parent and child does
  // not double-count.
  const tagsById = new Map(tags.map((t) => [t.id, t]));
  const usageByTag = new Map<number, number>();
  for (const e of entries) {
    const counted = new Set<number>();
    for (const tagId of tagsByOption.get(e.option.id) ?? []) {
      for (const ancestor of tagAncestorChain(tagId, tagsById)) {
        counted.add(ancestor);
      }
    }
    for (const tagId of counted) {
      usageByTag.set(tagId, (usageByTag.get(tagId) ?? 0) + 1);
    }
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
      templateId: tid,
      templateName: limitInfo.name,
      usage: count,
      limit: limitInfo.limit,
      status: statusOf(count, limitInfo.limit),
    });
  }
  templateRows.sort((a, b) => b.usage / b.limit - a.usage / a.limit);

  // Variety: distinct ingredient-category tags with at least one planned
  // meal this week. Dietary/prep-time/other tags are not ingredients and
  // must not inflate this count.
  const tagsUsed = tags.filter(
    (t) =>
      t.category === TagCategory.Ingredient && (usageByTag.get(t.id) ?? 0) > 0
  ).length;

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
                {templateRows.map(
                  ({ templateId, templateName, usage, limit, status }) => (
                    <li
                      key={templateId}
                      className="flex justify-between gap-2"
                    >
                      <span
                        className="text-gray-800 truncate"
                        title={templateName}
                      >
                        {templateName}
                      </span>
                      <span className={STATUS_CLASS[status]}>
                        {usage}/{limit}
                        <span className="sr-only"> {STATUS_TEXT[status]}</span>
                      </span>
                    </li>
                  )
                )}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}