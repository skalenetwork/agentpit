/**
 * WalletRow, the React twin of the site's WalletRow.astro: the same recipe (WalletRow.ts) and sheet (WalletRow.css). An
 * agent's wallet as a dense Row: the key (title, led by the Wallet glyph with lead), the address cut in the middle, a
 * copy icon and the explorer (a ghost icon Button). The copy works as the site's copy.js: the icon shows only where a
 * clipboard is there; once copied, the trail carries data-copied for 1.5s, so the copy glyph gives way to a check that
 * pops in on the spring, and the visually hidden button inside the icon says "Copied". DESIGN.md, WalletRow.
 *
 *   <ul className="divide-y divide-line"><WalletRow address={p.address} title="Wallet" lead /></ul>
 */
import { explorerAddress } from "@agentpit/brand/api";
import { shortAddress } from "@agentpit/brand/format";
import { walletRow as look } from "@agentpit/brand/system/components/WalletRow.ts";
import { Check, Copy, ExternalLink, Wallet } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../system/Button";
import { Row } from "../system/Row";

/** How long the row says Copied: copy.js's own. */
const SHOWN = 1500;

export interface WalletRowProps {
  /** The agent's wallet address. */
  readonly address: string;
  /** The row's key. */
  readonly title: string;
  /** Lead with the Wallet glyph (when the card's head does not already say Wallet). */
  readonly lead?: boolean;
}

export const WalletRow = ({ address, title, lead = false }: WalletRowProps) => {
  const [copied, setCopied] = useState(false);
  const full = useRef<HTMLParagraphElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = () =>
    navigator.clipboard.writeText(address).then(
      () => {
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), SHOWN);
      },
      // As copy.js does: where writing is refused, the address is selected instead.
      () => {
        if (full.current) getSelection()?.selectAllChildren(full.current);
      },
    );
  return (
    <Row
      density="dense"
      title={title}
      lead={lead ? <Wallet className={look.lead} aria-hidden="true" /> : undefined}
      trail={
        <div {...look.trail.hooks} className={look.trail.className} data-copied={copied ? "" : undefined}>
          <span className={look.address}>{shortAddress(address)}</span>
          <p ref={full} hidden>
            {address}
          </p>
          <label {...look.copy.hooks} className={look.copy.className} hidden={!navigator.clipboard}>
            <Copy {...look.copyGlyph} className={look.glyph} aria-hidden="true" />
            <Check {...look.checkGlyph} className={look.glyph} aria-hidden="true" />
            <button className={look.button} type="button" aria-label="Copy the wallet address" aria-live="polite" onClick={copy}>
              {copied ? "Copied" : "Copy"}
            </button>
          </label>
          <Button tone="ghost" size="sm" icon label="View the wallet on the explorer" href={explorerAddress(address)} target="_blank" rel="noopener">
            <ExternalLink />
          </Button>
        </div>
      }
    />
  );
};
