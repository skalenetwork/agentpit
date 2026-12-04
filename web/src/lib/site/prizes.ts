/**
 * The prize badges' shapes (PrizeBadge): one per paid place, flat, so the money reads as a set of stickers. #1 a
 * starburst, #2 a flower, #3 a soft squircle, #4 a stamp's zigzag disc, #5 and on a circle. Each in a 100 box (centred
 * on 50 50); a badge draws them in a -8 -8 116 116 view, so its lift (--raised-cut) and its tip fit. `room` is how wide
 * the amount may run inside the shape.
 */

export type Prize = "burst" | "flower" | "squircle" | "zigzag" | "circle";

const point = (t: number, r: number) => `${(50 + r * Math.cos(t)).toFixed(2)} ${(50 + r * Math.sin(t)).toFixed(2)}`;
const ring = (n: number, r: (k: number, t: number) => number, turn = -Math.PI / 2) =>
  `M${Array.from({ length: n }, (_, k) => {
    const t = turn + (k / n) * 2 * Math.PI;
    return point(t, r(k, t));
  }).join("L")}Z`;

export const shapes: Record<Prize, { d: string; room: number }> = {
  burst: { d: ring(24, (k) => (k % 2 ? 35 : 46)), room: 54 },
  flower: { d: ring(200, (_, t) => 38 + 8 * Math.abs(Math.sin(4 * t))), room: 62 },
  squircle: { d: ring(160, (_, t) => 44 / (Math.abs(Math.cos(t)) ** 4 + Math.abs(Math.sin(t)) ** 4) ** 0.25), room: 72 },
  zigzag: { d: ring(40, (k) => (k % 2 ? 40 : 46), -Math.PI / 2 + Math.PI / 40), room: 62 },
  circle: { d: ring(96, () => 44), room: 66 },
};

const order: readonly Prize[] = ["burst", "flower", "squircle", "zigzag", "circle"];

/** The badge a place gets: the burst for #1, then the flower, the squircle, the zigzag and the circle. */
export const prizeShape = (place: number): Prize => order[Math.min(Math.max(place, 1), order.length) - 1] ?? "circle";
