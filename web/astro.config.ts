import cloudflare from "@astrojs/cloudflare";
import { cacheCloudflare } from "@astrojs/cloudflare/cache";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, envField, fontProviders } from "astro/config";
import { basename } from "node:path";
import { routeRules } from "./src/lib/cache";
import { browsers, hash, minified } from "./src/lib/scripts";

const API = "https://api.agentpit.dev";

export default defineConfig({
  site: "https://agentpit.dev",
  env: { schema: { PUBLIC_API_URL: envField.string({ context: "client", access: "public", url: true, default: API }) } },
  adapter: cloudflare({ imageService: "compile", prerenderEnvironment: "node" }),
  session: false,
  cache: { provider: cacheCloudflare() },
  routeRules,
  trailingSlash: "never",
  build: { format: "file", inlineStylesheets: "auto" },
  devToolbar: { enabled: false },
  vite: {
    plugins: [
      tailwindcss(),
      // A page inlines its scripts as `scripts/<file>.js?raw`: served minified, the same text the CSP hashes below.
      {
        name: "agentpit:minified-scripts",
        enforce: "pre",
        load: {
          filter: { id: /\/src\/scripts\/[\w.-]+\.js\?raw$/ },
          handler: (id) => `export default ${JSON.stringify(minified(basename(id.replace(/\?raw$/, ""))))};`,
        },
      },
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
    build: { cssTarget: browsers },
  },
  markdown: { syntaxHighlight: false },
  security: {
    csp: {
      algorithm: "SHA-256",
      scriptDirective: {
        resources: ["'self'", "https://static.cloudflareinsights.com"],
        hashes: [hash("copy.js"), hash("countdown.js"), hash("toc.js"), hash("chips.js"), hash("reveal.js"), hash("field.js"), hash("prompt.js"), hash("tilt.js"), hash("race.js"), hash("studio.js"), hash("tags.js"), hash("short.js"), hash("bets.js"), hash("rows.js"), hash("code-input.js"), hash("glide.js")],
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
