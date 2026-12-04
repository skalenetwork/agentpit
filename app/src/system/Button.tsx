/**
 * Button, the React twin of the site's Button.astro: the same recipe (Button.ts) and sheet (Button.css), so it looks and
 * behaves the same. With href it renders a link (Anchor: the router for a path in the console), otherwise
 * <button type="button">. Never restyle it from outside: add a variant to the recipe. DESIGN.md, Button.
 *
 *   <Button tone="primary" size="sm" href="/new">New agent</Button>
 *   <Button tone="ghost" size="sm" icon label="Close" popoverTarget="share" popoverTargetAction="hide">✕</Button>
 *   <Button tone="danger" size="lg" onClick={remove}>Delete agent</Button>
 */
import { type ButtonLook, button } from "@agentpit/brand/system/components/Button.ts";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";
import { Anchor } from "./Anchor";

type Icon = { readonly icon: true; readonly label: string } | { readonly icon?: false; readonly label?: never };
type Common = Omit<ButtonLook, "icon"> & Icon & { readonly children?: ReactNode };
type LinkProps = Common & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "className" | "style" | "children"> & { readonly href: string };
type ActionProps = Common & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "style" | "children" | "disabled"> & { readonly href?: never };
export type ButtonProps = LinkProps | ActionProps;

export const Button = ({ tone, size, icon = false, label, disabled = false, children, ...rest }: ButtonProps) => {
  const { className, hooks } = button({ tone, size, icon, disabled });
  if ("href" in rest && typeof rest.href === "string") {
    const { href, ...link } = rest;
    return disabled ? (
      <a {...link} {...hooks} role="link" aria-disabled="true" aria-label={label} className={className}>
        {children}
      </a>
    ) : (
      <Anchor {...link} {...hooks} href={href} aria-label={label} className={className}>
        {children}
      </Anchor>
    );
  }
  return (
    <button type="button" {...(rest as ActionProps)} {...hooks} disabled={disabled} aria-label={label} className={disabled ? className : `${className} cursor-pointer`}>
      {children}
    </button>
  );
};
