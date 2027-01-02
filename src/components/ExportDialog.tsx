import { useEffect, useState } from "react";

import {
  ExportData,
  buildEntriesCsv,
  collectExportData,
  downloadBlob,
  exportFilename,
} from "../lib/exportData";
import { Modal } from "./common/Modal";

interface ExportDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

type Phase = "collecting" | "ready" | "error";

/**
 * Export dialog (Phase 7): downloads the app's data as JSON (full
 * fidelity) or CSV (meal entries, spreadsheet-friendly). Data is
 * collected fresh each time the dialog opens.
 */
export function ExportDialog({ isOpen, onClose }: ExportDialogProps) {
  const [phase, setPhase] = useState<Phase>("collecting");
  const [data, setData] = useState<ExportData | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Retries route through the collection effect (as a dependency) so they
  // share its cancellation: a retry still in flight when the dialog closes
  // must not overwrite a freshly reopened collection.
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (!isOpen) {
      setData(null);
      setError(null);
      setRetryCount(0);
      return;
    }
    let cancelled = false;
    setPhase("collecting");
    setError(null);
    collectExportData()
      .then((collected) => {
        if (cancelled) return;
        setData(collected);
        setPhase("ready");
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Export failed:", err);
        setError("Could not collect data for export. Please try again.");
        setPhase("error");
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, retryCount]);

  const retry = () => setRetryCount((count) => count + 1);

  const downloadJson = () => {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    downloadBlob(blob, exportFilename("export", "json"));
  };

  const downloadCsv = () => {
    if (!data) return;
    // Excel's file-open path detects UTF-8 only via a BOM (the MIME
    // charset alone does not fix saved-file detection) — without it,
    // accented characters decode as system-codepage mojibake.
    const blob = new Blob(["\uFEFF" + buildEntriesCsv(data)], {
      type: "text/csv;charset=utf-8",
    });
    downloadBlob(blob, exportFilename("entries", "csv"));
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Export data">
      <div className="space-y-4" data-testid="export-dialog-body">
        {phase === "collecting" && (
          <p className="text-gray-600">Collecting data…</p>
        )}

        {phase === "error" && (
          <div className="space-y-3">
            <p className="text-red-600">{error}</p>
            <button
              onClick={retry}
              className="px-4 py-2 rounded-md bg-blue-600 text-white hover:bg-blue-700 transition-colors"
            >
              Try again
            </button>
          </div>
        )}

        {phase === "ready" && data && (
          <>
            <p className="text-gray-700">
              {data.entries.length} meal entries · {data.templates.length}{" "}
              templates · {data.options.length} options · {data.tags.length}{" "}
              tags
            </p>
            <div className="flex flex-col gap-2">
              <button
                onClick={downloadJson}
                className="px-4 py-2 rounded-md bg-blue-600 text-white hover:bg-blue-700 transition-colors"
              >
                Download JSON — full export
              </button>
              <button
                onClick={downloadCsv}
                className="px-4 py-2 rounded-md bg-gray-700 text-white hover:bg-gray-600 transition-colors"
              >
                Download CSV — meal entries
              </button>
            </div>
            <p className="text-sm text-gray-500">
              JSON contains everything (templates, options, tags and their
              links). CSV contains the meal entries only, for spreadsheets.
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}