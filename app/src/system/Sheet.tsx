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
 *   <Sheet kind="dialog" id="key" title="New API key" locked open={Boolean(key)} actions={<Button tone="primary" size="lg" onClick={done}>Done</Button>}>…</Sheet>
 *
 *   <Button tone="ghost" size="sm" icon label="Account menu" popoverTarget="account">…</Button>
 *   <Sheet kind="menu" id="account" label="Account" items={[{ href: "/", label: "My agents" }]}>…Sign out…</Sheet>
 *   <Sheet kind="menu" id="more" label="More" items={[{ label: "Rename", onSelect: rename }, { label: "Delete", popoverTarget: "delete", tone: "danger" }]} />
 *
 *   <Button tone="ghost" size="sm" icon label="Copy">…<Sheet kind="tooltip" align="end">Copy</Sheet></Button>
 *
 * The site's named slot is a prop here: actions (a dialog's secondary and primary lg Buttons); children is the body.
 */
import { sheetParts as part, type SheetActionTone, type SheetAlign, sheet, sheetAction, sheetTitleId } from "@agentpit/brand/system/components/Sheet.ts";
import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { Anchor } from "./Anchor";
import { Button } from "./Button";

interface Link {
  readonly href: string;
  readonly label: string;
  /** The page on screen (aria-current="page"), shown with a wash. */
  readonly current?: boolean;
}
/**
 * An item that acts: a button drawn as the links are. It opens a dialog (popoverTarget, that dialog's id), as on the
 * site, or calls onSelect; either way the menu puts itself away first.
 */
type Action = {
  readonly label: string;
  /** danger: a destructive action (Delete), in negative. */
  readonly tone?: SheetActionTone;
} & ({ readonly popoverTarget: string; readonly onSelect?: never } | { readonly onSelect: () => void; readonly popoverTarget?: never });
type Item = Link | Action;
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
  /**
   * A step that must be finished (an API key shown once): no ✕ and no light dismiss (popover="manual": Escape and a
   * click outside do nothing); its own action closes it, and an opener only shows it (popoverTargetAction="show": a
   * toggle would close it from behind). It takes the focus itself as it opens, so its title is read first. Fixed for
   * the dialog's life: a step that turns locked (a confirm, then the key) is a second Sheet.
   */
  readonly locked?: boolean;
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
  /**
   * menu: a list of links under the Button that opened it (popoverTarget); children add one action under the list. An
   * item with popoverTarget or onSelect instead of href acts (a More menu's Rename, New key, Delete).
   */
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

const Dialog = ({ id, title, sub, wide, locked, actions, children, open, onClose }: DialogProps) => {
  const { className, hooks } = sheet({ kind: "dialog", wide });
  const ref = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  // The latest props, for the toggle listener, which is added once (a toggle event comes a task after the change).
  const latest = useRef({ open, onClose, locked });
  useLayoutEffect(() => {
    latest.current = { open, onClose, locked };
  });

  // Added before the open effect below runs, so the toggle that showPopover() queues is heard.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const toggle = (event: Event) => {
      if ((event as ToggleEvent).newState === "open") {
        // React never writes the autofocus attribute, so the close button takes focus here, as the site's does on open;
        // a locked dialog has none and takes it itself. Focus already inside (a field the page focused) stays.
        if (!el.contains(document.activeElement)) (latest.current.locked ? el : (head.current?.lastElementChild as HTMLElement | null))?.focus();
      } else if (latest.current.open !== false) latest.current.onClose?.();
    };
    el.addEventListener("toggle", toggle);
    return () => el.removeEventListener("toggle", toggle);
  }, []);

  // A popover is never modal and the page behind is only still to the pointer: a locked step keeps the keyboard too,
  // so Tab or Shift+Tab out of it comes back, and nothing behind (Share, More, a link) can put the key away unseen.
  useEffect(() => {
    const el = ref.current;
    if (!el || !locked) return;
    const hold = (event: FocusEvent) => {
      if (el.matches(":popover-open") && !el.contains(event.target as Node)) el.focus();
    };
    document.addEventListener("focusin", hold);
    return () => document.removeEventListener("focusin", hold);
  }, [locked]);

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
    <div {...hooks} ref={ref} id={id} popover={locked ? "manual" : "auto"} tabIndex={locked ? -1 : undefined} role="dialog" aria-modal="true" aria-labelledby={sheetTitleId(id)} className={className}>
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
        {!locked && (
          <Button tone="ghost" size="sm" icon label="Close" popoverTarget={id} popoverTargetAction="hide">
            ✕
          </Button>
        )}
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
  // puts itself away. An action does too, before its dialog opens, so the dialog is not nested in it.
  const hide = () => ref.current?.hidePopover();
  return (
    <nav {...hooks} ref={ref} id={id} popover="auto" aria-label={label} className={className}>
      <ul className={part.list.className}>
        {items.map((item) =>
          "href" in item ? (
            <li key={item.href}>
              <Anchor {...part.item.hooks} className={part.item.className} href={item.href} aria-current={item.current ? "page" : undefined} onClick={hide}>
                {item.label}
              </Anchor>
            </li>
          ) : (
            <li key={item.label}>
              <MenuAction {...item} hide={hide} />
            </li>
          ),
        )}
      </ul>
      {children}
    </nav>
  );
};

const MenuAction = ({ label, tone, popoverTarget, onSelect, hide }: Action & { readonly hide: () => void }) => {
  const { className, hooks } = sheetAction({ tone });
  // The menu goes first; a popoverTarget then opens its dialog (the click's default action, after this handler).
  const select = () => {
    hide();
    onSelect?.();
  };
  return (
    <button type="button" {...hooks} className={className} popoverTarget={popoverTarget} popoverTargetAction={popoverTarget ? "show" : undefined} onClick={select}>
      {label}
    </button>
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
