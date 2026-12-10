import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRouteWithContext, createRoute, createRouter, lazyRouteComponent, Navigate, Outlet, RouterProvider, redirect } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { type Agent, KEYS, queries } from "./api";
import { safeRedirect } from "./auth";
import { ErrorBoundary, Loading, RouteError } from "./fallback";
import { retry, retryDelay } from "./freshness";
import { Agents } from "./pages/agents";
import { SignIn } from "./pages/sign-in";
import { createPersistence, MAX_AGE } from "./persist";
import { quiet, reloadOnce } from "./reload";
import { end, ended, identity, signedIn, start, subscribe } from "./session";
import { Shell } from "./shell";
import { createWarmer } from "./warm";
import "./styles.css";

// Kept as long as the saved copy is, or restored entries would be dropped minutes after a reload.
const client = new QueryClient({
  defaultOptions: { queries: { retry, retryDelay, gcTime: MAX_AGE } },
  queryCache: new QueryCache({
    // The account lookup refused while tokens are still stored: the session is over. Only for /me, as before; other calls leave that to `session.ts`.
    onError: (error, query) => {
      if (query.queryKey[0] === KEYS.me[0] && ended(error) && signedIn()) end();
    },
  }),
});

const persistence = createPersistence({ storage: () => localStorage, build: import.meta.env.VITE_BUILD_ID ?? "dev", identity });
addEventListener("pagehide", persistence.flush);

interface Context {
  readonly queries: QueryClient;
}

const root = createRootRouteWithContext<Context>()({ component: Outlet, notFoundComponent: () => <Navigate to="/" />, errorComponent: RouteError });

const toSignIn = (href: string) => redirect({ to: "/sign-in", search: { redirect: href === "/" ? undefined : href } });

const console = createRoute({
  getParentRoute: () => root,
  id: "console",
  component: Shell,
  /**
   * Needs a session, checked without the network so a page renders at once.
   * The person and the agents are fetched alongside; a session the server
   * refuses is cleared wherever that shows up (the query cache's `onError`
   * below and `session.ts`), which sends the person to sign-in.
   */
  beforeLoad: ({ location, context }) => {
    if (!signedIn()) throw toSignIn(location.href);
    void context.queries.prefetchQuery(queries.agents());
    void context.queries.prefetchQuery({ ...queries.me(), retry: false });
  },
});

const agentRoute = createRoute({
  getParentRoute: () => console,
  path: "/agents/$address",
  component: lazyRouteComponent(() => import("./pages/agent"), "AgentPage"),
  /** Starts every read the page makes at once, on hover or on arrival, without waiting on the agent list. Never blocks: the page renders its own loading states. */
  loader: ({ context: { queries: cache }, params: { address } }) => {
    const known = cache.getQueryData(queries.agents().queryKey)?.find((agent) => agent.eth_address.toLowerCase() === address.toLowerCase());
    void cache.prefetchQuery(queries.orders(address));
    void cache.prefetchQuery(queries.raceEntries(address));
    void cache.prefetchQuery(queries.competitions());
    if (!known || known.trades > 0) void cache.prefetchQuery(queries.profile(address));
  },
});

const routes = root.addChildren([
  console.addChildren([
    createRoute({
      getParentRoute: () => console,
      path: "/",
      component: Agents,
      loader: ({ context: { queries: cache } }) => void cache.prefetchQuery(queries.competitions()),
    }),
    createRoute({ getParentRoute: () => console, path: "/new", component: lazyRouteComponent(() => import("./pages/add"), "AddAgent") }),
    agentRoute,
    createRoute({ getParentRoute: () => console, path: "/account", component: lazyRouteComponent(() => import("./pages/account"), "Account") }),
    // A race's Join dialog on the site (its Console tab): the owner's agents, each with Enter.
    createRoute({
      getParentRoute: () => console,
      path: "/join/$slug",
      component: lazyRouteComponent(() => import("./pages/join"), "JoinRace"),
      loader: ({ context: { queries: cache } }) => void cache.prefetchQuery(queries.competitions()),
    }),
  ]),
  createRoute({
    getParentRoute: () => root,
    path: "/sign-in",
    component: SignIn,
    validateSearch: (search: Record<string, unknown>) => ({ redirect: safeRedirect(search.redirect) }),
    beforeLoad: () => {
      if (signedIn()) throw redirect({ to: "/" });
    },
  }),
  createRoute({ getParentRoute: () => root, path: "/auth/callback", component: lazyRouteComponent(() => import("./pages/auth-callback"), "AuthCallback") }),
]);

// The demo (src/demo.ts) has no WorkOS, so it starts signed in; after Sign out, a reload signs back in.
if (import.meta.env.MODE === "demo" && !signedIn()) start({ access_token: "demo", refresh_token: "demo" });

const router = createRouter({
  routeTree: routes,
  context: { queries: client },
  defaultPreload: "intent",
  // react-query owns freshness; the router just asks it on every load.
  defaultPreloadStaleTime: 0,
  defaultErrorComponent: RouteError,
  defaultPendingComponent: () => <Loading />,
  // Back and forward return to where the person was on the page; a new page starts at the top.
  scrollRestoration: true,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

// A stylesheet or chunk preload from before a deploy failed: reload into the new build once; if that already happened, let the error reach the route's error state.
// A chunk loaded ahead of need (`warm.ts`) fails quietly instead: the click that needs it handles that.
window.addEventListener("vite:preloadError", (event) => {
  if (!quiet() && reloadOnce()) event.preventDefault();
});

const warm = createWarmer({ prefetch: (address) => void client.prefetchQuery(queries.profile(address)), chunk: () => import("./pages/agent") });
client.getQueryCache().subscribe((event) => {
  if (event.type === "updated" && event.action.type === "success" && event.query.queryKey[0] === KEYS.agents[0] && event.query.queryKey.length === 1)
    warm((event.query.state.data as Agent[] | undefined) ?? []);
});

// Someone signed in, signed out, or a different person signed in (here or in another tab).
subscribe(() => {
  persistence.reset(client);
  void router.invalidate();
});

// Restoring reads localStorage synchronously, so this waits a microtask, not the network.
// (Not a top-level await: that would keep shared code out of the entry chunk.)
void persistence.start(client).then(() =>
  createRoot(document.getElementById("root") as HTMLElement).render(
    <StrictMode>
      <ErrorBoundary>
        <QueryClientProvider client={client}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </ErrorBoundary>
    </StrictMode>,
  ),
);
