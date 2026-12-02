/**
 * The TabBar's items for the two market pages (components/site/TabBar): marketTabs for Markets (its views, then its
 * categories behind one menu) and sportsTabs for Sports (its views, then the sports and, once a sport is picked, its
 * leagues, each behind a menu). Each entry is its own path, and the one on screen is current.
 */
import { ArrowUpDown, Bitcoin, Bot, Briefcase, CalendarClock, CircleCheck, Clapperboard, Cpu, FlaskConical, Globe, Hourglass, Landmark, Medal, Shapes, TrendingUp, Trophy, Volleyball } from "@lucide/astro";
import type { BoardTab, Sport, SportItem } from "@agentpit/brand/api";

/** A lucide glyph, drawn by Tabs at 16px before the label. */
export type Glyph = (props: Record<string, unknown>) => unknown;
export interface TabView {
  readonly label: string;
  readonly href: string;
  readonly current: boolean;
  readonly icon?: Glyph;
}
export interface TabMenu {
  /** The Sheet menu's id. */
  readonly id: string;
  /** The menu item's words while none of its entries is on screen ("Categories", "All sports"). */
  readonly label: string;
  /** The menu's accessible name ("Category", "Sports"). */
  readonly title: string;
  readonly icon?: Glyph;
  readonly items: readonly TabView[];
  /** The entry the menu item shows when none is the page itself (a league's page shows its sport). */
  readonly picked?: TabView;
}

// Each market view and category leads with its glyph, found by its name; one this list does not know goes without.
const MARKET_ICONS: Readonly<Record<string, Glyph>> = {
  trending: TrendingUp,
  movers: ArrowUpDown,
  agents: Bot,
  "ending soon": Hourglass,
  settled: CircleCheck,
  politics: Landmark,
  sports: Trophy,
  world: Globe,
  technology: Cpu,
  business: Briefcase,
  "pop culture": Clapperboard,
  crypto: Bitcoin,
  science: FlaskConical,
};

/** Markets: the views (Trending, Movers, Agents, Ending soon, Settled), then the categories behind one menu. */
export const marketTabs = (tabs: readonly BoardTab[], current: string, href: (key: string) => string): { views: TabView[]; menus: TabMenu[] } => {
  const item = (t: BoardTab): TabView => ({ label: t.label, href: href(t.key), current: t.key === current, icon: MARKET_ICONS[t.label.toLowerCase()] });
  return {
    views: tabs.filter((t) => !t.category).map(item),
    menus: [{ id: "market-categories", label: "Categories", title: "Category", icon: Shapes, items: tabs.filter((t) => t.category).map(item) }],
  };
};

const SPORT_VIEWS: Readonly<Record<string, Glyph>> = { upcoming: CalendarClock, agents: Bot, futures: Trophy, settled: CircleCheck };

/**
 * Sports: the views (Upcoming, Agents, Futures, Settled), then every sport behind one menu and, while a sport or one of
 * its leagues is on screen, that sport's leagues behind a second. current is the board's item ("upcoming", "soccer",
 * "soccer/epl"), or null for a search, which names none.
 */
export const sportsTabs = (views: readonly SportItem[], sports: readonly Sport[], current: string | null, href: (key: string) => string): { views: TabView[]; menus: TabMenu[] } => {
  const sport = sports.find((s) => current === s.key || current?.startsWith(`${s.key}/`));
  const menus: TabMenu[] = [
    {
      id: "sports-menu",
      label: "All sports",
      title: "Sports",
      icon: Volleyball,
      items: sports.map((s) => ({ label: s.label, href: href(s.key), current: s.key === current })),
      picked: sport && current !== sport.key ? { label: sport.label, href: href(sport.key), current: false } : undefined,
    },
  ];
  if (sport && sport.leagues.length > 0)
    menus.push({
      id: "leagues-menu",
      label: "All leagues",
      title: "Leagues",
      icon: Medal,
      items: sport.leagues.map((l) => ({ label: l.label, href: href(l.key), current: l.key === current })),
    });
  return { views: views.map((v) => ({ label: v.label, href: href(v.key), current: v.key === current, icon: SPORT_VIEWS[v.key] })), menus };
};
