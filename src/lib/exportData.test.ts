import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  getAllEntries,
  getAllOptions,
  getAllTags,
  getAllTemplates,
  getOptionsByTemplateWithTags,
} from "./api";
import {
  buildEntriesCsv,
  collectExportData,
  downloadBlob,
  exportFilename,
  ExportData,
} from "./exportData";
import {
  LocationType,
  MealEntry,
  MealOption,
  MealTemplate,
  SlotType,
  Tag,
  TagCategory,
} from "./types";

vi.mock("./api", () => ({
  getAllTags: vi.fn(),
  getAllTemplates: vi.fn(),
  getAllOptions: vi.fn(),
  getAllEntries: vi.fn(),
  getOptionsByTemplateWithTags: vi.fn(),
}));

const mockedTags = vi.mocked(getAllTags);
const mockedTemplates = vi.mocked(getAllTemplates);
const mockedOptions = vi.mocked(getAllOptions);
const mockedAllEntries = vi.mocked(getAllEntries);
const mockedWithTags = vi.mocked(getOptionsByTemplateWithTags);

const TS = "2026-12-31T08:00:00Z";

const tag: Tag = {
  id: 5,
  name: "pasta",
  display_name: "Pasta",
  category: TagCategory.Ingredient,
  weekly_suggestion: 3,
  parent_tag_id: null,
  created_at: TS,
};

const template: MealTemplate = {
  id: 3,
  name: "Pasta al pomodoro",
  description: null,
  compatible_slots: [SlotType.Lunch],
  location_type: LocationType.Home,
  weekly_limit: 1,
  created_at: TS,
  updated_at: TS,
};

const option: MealOption = {
  id: 7,
  template_id: 3,
  name: "pollo al forno",
  description: null,
  nutritional_notes: null,
  created_at: TS,
  updated_at: TS,
};

const entry: MealEntry = {
  id: 1,
  meal_option_id: 7,
  date: "2026-12-31",
  slot_type: SlotType.Lunch,
  location: LocationType.Home,
  servings: 1,
  notes: null,
  completed: true,
  created_at: TS,
  updated_at: TS,
};

function makeData(entries: MealEntry[]): ExportData {
  return {
    version: 1,
    exported_at: TS,
    tags: [tag],
    templates: [template],
    options: [option],
    option_tags: [{ option_id: 7, tag_ids: [5] }],
    entries,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockedTags.mockResolvedValue([tag]);
  mockedTemplates.mockResolvedValue([template]);
  mockedOptions.mockResolvedValue([option]);
  mockedAllEntries.mockResolvedValue([entry]);
  mockedWithTags.mockResolvedValue([{ ...option, tags: [5] }]);
});

describe("collectExportData", () => {
  it("assembles the versioned envelope with the option-tag map", async () => {
    const data = await collectExportData();

    expect(data.version).toBe(1);
    expect(Number.isNaN(Date.parse(data.exported_at))).toBe(false);
    expect(data.tags).toEqual([tag]);
    expect(data.templates).toEqual([template]);
    expect(data.options).toEqual([option]);
    expect(data.option_tags).toEqual([{ option_id: 7, tag_ids: [5] }]);
    expect(data.entries).toEqual([entry]);
    // Full history without date bounds: every stored record, no range filter.
    expect(mockedAllEntries).toHaveBeenCalledOnce();
    // Option→tag links are fetched per template, not per option.
    expect(mockedWithTags).toHaveBeenCalledTimes(1);
    expect(mockedWithTags).toHaveBeenCalledWith(3);
  });
});

