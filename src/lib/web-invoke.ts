// Browser shim for `@tauri-apps/api/core`'s `invoke`, used ONLY by the web
// test harness build (vite.config.web.ts aliases the Tauri module to this
// file). It forwards command calls to the web-harness HTTP server
// (POST /api/<command>) which runs the same Rust logic as the Tauri commands.
//
// Key conversion mirrors Tauri: top-level camelCase argument keys are
// converted to snake_case for the Rust side. Nested objects pass through
// unchanged (their fields are already snake_case, matching the Rust models).

type Args = Record<string, unknown>;

function camelToSnake(key: string): string {
  return key.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase());
}

export async function invoke<T>(cmd: string, args?: Args): Promise<T> {
  const payload: Args = {};
  for (const [key, value] of Object.entries(args ?? {})) {
    payload[camelToSnake(key)] = value;
  }

  const response = await fetch(`/api/${cmd}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(`harness request failed: ${response.status} ${response.statusText}`);
  }

  const json = await response.json();

  // The harness serializes ApiResult<T> transparently: success values pass
  // through, errors arrive as { type, message } (ApiError's serde shape).
  // Tauri rejects the invoke promise on command errors; mimic that here.
  if (
    json &&
    typeof json === "object" &&
    "message" in json &&
    "type" in json
  ) {
    throw json;
  }

  return json as T;
}