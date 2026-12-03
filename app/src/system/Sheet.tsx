/**
 * Sheet, the React twin of the site's Sheet.astro: the same recipe (Sheet.ts) and sheet (Sheet.css), so it looks and
 * behaves the same. Everything that floats, in the overlay material. Dialogs and menus are popovers in the top layer
 * (popover="auto": light dismiss and Escape, no z-index), opened by a Button with popoverTarget; theme.css dims, blurs
 * and stills the page behind an open dialog ([role="dialog"]:popover-open). A tooltip sits inside its anchor. Never a
 * <dialog> with showModal(): the scrim and the scroll lock key on the popover. DESIGN.md, Sheet.
 *
 *   <Button tone="secondary" size="lg" popoverTarget="send">Send to your agent</Button>
 *   <Sheet kind="dialog" id="send" title="Send this market to your agent" actions={<Button tone="primary" size="lg">Copy</Button>}>
 *     <p>Paste it into your agent's chat.</p>
 *   </Sheet>
 *
 *   <Sheet kind="dialog" id="rename" title="Rename" open={renaming} onClose={() => setRenaming(false)}>…</Sheet>
 *
 *   <Button tone="ghost" size="sm" icon label="Account menu" popoverTarget="account">…</Button>
 *   <Sheet kind="menu" id="account" label="Account" items={[{ href: "/", label: "My agents" }]}>…Sign out…</Sheet>
 *
 *   <Button tone="ghost" size="sm" icon label="Copy">…<Sheet kind="tooltip" align="end">Copy</Sheet></Button>
 *
 * The site's named slot is a prop here: actions (a dialog's secondary and primary lg Buttons); children is the body.
 */
import { sheetParts as part, type SheetAlign, sheet, sheetTitleId } from "@agentpit/brand/system/components/Sheet.ts";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { Anchor } from "./Anchor";
import { Button } from "./Button";

interface Item {
  readonly href: string;
  readonly label: string;
  /** The page on screen (aria-current="page"), shown with a wash. */
  readonly current?: boolean;
}
type DialogProps = {
  /**
   * dialog: 544px wide, a bottom sheet below sm, 20px in. The title beside the close button, an optional muted sub under
   * it, the body (children), then actions. Never taller than the screen: the body scrolls between the title row and the
   * actions. While it is open the page behind it is dimmed, slightly blurred and still.
   */
  readonly kind: "dialog";
  /** What an opener's popoverTarget points at. */
  readonly id: string;
  readonly title: string;
  /** A muted line under the title: where the thing stands ("Open · Closes in 12h 6m"). */
  readonly sub?: string;
  /** 960px instead of 544px, for a dialog that works side by side; on a phone its actions stand two by two. */
  readonly wide?: boolean;
  /** A secondary and a primary lg Button, end-aligned; a lone one spans the dialog. */
  readonly actions?: ReactNode;
  readonly children?: ReactNode;
  /**
   * Opened by state rather than by an opener: shown while true, put away (with its exit fade, so keep it mounted) when
   * it turns false. Leave it out for a dialog only a Button's popoverTarget opens.
   */
  readonly open?: boolean;
  /** It closed itself: the ✕, Escape, a click outside, or an opener's hide. Not called when open turned false. */
  readonly onClose?: () => void;
};
type MenuProps = {
  /** menu: a list of links under the Button that opened it (popoverTarget); children add one action under the list. */
  readonly kind: "menu";
  readonly id: string;
  /** The menu's accessible name. */
  readonly label: string;
  readonly items: readonly Item[];
  readonly children?: ReactNode;
};
type TooltipProps = {
  /**
   * tooltip: a small pill under its anchor, the element it sits in, shown on the anchor's hover or keyboard focus. With
   * an id it is a real tooltip (point the anchor's aria-describedby at it); without, it is hidden from screen readers.
   */
  readonly kind: "tooltip";
  readonly id?: string;
  /** Over its anchor and at once, for chart data. */
  readonly above?: boolean;
  /** Hung inward from the anchor's start or end edge, so it never reaches past the screen. */
  readonly align?: SheetAlign;
  readonly children?: ReactNode;
};
export type SheetProps = DialogProps | MenuProps | TooltipProps;

