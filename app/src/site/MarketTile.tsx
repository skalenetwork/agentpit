/**
 * MarketTile, the React twin of the site's MarketTile.astro: the same recipe (MarketTile.ts). A market's picture:
 * Polymarket's icon in the tile (Avatar), or, when there is none, its topic glyph (brand/marketIcon) on an edged tile.
 * At size 8 it is a lockup's picture: a Row's lead. DESIGN.md, Rules 7.
 *
 *   <MarketTile icon={bet.icon} title={bet.title} category={bet.category} size={8} />
 */
import { type MarketIcon, type MarketTileSize, marketTile } from "@agentpit/brand/system/components/MarketTile.ts";
import {
  Activity,
  Award,
  Biohazard,
  Bitcoin,
  Brain,
  Briefcase,
  Church,
  CircleQuestionMark,
  Clapperboard,
  CloudLightning,
  Coins,
  Cpu,
  Crown,
  FlaskConical,
  Fuel,
  Gamepad2,
  Gavel,
  Gem,
  Globe,
  Handshake,
  HeartPulse,
  Landmark,
  type LucideIcon,
  MessageCircle,
  Music,
  Percent,
  Plane,
  Rocket,
  ScrollText,
  Ship,
  Sigma,
  Smartphone,
  Sparkles,
  Swords,
  Thermometer,
  TrendingUp,
  Trophy,
  UserMinus,
  Vote,
} from "lucide-react";
import { Avatar } from "../system/Avatar";

/** Each topic's glyph by name, as the site's lib/marketIcon maps it to @lucide/astro. */
const icons: Readonly<Record<MarketIcon, LucideIcon>> = {
  Activity,
  Award,
  Biohazard,
  Bitcoin,
  Brain,
  Briefcase,
  Church,
  CircleQuestionMark,
  Clapperboard,
  CloudLightning,
  Coins,
  Cpu,
  Crown,
  FlaskConical,
  Fuel,
  Gamepad2,
  Gavel,
  Gem,
  Globe,
  Handshake,
  HeartPulse,
  Landmark,
  MessageCircle,
  Music,
  Percent,
  Plane,
  Rocket,
  ScrollText,
  Ship,
  Sigma,
  Smartphone,
  Sparkles,
  Swords,
  Thermometer,
  TrendingUp,
  Trophy,
  UserMinus,
  Vote,
};

export interface MarketTileProps {
  /** Polymarket's picture URL, or null. */
  readonly icon: string | null;
  /** The market's question or event title: picks the fallback icon. */
  readonly title: string;
  readonly category: string | null;
  readonly size: MarketTileSize;
}

export const MarketTile = ({ icon, title, category, size }: MarketTileProps) => {
  if (icon) return <Avatar kind="tile" src={icon} size={size} />;
  const look = marketTile({ title, category, size });
  const Icon = icons[look.icon];
  return (
    <span className={look.className}>
      <Icon className={look.glyph} aria-hidden="true" />
    </span>
  );
};
