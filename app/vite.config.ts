import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";

/** Names this build, so a browser never reads a cache saved by an older one (`src/persist.ts`). */
const BUILD_ID = Date.now().toString(36);

/** The API's origin, as `src/session.ts` resolves it; `null` for a relative base, which needs no new connection. */
export const apiOrigin = (base: string | undefined) => {
  try {
    return new URL(base || "http://localhost:8000").origin;
  } catch {
    return null;
  }
};

/** Opens the connection to the API while the app's code is still downloading. `crossorigin`: API calls are CORS requests without cookies. */
const preconnect = (origin: string | null): Plugin => ({
  name: "agentpit-preconnect",
  transformIndexHtml: () => (origin ? [{ tag: "link", attrs: { rel: "preconnect", href: origin, crossorigin: "" }, injectTo: "head-prepend" }] : []),
});

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), preconnect(apiOrigin(loadEnv(mode, process.cwd(), "VITE_").VITE_API_BASE_URL))],
  define: { "import.meta.env.VITE_BUILD_ID": JSON.stringify(BUILD_ID) },
  // The site's public files: the Allo fonts theme.css loads (/fonts/allo), the app icons (/apps) and the favicons.
  publicDir: fileURLToPath(new URL("../web/public", import.meta.url)),
  server: { port: 5173, strictPort: true },
  build: { cssTarget: ["chrome123", "edge123", "firefox120", "safari17.5"], assetsInlineLimit: 0 },
}));
