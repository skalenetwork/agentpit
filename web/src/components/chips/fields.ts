/** The colour field behind the chip pages, drawn by scripts/field.js: light pools in the AgentPit blues. */
export type Rgb = [number, number, number];
type Pool = { stops: [number, Rgb][]; from: [number, number]; to: [number, number]; radius: number };
/**
 * strength scales how far the colour departs from white: 1 as drawn, lower is subtler.
 * calm is how much colour the middle column keeps (0 to 1; 0.25 if left out).
 * pull is how hard the pools are pushed out to the sides (0 to 1; 1 if left out).
 */
export type Config = {
  pools: Pool[];
  warp: number;
  drift: number;
  strength: number;
  calm?: number;
  pull?: number;
  /**
   * The text column (a selector): the field is laid out as on a 1440px screen and its middle fitted to this column,
   * so narrower windows and phones keep the white middle, with the side colour in the margins.
   */
  column?: string;
  /**
   * At night (the page's paper dark): the pools glowing out of the paper as screen light, their stops running from a
   * core out to black (no glow), at their own strength; laid out as the day's (from, to and radius).
   */
  night?: { pools: Pool[]; strength: number };
};

const white: Rgb = [255, 255, 255];

// The AgentPit blue ramp, as stops from a pool's core out to white:
// navy #0b1a4a, deep blue #1e3a8a, bright blue #2563eb, light blue #60a5fa, pale #bfdbfe.
const navy: Rgb = [11, 26, 74];
const deep: Rgb = [30, 58, 138];
const bright: Rgb = [37, 99, 235];
const light: Rgb = [96, 165, 250];
const pale: Rgb = [191, 219, 254];

// The night ramps, from a pool's core out to black (no glow): glow, the bright blue easing down through the deep blue
// and navy; ember, a dimmer one from the deep blue. The lit top's night and the curtain's.
const black: Rgb = [0, 0, 0];
const glowBlue: Rgb = [59, 130, 246];
const glow: [number, Rgb][] = [[0, glowBlue], [0.28, bright], [0.55, deep], [0.8, navy], [1, black]];
const ember: [number, Rgb][] = [[0, deep], [0.5, navy], [1, black]];

// The curtain: tall columns of the full ramp hanging from the top corners, deep at the edges and fading through bright
// and light blue to white towards the middle, where the text sits. Fitted to the text column (a phone: cropped from a wider screen, field.js), so it keeps that white
// middle on every screen. At night the same columns glow out of the dark paper with the lit top's night ramp, an ember
// rising from below, restrained (the dark pages are near-neutral), so the landing reads as the data pages' night sky;
// its middle stays the paper's.
export const curtain: Config = {
  column: ".chips > div",
  pools: [
    { stops: [[0, navy], [0.22, deep], [0.42, bright], [0.66, light], [0.84, pale], [1, white]], from: [0.04, 0.05], to: [0.06, 0.35], radius: 0.95 },
    { stops: [[0, light], [0.5, pale], [1, white]], from: [0.5, 1.25], to: [0.5, 1.05], radius: 0.7 },
  ],
  warp: 0.34,
  drift: 0.45,
  strength: 1,
  calm: 0.22,
  pull: 1,
  night: {
    pools: [
      { stops: glow, from: [0.04, 0.05], to: [0.06, 0.35], radius: 0.95 },
      { stops: ember, from: [0.5, 1.25], to: [0.5, 1.05], radius: 0.7 },
    ],
    strength: 0.6,
  },
};

// The darkest the curtain gets behind reading text: inside the 480px note column (all but the column's outer 24px on
// narrower screens), below the header, at every screen size from 390 to 1920px, scroll position and drift. Measured
// from field.js, across the whole scroll, tall screens included: field.js keeps a fitted field to its 1440x900
// reference shape, so the darkest is a 768x1024 portrait screen's. The design system's contrast promises are made
// against it (packages/brand/system/contrast.ts).
export const reading: Rgb = [210, 225, 252];
// At night, the brightest it gets there: the same column, screens, scroll and drift, the night palette on the dark
// paper (measured from field.js). The dark contrast promises over the night curtain are made against it.
export const readingNight: Rgb = [10, 16, 31];

/**
 * The share images' skies (lib/share): the blue ramp in a few soft pools, each at a point of the image (x, y as
 * fractions of its width and height, outside it to hang off an edge) with a radius as a fraction of its larger side,
 * fading out into its paper. light: a light pool from the top-left corner and a pale one rising from the foot, over
 * white; night: the same corners glowing out of the dark paper; blue: a deep poster blue, the bright blue welling up
 * from the top-left and a light glow from the foot, for white type.
 */
export const cardSky: Record<"light" | "night" | "blue", { paper: Rgb | null; pools: { stops: [number, Rgb][]; at: [number, number]; radius: number }[] }> = {
  light: {
    paper: null,
    pools: [
      { stops: [[0, light], [0.45, pale], [1, white]], at: [-0.05, -0.08], radius: 0.85 },
      { stops: [[0, pale], [1, white]], at: [1.02, 1.08], radius: 0.7 },
    ],
  },
  night: {
    paper: null,
    pools: [
      { stops: glow, at: [-0.05, -0.08], radius: 0.75 },
      { stops: ember, at: [1.02, 1.08], radius: 0.7 },
    ],
  },
  blue: {
    paper: deep,
    pools: [
      { stops: [[0, bright], [0.55, [33, 80, 200]], [1, deep]], at: [-0.08, -0.1], radius: 1.05 },
      { stops: [[0, light], [0.5, bright], [1, deep]], at: [1.05, 1.1], radius: 0.6 },
      { stops: [[0, navy], [1, deep]], at: [1.05, -0.15], radius: 0.55 },
    ],
  },
};

