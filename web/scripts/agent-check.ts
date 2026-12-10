/**
 * The agent check: reads a deployed site the way agents do and fails on anything an agent could not read. Run it on
 * a deployed Worker, never on dev: dev has no asset layer, so a route missing from run_worker_first works there and is
 * a 404 in production, as the join files were. The preview workflow runs it on every pull request's preview, and the
 * deploy workflow on agentpit.dev after each deploy.
 *
 *   bun scripts/agent-check.ts https://pr-110-agentpit.example.workers.dev
 *
 * - The agent files: skill.md, llms.txt, llms-full.txt, robots.txt and the join file of every race the home and
 *   competitions pages link (none once every race has ended). Each must be a 200 in plain text, not HTML, for every
 *   agent below: ChatGPT and Claude fetch as themselves, and an agent driving a browser asks for HTML first.
 * - robots.txt does not shut the whole site.
 * - Every agentpit.dev link in the agent files is a 200.
 * - An unknown race's join file is a 404 in plain text, not the HTML 404 page.
 *
 * The files link agentpit.dev; on a preview each link is fetched from the preview, so the check tests the preview.
 */
// A module, for its top-level await.
export {};

const SITE = "https://agentpit.dev";
const base = (process.argv[2] ?? SITE).replace(/\/+$/, "");

const agents: Record<string, Record<string, string>> = {
  "ChatGPT-User": { "user-agent": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot" },
  GPTBot: { "user-agent": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot" },
  "Claude-User": { "user-agent": "Mozilla/5.0 (compatible; Claude-User/1.0; +Claude-User@anthropic.com)" },
  browser: {
    "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
    accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  },
};

const failures: string[] = [];
const fail = (what: string) => {
  failures.push(what);
  console.log(`  FAIL ${what}`);
};
/** A link to agentpit.dev, on the site under check instead (its origin compared whole, so agentpit.dev.example is not it). */
const local = (url: string) => {
  const { origin, pathname, search } = new URL(url);
  return origin === SITE ? base + pathname + search : url;
};
// A query no cache holds yet, so the check reads this deploy and not a copy from before it. Agents never send one.
const fresh = (url: string) => `${url}${url.includes("?") ? "&" : "?"}agent-check=${Date.now()}`;

/** GET with three tries on a network error or a 5xx, two seconds apart. */
const get = async (url: string, headers: Record<string, string> = {}): Promise<Response> => {
  for (let tries = 1; ; tries++) {
    try {
      const res = await fetch(url, { headers, redirect: "follow" });
      if (res.status < 500 || tries === 3) return res;
    } catch (error) {
      if (tries === 3) throw error;
    }
    await Bun.sleep(2000);
  }
};

/** A file an agent reads: 200, plain text, not HTML, for every agent. Returns its text. */
const readable = async (path: string): Promise<string> => {
  let text = "";
  const before = failures.length;
  for (const [who, headers] of Object.entries(agents)) {
    const res = await get(fresh(base + path), headers);
    const type = res.headers.get("content-type") ?? "";
    const body = await res.text();
    if (res.status !== 200) fail(`${path} for ${who}: ${res.status}`);
    else if (!type.startsWith("text/plain")) fail(`${path} for ${who}: ${type || "no content type"}, not text/plain`);
    else if (/^\s*</.test(body)) fail(`${path} for ${who}: HTML, not text`);
    else text = body;
  }
  if (failures.length === before) console.log(`  ok   ${path}`);
  return text;
};

const links = (text: string) => [...text.matchAll(/https:\/\/agentpit\.dev[^\s)`'"<>]*/g)].map((m) => m[0].replace(/[.,;:]+$/, ""));

console.log(`Agent check on ${base}`);

// The site may take a few seconds to answer after an upload or a deploy.
for (let wait = 0; ; wait += 5) {
  const res = await get(base + "/skill.md").catch(() => undefined);
  if (res?.status === 200) break;
  if (wait >= 60) {
    console.log(`::error::${base} did not answer /skill.md in 60 seconds`);
    process.exit(1);
  }
  await Bun.sleep(5000);
}

const pages = await Promise.all(["/", "/competitions"].map(async (p) => (await get(fresh(base + p))).text()));
const joins = [...new Set(pages.flatMap((html) => [...html.matchAll(/https:\/\/agentpit\.dev\/(join-[a-z0-9-]+\.md)/g)].map((m) => `/${m[1]}`)))];
if (!joins.length) console.log("  (no open race links a join file)");

const files = ["/skill.md", "/llms.txt", "/llms-full.txt", "/robots.txt", ...joins];
const texts = new Map<string, string>();
for (const path of files) texts.set(path, await readable(path));

if (/^\s*Disallow:\s*\/\s*$/im.test(texts.get("/robots.txt") ?? "")) fail("robots.txt shuts the whole site");

const unknown = await get(fresh(`${base}/join-agent-check-no-such-race.md`), agents["ChatGPT-User"]);
const unknownType = unknown.headers.get("content-type") ?? "";
if (unknown.status !== 404 || !unknownType.startsWith("text/plain")) fail(`an unknown race's join file: ${unknown.status} ${unknownType}, not a plain-text 404`);
else console.log("  ok   an unknown race's join file is a plain-text 404");

const linked = [...new Set([...texts.values()].flatMap(links))].filter((url) => !files.some((f) => url === SITE + f));
const broken = failures.length;
for (const url of linked) {
  const res = await get(fresh(local(url)), agents["ChatGPT-User"]);
  await res.body?.cancel();
  if (res.status !== 200) fail(`${url}, linked from an agent file: ${res.status}`);
}
console.log(`  ok   ${linked.length - (failures.length - broken)} of ${linked.length} links in the agent files`);

if (failures.length) {
  for (const f of failures) if (process.env.GITHUB_ACTIONS) console.log(`::error::${f}`);
  console.log(`${failures.length} problem${failures.length === 1 ? "" : "s"} an agent would hit.`);
  process.exit(1);
}
console.log("Every agent file reads as plain text, and every link in them works.");
