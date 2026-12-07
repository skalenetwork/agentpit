/**
 * Page, the console's twin of the site's Page.astro: the same header, main column and footer from the same recipe and
 * sheet (Page.ts, Page.css), so moving between the site and the console the header never changes. The same capsule,
 * logo, nav and order: the site's three links, then My agents in the site's own spot (through the router here, current
 * on the console's screens), then the primary, sm in the header and lg in the phone menu, as the site's Join now. Below
 * md the same ✕/☰ toggle opens the same menu. Sky off, the page column; the footer is the site's, every link absolute.
 *
 *   <Page current={onAgents} primary={{ label: "New agent", href: "/new" }}>…</Page>
 */
import { links, ORIGIN, site } from "@agentpit/brand/site";
import { page } from "@agentpit/brand/system/components/Page.ts";
import logo from "@agentpit/brand/system/logo.svg?raw";
import skale from "@agentpit/brand/system/skale.svg?raw";
import { Menu, X } from "lucide-react";
import { type ReactNode, type SVGProps, useLayoutEffect } from "react";
import { markShort } from "../short";
import { Button } from "./Button";
import { Sheet } from "./Sheet";

export interface PageProps {
  /** My agents is the page on screen (the console's own screens). */
  readonly current: boolean;
  /** The header's primary, in Join now's place: sm in the header, lg at the foot of the phone menu. */
  readonly primary: { readonly label: string; readonly href: string };
  readonly children?: ReactNode;
}

// The marks inline, as the site's SVG components render them: the file's own <svg> (its viewBox and fill) carrying the
// part's classes, so the recipe sizes the svg itself. Our own files from @agentpit/brand, never user input.
const inline = (raw: string) => {
  const svg = raw.trim();
  const open = /^<svg\b[^>]*>/.exec(svg)?.[0] ?? "";
  const attr = (name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(open)?.[1];
  return { viewBox: attr("viewBox"), fill: attr("fill"), inner: { __html: svg.slice(open.length).replace(/<\/svg>$/, "") } };
};
const marks = { logo: inline(logo), skale: inline(skale) };
type MarkProps = Omit<SVGProps<SVGSVGElement>, "viewBox" | "fill" | "children" | "dangerouslySetInnerHTML"> & { readonly mark: keyof typeof marks };
const Mark = ({ mark, ...rest }: MarkProps) => (
  // biome-ignore lint/security/noDangerouslySetInnerHtml: the marks are the repo's own SVG files, read at build time.
  <svg viewBox={marks[mark].viewBox} fill={marks[mark].fill} {...rest} dangerouslySetInnerHTML={marks[mark].inner} />
);

const p = page({ sky: false, column: "page" });
const { home, nav, cta, footer, legal } = links({ origin: ORIGIN });

export const Page = ({ current, primary, children }: PageProps) => {
  const year = new Date().getFullYear();
  // A page too short to scroll is marked on the root, so Page.css keeps its header the open bar (short.ts).
  useLayoutEffect(markShort, []);
  return (
    <>
      <a className={p.skip.className} href="#main">
        Skip to content
      </a>

      {/* A full-width bar at the top that folds into a floating glass capsule over the first 80px of scroll. */}
      <header className={p.bar.className} {...p.bar.hooks}>
        <div className={p.capsule.className} {...p.capsule.hooks}>
          <a className={p.logo.className} href={home} aria-label={site.name} {...p.logo.hooks}>
            <Mark mark="logo" className={p.mark.className} aria-hidden="true" />
          </a>
          <div className={p.end.className}>
            <nav className={p.nav.className} aria-label="Site">
              {nav.map((link) => (
                <Button key={link.href} tone="nav" size="sm" href={link.href}>
                  {link.label}
                </Button>
              ))}
            </nav>
            <div className={p.actions.className}>
              <Button tone="nav" size="sm" href="/" aria-current={current ? "page" : undefined}>
                {cta.label}
              </Button>
              <Button tone="primary" size="sm" href={primary.href}>
                {primary.label}
              </Button>
            </div>
            <div className={p.toggle.className}>
              <Button tone="ghost" size="sm" icon label="Menu" popoverTarget="site-menu">
                <Menu className={p.shut.className} aria-hidden="true" {...p.shut.hooks} />
                <X className={p.open.className} aria-hidden="true" {...p.open.hooks} />
              </Button>
            </div>
            {/* Page.css turns the button into ✕ while this menu is open, by its id. */}
            <Sheet kind="menu" id="site-menu" label="Menu" items={[...nav, { label: cta.label, href: "/", current }]}>
              <Button tone="primary" size="lg" href={primary.href}>
                {primary.label}
              </Button>
            </Sheet>
          </div>
        </div>
      </header>

      <main id="main" className={p.main.className} {...p.main.hooks}>
        <div className={p.column?.className}>{children}</div>
      </main>

      <footer className={p.footer.className} {...p.footer.hooks}>
        <div className={p.footerColumn.className}>
          <div className={p.groups.className}>
            {footer.map((group) => (
              <nav key={group.title} className={p.group.className} aria-label={group.title}>
                <h2 className={p.heading.className} {...p.heading.hooks}>
                  {group.title}
                </h2>
                {group.links.map((link) => (
                  <a key={link.href} className={p.link.className} href={link.href} {...p.link.hooks}>
                    {link.label}
                  </a>
                ))}
              </nav>
            ))}
          </div>
          <div className={p.fine.className}>
            <p className={p.legal.className}>
              <span>
                © {year} {site.team}
              </span>
              {legal.map((link) => (
                <a key={link.href} className={p.legalLink.className} href={link.href}>
                  {link.label}
                </a>
              ))}
            </p>
            <a className={p.runs.className} href={site.skale}>
              Runs on <Mark mark="skale" className={p.skale.className} role="img" aria-label="SKALE" /> · Prizes paid in SKL
            </a>
          </div>
          <p className={p.note.className}>
            Paper money, no stakes, no affiliation with Polymarket. Person avatars: Glyphs by Matt Houser,{" "}
            <a className={p.noteLink.className} href="https://creativecommons.org/licenses/by/4.0/">
              CC BY 4.0
            </a>
            .
          </p>
          <div className={p.watermark.className} aria-hidden="true" {...p.watermark.hooks}>
            <Mark mark="logo" className={p.watermarkMark.className} />
          </div>
        </div>
      </footer>
    </>
  );
};
