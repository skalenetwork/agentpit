import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRouteWithContext, createRoute, createRouter, lazyRouteComponent, Navigate, Outlet, RouterProvider, redirect } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { queries } from "./api";
import { safeRedirect } from "./auth";
import { ErrorBoundary, Loading, RouteError } from "./fallback";
import { retry, retryDelay } from "./freshness";
import { Agents } from "./pages/agents";
import { SignIn } from "./pages/sign-in";
import { createPersistence, MAX_AGE } from "./persist";
import { reloadOnce } from "./reload";
import { end, ended, identity, signedIn, subscribe } from "./session";
import { Shell } from "./shell";
import "./styles.css";

// Kept as long as the saved copy is, or restored entries would be dropped minutes after a reload.
const client = new QueryClient({ defaultOptions: { queries: { retry, retryDelay, gcTime: MAX_AGE } } });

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
   * Holds a session, not just a token: the person is looked up (once, then
   * from cache) before any console page renders. A refused session is cleared
   * and goes to sign-in; an API that does not answer lets the page render and
   * recover on its own, since the session may well be fine.
   */
  beforeLoad: async ({ location, context }) => {
    if (!signedIn()) throw toSignIn(location.href);
    void context.queries.prefetchQuery(queries.agents());
    try {
      await context.queries.ensureQueryData({ ...queries.me(), retry: false });
    } catch (error) {
      if (ended(error) || !signedIn()) {
        if (signedIn()) end();
        throw toSignIn(location.href);
      }
    }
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

const router = createRouter({
  routeTree: routes,
  context: { queries: client },
  defaultPreload: "intent",
  // react-query owns freshness; the router just asks it on every load.
  defaultPreloadStaleTime: 0,
  defaultErrorComponent: RouteError,
  defaultPendingComponent: () => <Loading />,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

// A stylesheet or chunk preload from before a deploy failed: reload into the new build once; if that already happened, let the error reach the route's error state.
window.addEventListener("vite:preloadError", (event) => {
  if (reloadOnce()) event.preventDefault();
});

// Someone signed in, signed out, or a different person signed in (here or in another tab).
subscribe(() => {
  persistence.reset(client);
  void router.invalidate();
});

// Restoring reads localStorage synchronously, so this waits a microtask, not the network.
await persistence.start(client);

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
