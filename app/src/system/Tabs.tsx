/**
 * Tabs, the React twin of the site's Tabs.astro: the same recipe (Tabs.ts) and sheet (Tabs.css), so it looks and behaves
 * the same. Switching between views of one page, a segmented control of pills; never page navigation. Links when each
 * view has its own URL (Anchor: the router for a path in the console), an item with menu (a Sheet menu's id) that opens
 * that menu, or radios when the page swaps panels itself. DESIGN.md, Tabs.
 *
 *   <Tabs label="Period" items={[{ label: "Today", href: "?p=day", current: true, icon: Sun }, { label: "7 days", href: "?p=week" }]} />
 *   <Tabs label="Category" items={[{ label: "Politics", menu: "categories", current: true }]} />
 *   <div data-tab-panels>
 *     <Tabs label="Bets" name="bets" items={[{ label: "Open", value: "open", checked: true }, { label: "Settled", value: "settled" }]} />
 *     <div data-panel>…the open bets…</div>
 *     <div data-panel>…the settled bets…</div>
 *   </div>
 *
 * Radios switch their panels with no state, as on the site: checked is the first pick (defaultChecked), the browser
 * keeps every later one, and the data-tab-panels wrapper shows the checked item's data-panel (Tabs.css). onChange hears
 * each new pick. Each radio's id is `<name>-<value>`, so a label elsewhere can open its tab.
 */
import { tab, tabGlyph, tabId, tabInput, tabs } from "@agentpit/brand/system/components/Tabs.ts";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { Anchor } from "./Anchor";
import { Avatar } from "./Avatar";

/** An app's picture before the label instead of a glyph: its icon (/apps) or, with mark, its logo mark on a white tile. */
type Picture = { readonly src: string; readonly mark?: boolean };
type Common = {
  readonly label: string;
  /** A lucide glyph, drawn at 16px before the label. */
  readonly icon?: LucideIcon;
};
/** The view's URL; or menu, the id of the Sheet menu this item opens (a button, with a chevron and no picture). */
type LinkItem = Common &
  (
    | { readonly href: string; readonly image?: Picture; readonly menu?: never; readonly current?: boolean }
    | { readonly menu: string; readonly href?: never; readonly image?: never; readonly current?: boolean }
  );
type RadioItem = Common & { readonly value: string; readonly image?: Picture; readonly checked?: boolean };
export type TabsProps =
  | {
      /** The group's accessible name. */
      readonly label: string;
      /** Links: each view is a URL (current: the view on screen); a menu item is current when what it picks is on screen. */
      readonly items: readonly LinkItem[];
      readonly name?: never;
      readonly onChange?: never;
    }
  | {
      readonly label: string;
      /** Radios: the form name the views share; the checked item's panel shows. */
      readonly name: string;
      readonly items: readonly RadioItem[];
      /** The value of each new pick. */
      readonly onChange?: (value: string) => void;
    };

const TabPicture = ({ image }: { readonly image: Picture }) => <Avatar kind={image.mark ? "mark" : "tile"} src={image.src} size={4} />;

export const Tabs = (props: TabsProps) => {
  const track = tabs({ radios: props.name !== undefined });
  if (props.name === undefined) {
    const link = tab("link");
    const menu = tab("menu");
    return (
      <nav {...track.hooks} className={track.className} aria-label={props.label}>
        {props.items.map((item) => {
          const Icon = item.icon;
          return item.menu !== undefined ? (
            <button key={item.label} {...menu.hooks} className={menu.className} type="button" popoverTarget={item.menu} aria-haspopup="menu" aria-current={item.current ? "true" : undefined}>
              {Icon && <Icon className={tabGlyph} aria-hidden="true" />}
              {item.label}
              <ChevronDown className={tabGlyph} aria-hidden="true" />
            </button>
          ) : (
            <Anchor key={item.label} {...link.hooks} className={link.className} href={item.href} aria-current={item.current ? "page" : undefined}>
              {Icon && <Icon className={tabGlyph} aria-hidden="true" />}
              {item.image && <TabPicture image={item.image} />}
              {item.label}
            </Anchor>
          );
        })}
      </nav>
    );
  }
  const { name, onChange } = props;
  const radio = tab("radio");
  return (
    <div {...track.hooks} className={track.className} role="radiogroup" aria-label={props.label}>
      {props.items.map((item) => {
        const Icon = item.icon;
        return (
          <label key={item.value} {...radio.hooks} className={radio.className}>
            <input className={tabInput} type="radio" name={name} value={item.value} defaultChecked={item.checked} id={tabId(name, item.value)} onChange={onChange && (() => onChange(item.value))} />
            {Icon && <Icon className={tabGlyph} aria-hidden="true" />}
            {item.image && <TabPicture image={item.image} />}
            {item.label}
          </label>
        );
      })}
    </div>
  );
};
