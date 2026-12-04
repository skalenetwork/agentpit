/**
 * WalletRow's recipe: the classes and hooks of an agent's wallet row's parts (its Row's lead glyph and trail), shared
 * by the site's WalletRow.astro and the console's WalletRow.tsx, so the two never drift (DESIGN.md, WalletRow). The
 * look the classes cannot say is WalletRow.css, keyed on WalletRow's own hooks (data-wallet-row, data-wallet-row-*)
 * and the public data-copied, which the copy marks on the trail while it says Copied.
 */
export const walletRow = {
  /** The Wallet glyph, the Row's lead when the card's head does not already say Wallet. */
  lead: "size-4 shrink-0 text-muted",
  /** The Row's trail: the address, the copy icon and the explorer Button. It carries data-copied while copied. */
  trail: { className: "flex shrink-0 items-center gap-1", hooks: { "data-wallet-row": "" } },
  /** The address, cut in the middle (brand/format shortAddress). */
  address: "text-label font-mono text-ink",
  /** The copy icon: a 28px label holding the copy glyph, the check and the visually hidden button. Hidden until a clipboard is found. */
  copy: {
    className: "relative grid h-control aspect-square cursor-pointer place-items-center rounded-full text-ink transition-colors hover:bg-wash",
    hooks: { "data-wallet-row-copy": "" },
  },
  /** The copy glyph and the check, sharing the label's one cell. */
  glyph: "size-4",
  copyGlyph: { "data-wallet-row-glyph": "copy" },
  checkGlyph: { "data-wallet-row-glyph": "check" },
  /** The button the label holds, visually hidden: its words (Copy, Copied) are what a screen reader hears. */
  button: "sr-only",
} as const;
