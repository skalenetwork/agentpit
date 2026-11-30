import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** Names this build, so a browser never reads a cache saved by an older one (`src/persist.ts`). */
const BUILD_ID = Date.now().toString(36);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { "import.meta.env.VITE_BUILD_ID": JSON.stringify(BUILD_ID) },
  server: { port: 5173, strictPort: true },
  build: { cssTarget: ["chrome123", "edge123", "firefox120", "safari17.5"], assetsInlineLimit: 0 },
});
