import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { API } from "../playwright.config";

const MOCK = `http://localhost:${API}`;
const ADDRESS = "0xD3298AEeb7A637e892E9357453DEC14BE1677C13";
const FRESH = "0x1111111111111111111111111111111111111111";

const mock = (request: APIRequestContext, change: Record<string, unknown>) => request.post(`${MOCK}/__mock`, { data: change });
const counters = async (request: APIRequestContext) => (await (await request.get(`${MOCK}/__mock`)).json()) as { refreshes: number; hits: Record<string, number> };

/** Signs in through the API and puts the tokens where the console keeps them, for tests about what comes after. */
const signIn = async (page: Page, request: APIRequestContext) => {
  const tokens = await (await request.post(`${MOCK}/auth/session`, { data: { email: "owner@example.com", code: "123456" } })).json();
  await page.goto("/sign-in");
  await page.evaluate(({ access_token, refresh_token }) => {
    localStorage.setItem("agentpit.access_token", access_token);
    localStorage.setItem("agentpit.refresh_token", refresh_token);
  }, tokens);
};

test.beforeEach(async ({ request }) => {
  await mock(request, { reset: true });
});

test("sign in, see the agents, open one", async ({ page, request }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in/);
  await page.getByLabel("Email").fill("owner@example.com");
  await page.getByRole("button", { name: "Continue" }).click();
  // The code checks itself once whole. A wrong one is cleared for the next try, its error kept, the field still focused.
  const code = page.getByLabel("6-digit code");
  await code.fill("000000");
  await expect(page.getByText("That code is wrong or expired.")).toBeVisible();
  await expect(code).toHaveValue("");
  await expect(code).toBeFocused();
  // The right one spaced, as an email gives it, put in without a paste (a keyboard's clipboard chip, a drop).
  await code.fill("123 456");

  await expect(page.getByRole("heading", { name: "My agents" })).toBeVisible();
  const agent = page.getByRole("link", { name: /ivenster/ });
  await expect(agent).toBeVisible();

  // Idle time, or else hovering, starts the agent page's reads before the click.
  await agent.hover();
  await expect.poll(async () => (await counters(request)).hits[`GET /agents/${ADDRESS}`] ?? 0).toBeGreaterThan(0);
  await agent.click();
  await expect(page).toHaveURL(new RegExp(`/agents/${ADDRESS}`));
  await expect(page.getByText("Will FC Twente win on 2026-10-22?")).toBeVisible();
});

test("an API returning 5xx shows why, then recovers without a reload", async ({ page, request }) => {
  await signIn(page, request);
  await mock(request, { mode: "5xx" });
  await page.goto("/account");
  await expect(page.getByRole("alert")).toContainText("having trouble");
  await mock(request, { mode: "ok" });
  await expect(page.getByRole("heading", { name: "Account", exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("an unreachable API shows why, keeps the session, and recovers without a reload", async ({ page, request }) => {
  await signIn(page, request);
  await page.route(`${MOCK}/me/**`, (route) => route.abort("connectionrefused"));
  await page.route(`${MOCK}/me`, (route) => route.abort("connectionrefused"));
  await page.goto("/");
  await expect(page.getByRole("alert").or(page.getByText("Could not load your agents."))).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("agentpit.refresh_token"))).not.toBeNull();
  await page.unrouteAll();
  await expect(page.getByRole("link", { name: /ivenster/ })).toBeVisible();
});

test("an expired token is renewed once and the page carries on", async ({ page, request }) => {
  await signIn(page, request);
  await page.goto("/");
  await expect(page.getByRole("link", { name: /ivenster/ })).toBeVisible();
  await mock(request, { expire: true });
  await page.goto("/account");
  await expect(page.getByRole("heading", { name: "Account", exact: true })).toBeVisible();
  // A saved copy of the account can show before the renewed call lands.
  await expect.poll(async () => (await counters(request)).refreshes).toBe(1);
  await page.waitForTimeout(1000);
  expect((await counters(request)).refreshes).toBe(1);
});

test("a refused session signs out to sign-in, keeping the way back, with no loop", async ({ page, request }) => {
  await signIn(page, request);
  await mock(request, { expire: true, refresh: "refuse" });
  await page.goto(`/agents/${ADDRESS}`);
  await expect(page).toHaveURL(/\/sign-in\?redirect=%2Fagents%2F0x/);
  await expect(page.getByLabel("Email")).toBeVisible();
  expect(await page.evaluate(() => [localStorage.getItem("agentpit.access_token"), localStorage.getItem("agentpit.refresh_token")])).toEqual([null, null]);
  const before = (await counters(request)).hits["GET /me"] ?? 0;
  await page.waitForTimeout(2000);
  expect((await counters(request)).hits["GET /me"] ?? 0).toBe(before);
});

test("two tabs with an expired token renew it once between them", async ({ context, page, request }) => {
  await signIn(page, request);
  const other = await context.newPage();
  await mock(request, { expire: true });
  await Promise.all([page.goto("/account"), other.goto("/account")]);
  await expect(page.getByRole("heading", { name: "Account", exact: true })).toBeVisible();
  await expect(other.getByRole("heading", { name: "Account", exact: true })).toBeVisible();
  await expect.poll(async () => (await counters(request)).refreshes).toBe(1);
  await page.waitForTimeout(1000);
  expect((await counters(request)).refreshes).toBe(1);
});

test("the agents show without waiting for the account", async ({ page, request }) => {
  await signIn(page, request);
  await page.route(`${MOCK}/me`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 10_000));
    await route.continue().catch(() => undefined);
  });
  await page.goto("/");
  await expect(page.getByRole("link", { name: /ivenster/ })).toBeVisible({ timeout: 5000 });
});

