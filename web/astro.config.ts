import cloudflare from "@astrojs/cloudflare";
import { cacheCloudflare } from "@astrojs/cloudflare/cache";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, envField, fontProviders } from "astro/config";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const API = "https://api.agentpit.dev";
const hash = (script: string) =>
  `sha256-${createHash("sha256")
    .update(readFileSync(new URL(`./src/scripts/${script}`, import.meta.url)))
    .digest("base64")}` as const;

export default defineConfig({
  site: "https://agentpit.dev",
  env: { schema: { PUBLIC_API_URL: envField.string({ context: "client", access: "public", url: true, default: API }) } },
  adapter: cloudflare({ imageService: "compile", prerenderEnvironment: "node" }),
  session: false,
  cache: { provider: cacheCloudflare() },
  routeRules: { "/": { maxAge: 60, swr: 300 }, "/sitemap.xml": { maxAge: 300, swr: 3600 }, "/agents": { maxAge: 30, swr: 90 }, "/stats": { maxAge: 30, swr: 90 }, "/agents/[address]": { maxAge: 30, swr: 90 }, "/agents/[address]/avatar.svg": { maxAge: 86400, swr: 604800 }, "/markets": { maxAge: 30, swr: 30 }, "/markets/[tab]": { maxAge: 30, swr: 30 }, "/markets/sports/[...item]": { maxAge: 30, swr: 30 }, "/competitions": { maxAge: 30, swr: 30 }, "/competitions/[slug]": { maxAge: 30, swr: 30 }, "/owners/[name]": { maxAge: 30, swr: 90 }, "/owners/[name]/avatar.svg": { maxAge: 86400, swr: 604800 } },
  trailingSlash: "never",
  build: { format: "file", inlineStylesheets: "auto" },
  devToolbar: { enabled: false },
  vite: {
    plugins: [
      tailwindcss(),
      // The share renderer (lib/share/render) imports its WebAssembly as `?module`, the only way a Worker takes it, and
      // only the Worker's build knows that import. The pages' link previews (pages/og) are drawn at build, where pages
      // prerender in Node: there the same import compiles the file itself.
      {
        name: "agentpit:wasm-module-in-node",
        enforce: "pre",
        applyToEnvironment: (environment) => environment.name === "prerender",
        load: {
          filter: { id: /\.wasm\?module$/ },
          handler: (id) => `import { readFileSync } from "node:fs";\nexport default new WebAssembly.Module(readFileSync(${JSON.stringify(id.replace(/\?module$/, ""))}));`,
        },
      },
    ],
    build: { cssTarget: ["chrome123", "edge123", "firefox120", "safari17.5"] },
  },
  markdown: { syntaxHighlight: false },
  security: {
    csp: {
      algorithm: "SHA-256",
      scriptDirective: {
        resources: ["'self'", "https://static.cloudflareinsights.com"],
        hashes: [hash("copy.js"), hash("countdown.js"), hash("toc.js"), hash("chips.js"), hash("reveal.js"), hash("field.js"), hash("prompt.js"), hash("tilt.js"), hash("race.js"), hash("studio.js"), hash("tags.js"), hash("short.js")],
      },
      directives: [
        "default-src 'self'",
        "img-src 'self' data: https://polymarket-upload.s3.us-east-2.amazonaws.com",
        "font-src 'self'",
        "connect-src 'self' https://cloudflareinsights.com",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ],
    },
  },
  fonts: [
    {
      provider: fontProviders.fontsource(),
      name: "Geist Mono",
      cssVariable: "--font-geist-mono",
      weights: [400],
      subsets: ["latin"],
      styles: ["normal"],
      fallbacks: ["ui-monospace", "monospace"],
    },
  ],
});