/**
 * The lit fields field.js draws into part of a page: the lit top (<Page sky="top">) and a lit box (the Send card).
 * A pool sits in its field: `at` is [x, y], x across the field's width and y down from its top (or, with `bottom`, from
 * its foot: a positive y hangs below it), in units of the field's width but never less than 720px, as is `radius`, so
 * a phone shows a 720px screen's pools cropped to its width rather than squeezed. Its stops run from its core (0) out
 * to nothing: white in light, black (no glow) at night.
 */
export type LitPool = { stops: [number, Rgb][]; at: [number, number]; radius: number; bottom?: boolean };
/** strength scales how far the colour departs from what it is drawn on; drift is the speed of the slow wobble. */
export type Palette = { pools: LitPool[]; warp: number; drift: number; strength: number };
/** light: pools multiplied onto the paper or fill under them. night: the same blues glowing out of dark paper. */
export type Lit = { light: Palette; night: Palette };

const soft: [number, Rgb][] = [[0, light], [0.5, pale], [1, white]];

// The lit top: the curtain's ramp hanging from the two top corners, a paler band between them; at night the same blues
// glowing down from the corners of the dark page. Quieter and smaller than the landing's curtain, and calm, so it
// lights the head without pulling the eye: the corners start at the bright blue, not the deep one, the pools reach a
// tenth less far, the field is drawn at 75% strength (60% at night) and it drifts at half the speed.
const corner: [number, Rgb][] = [[0, bright], [0.32, light], [0.62, pale], [1, white]];
export const top: Lit = {
  light: {
    pools: [
      { stops: corner, at: [-0.05, -0.12], radius: 0.28 },
      { stops: corner, at: [1.05, -0.13], radius: 0.28 },
      { stops: soft, at: [0.5, -0.25], radius: 0.38 },
    ],
    warp: 0.34,
    drift: 0.22,
    strength: 0.75,
  },
  night: {
    pools: [
      { stops: glow, at: [-0.05, -0.12], radius: 0.28 },
      { stops: glow, at: [1.05, -0.13], radius: 0.28 },
      { stops: ember, at: [0.5, -0.25], radius: 0.38 },
    ],
    warp: 0.34,
    drift: 0.22,
    strength: 0.6,
  },
};

// The Send card: a pale tint rising from its foot, the same either side and no deep blue anywhere, so no corner goes
// dark and no line sits on strong colour; at night a dim glow from the foot.
const mist: [number, Rgb][] = [[0, [160, 205, 253]], [0.45, pale], [0.8, [226, 236, 254]], [1, white]];
const haze: [number, Rgb][] = [[0, pale], [0.6, [226, 236, 254]], [1, white]];
const dusk: [number, Rgb][] = [[0, deep], [0.55, navy], [1, black]];
const smoke: [number, Rgb][] = [[0, navy], [1, black]];
export const send: Lit = {
  light: {
    pools: [
      { stops: mist, at: [0.2, 0.1], radius: 0.34, bottom: true },
      { stops: haze, at: [0.5, 0.12], radius: 0.4, bottom: true },
      { stops: mist, at: [0.8, 0.1], radius: 0.34, bottom: true },
    ],
    warp: 0.3,
    drift: 0.45,
    strength: 0.85,
  },
  night: {
    pools: [
      { stops: dusk, at: [0.2, 0.1], radius: 0.34, bottom: true },
      { stops: smoke, at: [0.5, 0.12], radius: 0.4, bottom: true },
      { stops: dusk, at: [0.8, 0.1], radius: 0.34, bottom: true },
    ],
    warp: 0.3,
    drift: 0.45,
    strength: 0.75,
  },
};

// The stage (the Leaderboard's podium, in a SkyCard covered whole): a spotlight falling on #1 from above the middle,
// the send card's pale mist at the top centre, and a softer haze at the two front corners of the floor; at night the
// same glowing out of the dark.
export const stage: Lit = {
  light: {
    pools: [
      { stops: mist, at: [0.5, -0.06], radius: 0.3 },
      { stops: haze, at: [0.12, 0.08], radius: 0.3, bottom: true },
      { stops: haze, at: [0.88, 0.08], radius: 0.3, bottom: true },
    ],
    warp: 0.3,
    drift: 0.45,
    strength: 0.9,
  },
  night: {
    pools: [
      { stops: dusk, at: [0.5, -0.06], radius: 0.3 },
      { stops: smoke, at: [0.12, 0.08], radius: 0.3, bottom: true },
      { stops: smoke, at: [0.88, 0.08], radius: 0.3, bottom: true },
    ],
    warp: 0.3,
    drift: 0.45,
    strength: 0.8,
  },
};
