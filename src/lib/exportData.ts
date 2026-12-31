import {
  getAllOptions,
  getAllTags,
  getAllTemplates,
  getEntriesByDateRange,
  getOptionsByTemplateWithTags,
} from "./api";
import { MealEntry, MealOption, MealTemplate, SlotType, Tag } from "./types";

/**
 * Versioned export envelope. Bump `version` when the shape changes so
 * future import/restore code can tell files apart.
 */
export interface ExportData {
  version: 1;
  exported_at: string;
  tags: Tag[];
  templates: MealTemplate[];
  options: MealOption[];
  option_tags: { option_id: number; tag_ids: number[] }[];
  entries: MealEntry[];
}

// Wide bounds: personal-use data, and this keeps the export complete
// without a dedicated get_all_entries command.
const FULL_RANGE_START = "2000-01-01";
const FULL_RANGE_END = "2100-12-31";

export async function collectExportData(): Promise<ExportData> {
  const [tags, templates, options, entries] = await Promise.all([
    getAllTags(),
    getAllTemplates(),
    getAllOptions(),
    getEntriesByDateRange(FULL_RANGE_START, FULL_RANGE_END),
  ]);

  // Option→tag map: one call per template (templates are few; this avoids
  // an N+1 over every option).
  const option_tags: { option_id: number; tag_ids: number[] }[] = [];
  for (const template of templates) {
    const withTags = await getOptionsByTemplateWithTags(template.id);
    for (const option of withTags) {
      option_tags.push({ option_id: option.id, tag_ids: option.tags });
    }
  }

  return {
    version: 1,
    exported_at: new Date().toISOString(),
    tags,
    templates,
    options,
    option_tags,
    entries,
  };
}

const CSV_HEADERS = [
  "date",
  "weekday",
  "slot",
  "location",
  "template",
  "option",
  "servings",
  "completed",
  "notes",
] as const;

// Explicit day labels: jsdom's ICU-lite diverges from browsers (lesson
// from the week labels), and a CSV should be locale-neutral anyway.
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const SLOT_ORDER: SlotType[] = [
  SlotType.Breakfast,
  SlotType.MorningSnack,
  SlotType.Lunch,
  SlotType.AfternoonSnack,
  SlotType.Dinner,
];

function csvField(value: string | number | boolean): string {
  const s = String(value);
  // RFC 4180: quote when the field contains a comma, quote, or newline;
  // double any embedded quotes.
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function dayName(dateStr: string): string {
  // dateStr is YYYY-MM-DD; parse as local date parts (no timezone drift).
  const [y, m, d] = dateStr.split("-").map(Number);
  return DAY_NAMES[new Date(y, m - 1, d).getDay()];
}

/**
 * Meal entries as CSV — the historical record, with resolved template /
 * option names. Full-fidelity export (templates, options, tags, links) is
 * the JSON download's job; CSV stays spreadsheet-friendly and single-file.
 */
export function buildEntriesCsv(data: ExportData): string {
  const templateNames = new Map(data.templates.map((t) => [t.id, t.name]));
  const optionTemplate = new Map(
    data.options.map((o) => [o.id, o.template_id])
  );
  const optionNames = new Map(data.options.map((o) => [o.id, o.name]));
  const slotRank = new Map(SLOT_ORDER.map((s, i) => [s, i]));

  const rows = [...data.entries].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    const ra = slotRank.get(a.slot_type) ?? 99;
    const rb = slotRank.get(b.slot_type) ?? 99;
    return ra - rb;
  });

  const lines = [CSV_HEADERS.join(",")];
  for (const entry of rows) {
    const templateId = optionTemplate.get(entry.meal_option_id);
    lines.push(
      [
        csvField(entry.date),
        csvField(dayName(entry.date)),
        csvField(entry.slot_type),
        csvField(entry.location),
        csvField(
          templateId !== undefined
            ? templateNames.get(templateId) ?? ""
            : ""
        ),
        csvField(optionNames.get(entry.meal_option_id) ?? ""),
        csvField(entry.servings),
        csvField(entry.completed),
        csvField(entry.notes ?? ""),
      ].join(",")
    );
  }
  return lines.join("\r\n") + "\r\n";
}

/** Dated export filename, e.g. nutrition-helper-entries-2026-12-31.csv */
export function exportFilename(prefix: string, ext: string): string {
  const d = new Date();
  const stamp =
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-` +
    `${String(d.getDate()).padStart(2, "0")}`;
  return `nutrition-helper-${prefix}-${stamp}.${ext}`;
}

/** Trigger a browser/webview file download for a Blob. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}