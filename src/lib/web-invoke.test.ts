import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "./web-invoke";

// The web harness shim: converts top-level camelCase arg keys to snake_case,
// POSTs to /api/<command>, and throws {type, message} payloads like Tauri
// rejects command errors.

describe("web-invoke shim", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  function mockResponse(body: unknown) {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => body,
    });
  }

  it("POSTs to /api/<command> with snake_case top-level keys", async () => {
    mockResponse([]);
    await invoke("get_entries_by_date_range", {
      startDate: "2026-12-21",
      endDate: "2026-12-27",
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/get_entries_by_date_range");
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body)).toEqual({
      start_date: "2026-12-21",
      end_date: "2026-12-27",
    });
  });

  it("leaves nested objects untouched (already snake_case)", async () => {
    mockResponse({ id: 1 });
    await invoke("create_entry", {
      entry: { meal_option_id: 5, slot_type: "lunch" },
    });

    const [, options] = fetchMock.mock.calls[0];
    expect(JSON.parse(options.body)).toEqual({
      entry: { meal_option_id: 5, slot_type: "lunch" },
    });
  });

  it("returns the JSON payload on success", async () => {
    mockResponse([{ id: 7, name: "frittata" }]);
    const result = await invoke("get_all_tags");
    expect(result).toEqual([{ id: 7, name: "frittata" }]);
  });

  it("throws ApiError-shaped payloads ({type, message}) like Tauri rejects", async () => {
    const apiError = { type: "NotFound", message: "Entry not found" };
    mockResponse(apiError);

    await expect(invoke("get_entry_by_id", { id: 999 })).rejects.toEqual(apiError);
  });

  it("throws on non-2xx HTTP responses", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
    });

    await expect(invoke("get_all_tags")).rejects.toThrow(/harness request failed: 500/);
  });

  it("sends an empty object when no args are given", async () => {
    mockResponse([]);
    await invoke("get_all_templates");

    const [, options] = fetchMock.mock.calls[0];
    expect(JSON.parse(options.body)).toEqual({});
  });
});