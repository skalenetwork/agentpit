/**
 * Anchor: how the system's React twins render a link. A path in the console ("/", "/agents/0x…") goes through the
 * router's Link, so navigation stays in the app and preload on intent and the warm-up keep working; anything else (the
 * site, Polymarket, the explorer) is a plain <a>. Twins take href and never pick the element themselves.
 */
import { Link } from "@tanstack/react-router";
import type { AnchorHTMLAttributes } from "react";

export type AnchorProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "className" | "style"> & { readonly href: string; readonly className?: string };

export const Anchor = ({ href, ...rest }: AnchorProps) => (href.startsWith("/") && !href.startsWith("//") ? <Link to={href} {...rest} /> : <a href={href} {...rest} />);
