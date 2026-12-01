/** WebAssembly imported as a compiled module (`?module`), the way a Cloudflare Worker loads it (lib/share/render). */
declare module "*.wasm?module" {
  const module: WebAssembly.Module;
  export default module;
}