const Dialog = ({ id, title, sub, wide, actions, children, open, onClose }: DialogProps) => {
  const { className, hooks } = sheet({ kind: "dialog", wide });
  const ref = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  // The latest props, for the toggle listener, which is added once (a toggle event comes a task after the change).
  const latest = useRef({ open, onClose });
  useLayoutEffect(() => {
    latest.current = { open, onClose };
  });

  // Added before the open effect below runs, so the toggle that showPopover() queues is heard.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const toggle = (event: Event) => {
      if ((event as ToggleEvent).newState === "open") {
        // React never writes the autofocus attribute, so the close button takes focus here, as the site's does on open.
        // Focus already inside (a field the page focused) stays.
        if (!el.contains(document.activeElement)) (head.current?.lastElementChild as HTMLElement | null)?.focus();
      } else if (latest.current.open !== false) latest.current.onClose?.();
    };
    el.addEventListener("toggle", toggle);
    return () => el.removeEventListener("toggle", toggle);
  }, []);

  // Opened by state: shown before the first paint, so its enter (the fade up) plays; hidden, not unmounted, so its exit
  // fade plays too. Without open, the opener's popoverTarget does both.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open === undefined) return;
    const shown = el.matches(":popover-open");
    if (open && !shown) el.showPopover();
    else if (!open && shown) el.hidePopover();
  }, [open]);

  return (
    <div {...hooks} ref={ref} id={id} popover="auto" role="dialog" aria-modal="true" aria-labelledby={sheetTitleId(id)} className={className}>
      <div {...part.head.hooks} ref={head} className={part.head.className}>
        <div className={part.heading.className}>
          <h2 {...part.title.hooks} className={part.title.className} id={sheetTitleId(id)}>
            {title}
          </h2>
          {sub && (
            <p {...part.sub.hooks} className={part.sub.className}>
              {sub}
            </p>
          )}
        </div>
        <Button tone="ghost" size="sm" icon label="Close" popoverTarget={id} popoverTargetAction="hide">
          ✕
        </Button>
      </div>
      <div {...part.body.hooks} className={part.body.className}>
        {children}
      </div>
      {actions && (
        <div {...part.actions.hooks} className={part.actions.className}>
          {actions}
        </div>
      )}
    </div>
  );
};

const Menu = ({ id, label, items, children }: MenuProps) => {
  const { className, hooks } = sheet({ kind: "menu" });
  const ref = useRef<HTMLElement>(null);
  // On the site a link loads the next page; in the console the router changes the view under the menu, so the menu
  // puts itself away.
  const hide = () => ref.current?.hidePopover();
  return (
    <nav {...hooks} ref={ref} id={id} popover="auto" aria-label={label} className={className}>
      <ul className={part.list.className}>
        {items.map((item) => (
          <li key={item.href}>
            <Anchor {...part.item.hooks} className={part.item.className} href={item.href} aria-current={item.current ? "page" : undefined} onClick={hide}>
              {item.label}
            </Anchor>
          </li>
        ))}
      </ul>
      {children}
    </nav>
  );
};

const Tooltip = ({ id, above, align, children }: TooltipProps) => {
  const { className, hooks } = sheet({ kind: "tooltip", above, align });
  return (
    <span {...hooks} id={id} role={id ? "tooltip" : undefined} aria-hidden={id ? undefined : "true"} className={className}>
      {children}
    </span>
  );
};

export const Sheet = (props: SheetProps) => (props.kind === "dialog" ? <Dialog {...props} /> : props.kind === "menu" ? <Menu {...props} /> : <Tooltip {...props} />);