describe("buildEntriesCsv", () => {
  it("writes the header, resolves names, and sorts by date then slot", () => {
    const data = makeData([
      { ...entry, id: 2, date: "2026-12-31", slot_type: SlotType.Dinner },
      { ...entry, id: 3, date: "2026-12-30", slot_type: SlotType.Dinner },
      { ...entry, id: 4, date: "2026-12-31", slot_type: SlotType.Breakfast },
    ]);

    const lines = buildEntriesCsv(data).split("\r\n");

    expect(lines[0]).toBe(
      "date,weekday,slot,location,template,option,servings,completed,notes"
    );
    // 2026-12-30 is a Wednesday, 2026-12-31 a Thursday (explicit labels).
    expect(lines[1].startsWith("2026-12-30,Wed,dinner,home,")).toBe(true);
    expect(lines[1]).toContain("Pasta al pomodoro,pollo al forno,1,true,");
    // Same day ordered by slot: breakfast before dinner.
    expect(lines[2].startsWith("2026-12-31,Thu,breakfast,")).toBe(true);
    expect(lines[3].startsWith("2026-12-31,Thu,dinner,")).toBe(true);
    // Trailing CRLF after the last row.
    expect(lines[4]).toBe("");
  });

  it("computes weekdays in UTC, preserving years 00-99", () => {
    // Pacific/Apia skipped 2011-12-30 entirely; local-midnight date
    // construction can shift the weekday. Years 00-99 must not be
    // remapped to 1900-1999 (the numeric Date constructor does that).
    const data = makeData([
      { ...entry, id: 1, date: "0099-01-02" },
      { ...entry, id: 2, date: "0050-06-15" },
    ]);

    const csv = buildEntriesCsv(data);

    expect(csv).toContain("0099-01-02,Fri,");
    expect(csv).toContain("0050-06-15,Wed,");
  });

  it("quotes fields containing commas, quotes, or newlines", () => {
    const data = makeData([
      { ...entry, notes: 'He said "yes", today\nreally' },
    ]);

    const csv = buildEntriesCsv(data);

    expect(csv).toContain('"He said ""yes"", today\nreally"');
  });

  it("neutralizes formula-leading values in text fields, leaves numbers alone", () => {
    // Spreadsheet formula injection: =, +, -, @ leading values are
    // neutralized with an apostrophe; numeric/boolean fields are untouched.
    const evilOption: MealOption = {
      ...option,
      id: 8,
      name: '=HYPERLINK("http://evil")',
    };
    const data: ExportData = {
      ...makeData([]),
      options: [option, evilOption],
      entries: [
        { ...entry, id: 1, notes: "=1+1" },
        { ...entry, id: 2, meal_option_id: 8, notes: "+cmd" },
        { ...entry, id: 3, notes: "@SUM(A1:A9)" },
      ],
    };

    const csv = buildEntriesCsv(data);

    expect(csv).toContain("'=1+1");
    expect(csv).toContain("'+cmd");
    expect(csv).toContain("'@SUM(A1:A9)");
    expect(csv).toContain("'=HYPERLINK");
    // Numeric/boolean fields never get an apostrophe prefix:
    expect(csv).toMatch(/,1,true,/);
    expect(csv).not.toMatch(/,'1,/);
  });

  it("renders empty notes and unknown option references safely", () => {
    const data = makeData([{ ...entry, notes: null, meal_option_id: 999 }]);

    const lines = buildEntriesCsv(data).split("\r\n");

    // Unknown option: empty template/option cells, no crash, row still present.
    expect(lines[1].startsWith("2026-12-31,Thu,lunch,home,,,")).toBe(true);
  });
});

describe("exportFilename", () => {
  it("formats dated export filenames", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 31, 12));
    try {
      expect(exportFilename("entries", "csv")).toBe(
        "nutrition-helper-entries-2026-12-31.csv"
      );
      expect(exportFilename("export", "json")).toBe(
        "nutrition-helper-export-2026-12-31.json"
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("downloadBlob", () => {
  it("downloads through a temporary anchor and revokes the URL", () => {
    const create = vi.fn(() => "blob:test-url");
    const revoke = vi.fn();
    URL.createObjectURL = create as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = revoke;

    let captured: { download: string; href: string } | null = null;
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        captured = { download: this.download, href: this.href };
      });

    downloadBlob(new Blob(["x"]), "f.csv");

    expect(create).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    expect(captured).toEqual({ download: "f.csv", href: "blob:test-url" });
    expect(revoke).toHaveBeenCalledOnce();

    click.mockRestore();
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});