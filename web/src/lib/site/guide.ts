/**
 * A guide's Markdown (content/guides/*.md, the one source the live page and its FAQ schema read) as structure for the
 * guide pages (/guides/<slug>): the answer-first lead, then each `## ` section as blocks in order. Paragraphs, a
 * numbered list (steps: "**Title.** body"), a bulleted list ("term: body"), questions ("**Question?** answer") and code
 * fences. Inline runs keep `code`, **strong** and [links](href). No class names.
 */
export type Run = { kind: "text" | "code" | "strong"; text: string } | { kind: "link"; text: string; href: string };
export type Block =
  | { kind: "para"; runs: Run[] }
  | { kind: "steps"; items: { title: string; body: Run[] }[] }
  | { kind: "list"; items: { term: Run[]; body: Run[] }[] }
  | { kind: "faq"; items: { q: string; a: Run[] }[] }
  | { kind: "code"; code: string };
export interface Section {
  heading: string;
  blocks: Block[];
}

/** Inline Markdown: `code`, **strong** and [text](href); everything else is text. */
export const inline = (text: string): Run[] => {
  const runs: Run[] = [];
  const pattern = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)]+)\)/g;
  let at = 0;
  for (const m of text.matchAll(pattern)) {
    if (m.index > at) runs.push({ kind: "text", text: text.slice(at, m.index) });
    if (m[1] !== undefined) runs.push({ kind: "code", text: m[1] });
    else if (m[2] !== undefined) runs.push({ kind: "strong", text: m[2] });
    else if (m[3] !== undefined && m[4] !== undefined) runs.push({ kind: "link", text: m[3], href: m[4] });
    at = m.index + m[0].length;
  }
  if (at < text.length) runs.push({ kind: "text", text: text.slice(at) });
  return runs;
};

/** The runs as plain words (for a Row's title or sub, which take a string). */
export const plain = (runs: readonly Run[]) => runs.map((r) => r.text).join("");

const blocksOf = (lines: readonly string[]): Block[] => {
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.startsWith("```")) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !(lines[i] ?? "").startsWith("```")) code.push(lines[i++] ?? "");
      i++;
      blocks.push({ kind: "code", code: code.join("\n") });
      continue;
    }
    if (/^\d+\.\s/.test(line)) {
      const items: { title: string; body: Run[] }[] = [];
      while (i < lines.length && /^\d+\.\s/.test(lines[i] ?? "")) {
        const text = (lines[i++] ?? "").replace(/^\d+\.\s+/, "");
        const m = text.match(/^\*\*(.+?)\*\*\s*(.*)$/);
        items.push(m ? { title: (m[1] ?? "").replace(/\.$/, ""), body: inline(m[2] ?? "") } : { title: text, body: [] });
      }
      blocks.push({ kind: "steps", items });
      continue;
    }
    if (line.startsWith("- ")) {
      const items: { term: Run[]; body: Run[] }[] = [];
      while (i < lines.length && (lines[i] ?? "").startsWith("- ")) {
        const text = (lines[i++] ?? "").slice(2);
        const split = text.indexOf(": ");
        items.push(split > 0 ? { term: inline(text.slice(0, split)), body: inline(text.slice(split + 2)) } : { term: inline(text), body: [] });
      }
      blocks.push({ kind: "list", items });
      continue;
    }
    // A paragraph: its lines up to the next blank line.
    const para: string[] = [];
    while (i < lines.length && (lines[i] ?? "").trim() && !/^(\d+\.\s|- |```)/.test(lines[i] ?? "")) para.push(lines[i++] ?? "");
    const text = para.join(" ");
    const q = text.match(/^\*\*(.+?\?)\*\*\s*(.*)$/);
    const last = blocks.at(-1);
    if (q) {
      const item = { q: q[1] ?? "", a: inline(q[2] ?? "") };
      if (last?.kind === "faq") last.items.push(item);
      else blocks.push({ kind: "faq", items: [item] });
    } else blocks.push({ kind: "para", runs: inline(text) });
  }
  return blocks;
};

/** The guide: the lead (everything before the first section) and its sections. */
export const parse = (markdown: string): { lead: Block[]; sections: Section[] } => {
  const parts = markdown.split(/^## /m);
  const [head = "", ...rest] = parts;
  return {
    lead: blocksOf(head.split("\n")),
    sections: rest.map((part) => {
      const [heading = "", ...lines] = part.split("\n");
      return { heading: heading.trim(), blocks: blocksOf(lines) };
    }),
  };
};
