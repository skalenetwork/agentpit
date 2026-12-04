/**
 * AppStack, the React twin of the site's AppStack.astro: the same recipe (AppStack.ts) and sheet (AppStack.css). The
 * apps that run an agent as a row of overlapping tiles, ringed in paper. DESIGN.md, Site parts.
 *
 *   <AppStack apps={[{ label: "OpenClaw", src: "/apps/openclaw.jpg", mark: false }, …]} size={8} />
 */
import { type App, type AppStackSize, appStack, appStackParts as part } from "@agentpit/brand/system/components/AppStack.ts";
import { Avatar } from "../system/Avatar";

export interface AppStackProps {
  /** In order; each tile's alt is the app's name. */
  readonly apps: readonly App[];
  /** 6 (24px) beside a line of words, 8 (32px) leading a card's section. */
  readonly size: AppStackSize;
}

export const AppStack = ({ apps, size }: AppStackProps) => {
  const { className, hooks } = appStack({ size });
  return (
    <span {...hooks} className={className}>
      {apps.map((app) => (
        <span key={app.label} {...part.item.hooks} className={part.item.className}>
          <Avatar kind={app.mark ? "mark" : "tile"} src={app.src} size={size} alt={app.label} />
        </span>
      ))}
    </span>
  );
};
