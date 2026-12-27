import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import path from "path";

// Web test harness build: identical to the Tauri frontend build, except
// `@tauri-apps/api/core` is aliased to a fetch-based shim (src/lib/web-invoke.ts)
// so the app runs in a plain browser against the web-harness server
// (src-tauri/src/bin/web_harness.rs). Output goes to dist-web/ to keep the
// Tauri build's dist/ untouched.
export default defineConfig({
    plugins: [react()],

    resolve: {
        alias: {
            "@tauri-apps/api/core": path.resolve(
                __dirname,
                "src/lib/web-invoke.ts"
            ),
        },
    },

    build: {
        outDir: "dist-web",
    },
});