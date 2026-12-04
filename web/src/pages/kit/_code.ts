/**
 * Formats Astro component calls for the kit's "Show code" rows, so a specimen and the code under it come from the same
 * props and cannot drift. Not a route (the leading underscore), and never read by Tailwind or the class gate.
 *
 *   tag("Button", { tone: "primary", size: "sm", href: "/sign-in" }, "Sign in")
 *     -> <Button tone="primary" size="sm" href="/sign-in">Sign in</Button>
 *   tag("Badge", { rank: 1 })                         -> <Badge rank={1} />
 *   tag("Card", { size: "card", figure: { value: "+12%" } }) -> <Card size="card" figure={{ value: "+12%" }} />
 */

/** A prop value as JavaScript: strings quoted, objects as { key: "v" }, arrays as [a, b]. */
function js(value: unknown): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean" || value === null) return String(value);
  if (Array.isArray(value)) return `[${value.map(js).join(", ")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
    if (!entries.length) return "{}";
    return `{ ${entries.map(([k, v]) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${js(v)}`).join(", ")} }`;
  }
  throw new Error(`kit: cannot print the prop value ${String(value)}`);
}

/** One prop: a="x" for a string, a bare name for true, a={…} for anything else. undefined and false are left out. */
function attribute(name: string, value: unknown): string | null {
  if (value === undefined || value === false) return null;
  if (value === true) return name;
  if (typeof value === "string" && !value.includes('"')) return `${name}="${value}"`;
  return `${name}={${js(value)}}`;
}

const indent = (text: string) =>
  text
    .split("\n")
    .map((line) => (line ? `  ${line}` : line))
    .join("\n");

/**
 * One component or element call. Text children stay on the line; children that are markup (they start with "<") go on
 * their own lines, indented.
 */
export function tag(name: string, props: Readonly<Record<string, unknown>> = {}, children?: string): string {
  const attrs = Object.entries(props)
    .map(([k, v]) => attribute(k, v))
    .filter((a): a is string => a !== null);
  const open = attrs.length ? `<${name} ${attrs.join(" ")}` : `<${name}`;
  if (children === undefined || children === "") return `${open} />`;
  if (children.startsWith("<")) return `${open}>\n${indent(children)}\n</${name}>`;
  return `${open}>${children}</${name}>`;
}

/** Calls one per line. */
export function lines(...calls: string[]): string {
  return calls.join("\n");
}
