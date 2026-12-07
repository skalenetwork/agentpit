/** WebAssembly imported as a compiled module (`?module`), the way a Cloudflare Worker loads it (lib/share/render). */
declare module "*.wasm?module" {
  const module: WebAssembly.Module;
  export default module;
}

/** workerd's own module, of which lib/upstream takes only waitUntil (the project has no Workers types). */
declare module "cloudflare:workers" {
  export function waitUntil(promise: Promise<unknown>): void;
}
