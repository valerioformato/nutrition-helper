import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildEntriesCsv,
  collectExportData,
  downloadBlob,
  type ExportData,
} from "../lib/exportData";
import { LocationType, SlotType } from "../lib/types";
import { ExportDialog } from "./ExportDialog";

vi.mock("../lib/exportData", () => ({
  collectExportData: vi.fn(),
  buildEntriesCsv: vi.fn(() => "csv-body"),
  downloadBlob: vi.fn(),
  exportFilename: vi.fn((prefix: string, ext: string) => `file-${prefix}.${ext}`),
}));

const mockedCollect = vi.mocked(collectExportData);
const mockedBuildCsv = vi.mocked(buildEntriesCsv);
const mockedDownload = vi.mocked(downloadBlob);

// jsdom's Blob has no .text(); FileReader is the portable way to read it.
async function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

const TS = "2026-12-31T08:00:00Z";

const exportData: ExportData = {
  version: 1,
  exported_at: TS,
  tags: [],
  templates: [],
  options: [],
  option_tags: [],
  entries: [
    {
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
    },
    {
      id: 2,
      meal_option_id: 8,
      date: "2026-12-30",
      slot_type: SlotType.Dinner,
      location: LocationType.Office,
      servings: 2,
      notes: "leftovers",
      completed: false,
      created_at: TS,
      updated_at: TS,
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockedCollect.mockResolvedValue(exportData);
});

describe("ExportDialog", () => {
  it("collects on open and shows the entry counts", async () => {
    render(<ExportDialog isOpen onClose={() => {}} />);

    // Ready state: the download buttons appear once collection lands.
    await screen.findByRole("button", { name: /Download JSON/ });

    expect(mockedCollect).toHaveBeenCalledOnce();
    const body = screen.getByTestId("export-dialog-body");
    expect(body.textContent).toContain("2 meal entries");
    expect(body.textContent).toContain("0 templates");
  });

  it("downloads the full JSON envelope", async () => {
    const user = userEvent.setup();
    render(<ExportDialog isOpen onClose={() => {}} />);
    await screen.findByRole("button", { name: /Download JSON/ });

    await user.click(screen.getByRole("button", { name: /Download JSON/ }));

    expect(mockedDownload).toHaveBeenCalledOnce();
    const [blob, filename] = mockedDownload.mock.calls[0];
    expect(filename).toBe("file-export.json");
    const parsed = JSON.parse(await readBlob(blob));
    expect(parsed.version).toBe(1);
    expect(parsed.entries).toHaveLength(2);
  });

  it("downloads the entries CSV built from the collected data", async () => {
    const user = userEvent.setup();
    render(<ExportDialog isOpen onClose={() => {}} />);
    await screen.findByRole("button", { name: /Download CSV/ });

    await user.click(screen.getByRole("button", { name: /Download CSV/ }));

    expect(mockedBuildCsv).toHaveBeenCalledWith(exportData);
    const [blob, filename] = mockedDownload.mock.calls[0];
    expect(filename).toBe("file-entries.csv");
    // BOM first: Excel needs it to detect UTF-8 on file-open. jsdom's
    // text decode strips the BOM, so verify the raw bytes instead.
    const buf = await new Promise<ArrayBuffer>((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result as ArrayBuffer);
      fr.onerror = () => reject(fr.error);
      fr.readAsArrayBuffer(blob);
    });
    const bytes = new Uint8Array(buf);
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes.slice(3))).toBe("csv-body");
  });

  it("shows an error with a retry that recovers", async () => {
    const user = userEvent.setup();
    mockedCollect.mockRejectedValueOnce(new Error("db down"));
    render(<ExportDialog isOpen onClose={() => {}} />);

    expect(
      await screen.findByText(
        "Could not collect data for export. Please try again."
      )
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Download JSON/ })
      ).toBeInTheDocument()
    );
    expect(mockedCollect).toHaveBeenCalledTimes(2);
  });

  it("does not let a pending retry overwrite a freshly reopened collection", async () => {
    const user = userEvent.setup();
    // Collect #1 fails; the retry (#2) stays pending; reopening collects
    // (#3) successfully; then the late retry must not clobber #3's data.
    let resolveSecond!: (value: ExportData) => void;
    mockedCollect
      .mockImplementationOnce(() => Promise.reject(new Error("db down")))
      .mockImplementationOnce(
        () =>
          new Promise<ExportData>((resolve) => {
            resolveSecond = resolve;
          })
      )
      .mockImplementationOnce(() => Promise.resolve(exportData));

    const { rerender } = render(<ExportDialog isOpen onClose={() => {}} />);
    await screen.findByText(
      "Could not collect data for export. Please try again."
    );

    // Retry stays in flight…
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(mockedCollect).toHaveBeenCalledTimes(2));

    // …the user closes the dialog and reopens it; the fresh collect wins.
    rerender(<ExportDialog isOpen={false} onClose={() => {}} />);
    rerender(<ExportDialog isOpen onClose={() => {}} />);
    await screen.findByRole("button", { name: /Download JSON/ });

    // The late retry resolution must not clobber the fresh data.
    act(() => {
      resolveSecond({ ...exportData, entries: [exportData.entries[0]] });
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(
      screen.getByTestId("export-dialog-body").textContent
    ).toContain("2 meal entries");
  });
});