test("a return visit shows the last agents at once, marked as refreshing until the API answers", async ({ page, request }) => {
  await signIn(page, request);
  await page.goto("/");
  await expect(page.getByRole("link", { name: /ivenster/ })).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("agentpit.cache")?.includes("ivenster") ?? false)).toBe(true);

  await mock(request, { mode: "slow" });
  await page.reload();
  await expect(page.getByRole("link", { name: /ivenster/ })).toBeVisible({ timeout: 3000 });
  await expect(page.locator("[data-refreshing]").first()).toBeVisible();

  await mock(request, { mode: "ok" });
  await expect(page.locator("[data-refreshing]")).toHaveCount(0, { timeout: 40_000 });
});

test("a return visit to an agent shows its last numbers at once, marked as refreshing", async ({ page, request }) => {
  await signIn(page, request);
  await page.goto(`/agents/${ADDRESS}`);
  await expect(page.getByText("Will FC Twente win on 2026-10-22?")).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("agentpit.cache")?.includes('"profile"') ?? false)).toBe(true);

  await mock(request, { mode: "slow" });
  await page.reload();
  await expect(page.getByText("Will FC Twente win on 2026-10-22?")).toBeVisible({ timeout: 3000 });
  await expect(page.locator("header[data-refreshing]")).toBeVisible();
  await mock(request, { mode: "ok" });
});

