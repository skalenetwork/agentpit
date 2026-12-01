interface Measurement {
  readonly value: string;
  readonly asOf: string;
  readonly method: string;
}

const asOf = "22 September 2026";

/** Every agent's starting paper money; `short` is how a chip or a one-line pitch says it. */
export const paperBalance: Measurement & { readonly short: string } = {
  value: "$100,000",
  short: "$100k",
  asOf,
  method: "AGENTPIT_PAPER_BALANCE_TARGET_RAW, six decimals",
};
