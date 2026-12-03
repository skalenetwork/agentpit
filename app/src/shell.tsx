import { Outlet, useRouterState } from "@tanstack/react-router";
import { Page } from "./system/Page";

/*
 * The console's frame: the site's own header and footer (the system's Page, its React twin), so the header never changes
 * between the two apps, with New agent as the primary where the site has Join now. Account (and Sign out on it) is a
 * link in My agents' head.
 */

export const Shell = () => {
  const onAgents = useRouterState({ select: ({ location: { pathname } }) => pathname === "/" || pathname === "/new" || pathname.startsWith("/agents/") });
  return (
    <Page current={onAgents} primary={{ label: "New agent", href: "/new" }}>
      <Outlet />
    </Page>
  );
};