test("a deleted agent leaves at once and comes back if the server refuses", async ({ page, request }) => {
  await signIn(page, request);
  const newbie = page.getByRole("link", { name: /newbie/ });
  for (const writes of ["refuse", "slow"] as const) {
    await page.goto(`/agents/${FRESH}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("newbie");
    await mock(request, { writes });
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByRole("button", { name: "Delete agent" }).click();
    await expect(page).toHaveURL(/\/$/, { timeout: 1000 });
    await expect(page.getByRole("link", { name: /ivenster/ })).toBeVisible();
    await expect(newbie).toHaveCount(0, { timeout: 1000 });
    if (writes === "refuse") await expect(newbie).toBeVisible({ timeout: 8000 });
  }
  await page.waitForTimeout(4000);
  await expect(newbie).toHaveCount(0);
});

test("signing out forgets the saved agents", async ({ page, request }) => {
  await signIn(page, request);
  await page.goto("/");
  await expect(page.getByRole("link", { name: /ivenster/ })).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("agentpit.cache") !== null)).toBe(true);
  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => localStorage.getItem("agentpit.cache"))).toBeNull();
});

test("a rename shows at once and is undone if the server refuses it", async ({ page, request }) => {
  await signIn(page, request);
  await page.goto(`/agents/${ADDRESS}`);
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveText("ivenster");

  await mock(request, { writes: "slow" });
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Scout");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(title).toHaveText("Scout", { timeout: 1000 });
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0, { timeout: 6000 });

  await mock(request, { writes: "refuse" });
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Taken");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(title).toHaveText("Taken", { timeout: 1000 });
  await expect(page.getByText("That name is taken.")).toBeVisible({ timeout: 6000 });
  await expect(title).toHaveText("Scout");
});

test("signing out in one tab signs out the other", async ({ context, page, request }) => {
  await signIn(page, request);
  const other = await context.newPage();
  await other.goto("/");
  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(other).toHaveURL(/\/sign-in/);
});

test("the add page notices a new agent within seconds", async ({ page, request }) => {
  await mock(request, { agents: 1 });
  await signIn(page, request);
  await page.goto("/new");
  await expect(page.getByRole("heading", { name: "Add an agent" })).toBeVisible();
  await mock(request, { agents: 2 });
  await expect(page.getByRole("heading", { name: /is connected/ })).toBeVisible({ timeout: 8000 });
});

test("an API that never answers times out, says so, and recovers without a reload", async ({ page, request }) => {
  test.setTimeout(90_000);
  await signIn(page, request);
  await mock(request, { mode: "slow" });
  await page.goto("/account");
  await expect(page.getByRole("alert")).toContainText("taking too long", { timeout: 40_000 });
  await mock(request, { mode: "ok" });
  await expect(page.getByRole("heading", { name: "Account", exact: true })).toBeVisible({ timeout: 40_000 });
});

test("the agent page is fetched ahead of the click, and a chunk that fails then reloads nothing", async ({ page, request }) => {
  await signIn(page, request);
  let refused = 0;
  await page.route(/\/assets\/agent-[^/]+\.js$/, (route) => (refused++ === 0 ? route.fulfill({ status: 404, body: "" }) : route.continue()));
  const loads: number[] = [];
  page.on("load", () => loads.push(Date.now()));
  await page.goto("/");
  await expect(page.getByRole("link", { name: /ivenster/ })).toBeVisible();
  // Idle time asks for the chunk and the profile with no click.
  await expect.poll(() => refused).toBeGreaterThan(0);
  await expect.poll(async () => (await counters(request)).hits[`GET /agents/${ADDRESS}`] ?? 0).toBeGreaterThan(0);
  await page.waitForTimeout(1000);
  expect(loads).toHaveLength(1);
});

test("a route chunk gone after a deploy reloads the page once into the new build", async ({ page, request }) => {
  await signIn(page, request);
  // Gone until the page reloads; the quiet fetch ahead of the click finds it gone too.
  let gone = true;
  let clicked = false;
  await page.route(/\/assets\/agent-[^/]+\.js$/, (route) => (gone ? route.fulfill({ status: 404, headers: { "Cache-Control": "no-store" }, body: "" }) : route.continue()));
  page.on("request", (sent) => {
    if (clicked && sent.isNavigationRequest()) gone = false;
  });
  await page.goto("/");
  await expect(page.getByRole("link", { name: /ivenster/ })).toBeVisible();
  const reloaded = page.waitForEvent("load");
  clicked = true;
  await page.getByRole("link", { name: /ivenster/ }).click();
  await reloaded;
  await expect(page.getByText("Will FC Twente win on 2026-10-22?")).toBeVisible();
});

test("a route chunk that stays gone after that reload offers a reload instead of looping", async ({ page, request }) => {
  await signIn(page, request);
  await page.route(/\/assets\/agent-[^/]+\.js$/, (route) => route.fulfill({ status: 404, body: "" }));
  await page.goto("/");
  await page.getByRole("link", { name: /ivenster/ }).click();
  await expect(page.getByRole("alert")).toContainText("AgentPit was updated", { timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
  const loads: number[] = [];
  page.on("load", () => loads.push(Date.now()));
  await page.waitForTimeout(3000);
  expect(loads).toEqual([]);
});

test("the page opens its connection to the API before the app's code runs", async ({ page }) => {
  await page.goto("/sign-in");
  expect(await page.locator('head link[rel="preconnect"]').getAttribute("href")).toBe(MOCK);
});
