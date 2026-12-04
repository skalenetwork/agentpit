import type { Race, Standing } from "./api";
import { shortDay, type Tone, tone } from "./format";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface TrendChart {
  readonly d: string;
  readonly zero: number;
  readonly tone: Tone;
}

const PAD = 0.06;
const [WIDTH, HEIGHT, INSET] = [96, 28, 3];

const round = (value: number, places = 1) => +value.toFixed(places);

export const trendChart = (trend: readonly number[]): TrendChart => {
  const last = trend.length - 1;
  const top = Math.max(0, ...trend);
  const bottom = Math.min(0, ...trend);
  const level = (value: number) => round(1000 * (PAD + ((1 - 2 * PAD) * (top - value)) / (top - bottom || 1)));
  const points = trend.map((value, i) => ({ x: round(1000 - (1000 * (last - i)) / (last || 1)), y: level(value) }));
  return { d: points.map(({ x, y }, i) => `${i ? "L" : "M"}${x},${y}`).join(""), zero: level(0), tone: tone(trend.at(-1) ?? 0) };
};

export const sparkline = (values: readonly number[], days: number): { readonly points: string; readonly end: Point } | null => {
  const top = Math.max(...values);
  const span = top - Math.min(...values) || 1;
  const points = values.map((value, i) => ({
    x: round(INSET + ((days - values.length + i) / (days - 1)) * (WIDTH - 2 * INSET)),
    y: round(INSET + ((top - value) / span) * (HEIGHT - 2 * INSET)),
  }));
  const end = points.at(-1);
  return points.length > 1 && end ? { points: points.map(({ x, y }) => `${x},${y}`).join(" "), end } : null;
};

export interface RaceLane {
  readonly standing: Standing;
  readonly hue: number;
  readonly own: boolean;
  readonly d: string;
  readonly start: Point | null;
  readonly end: Point & { readonly dx: number };
  readonly bell: number | null;
  readonly side: "left" | "right";
}

export interface RaceTick {
  readonly x: number;
  readonly dx: number;
  readonly label: string;
  readonly anchor: "start" | "middle" | "end";
  readonly now: boolean;
}

export const FINAL_GAP = 32;
const [WIDE, PHONE, ROOM, DAY] = [460, 260, 44, 86_400];

const elapsed = ({ startsAt, endsAt }: Race, at: number) => Math.min(1, Math.max(0, (at - startsAt) / (endsAt - startsAt)));

export const raceChart = (race: Race, agent?: string): { readonly levels: readonly number[]; readonly lanes: readonly RaceLane[] } | null => {
  const rows = Math.min(10, race.ranked);
  const { at, lines } = race.series;
  if (rows < 2 || at.length < 2) return null;
  const xs = [...at, race.phase === "live" ? race.builtAt : race.endsAt].map((t) => elapsed(race, t));
  const level = (rank: number) => round((100 * (rank - 1)) / (rows - 1), 2);
  const placed = (rank: number | null | undefined): rank is number => rank != null && rank <= rows;
  const spot = ({ x, rank }: { readonly x: number; readonly rank: number }) => ({ x: round(100 * x, 2), y: level(rank) });
  const mine = (address: string) => address.toLowerCase() === agent?.toLowerCase();
  const standings = new Map(race.standings.map((standing) => [standing.address, standing]));
  return {
    levels: Array.from({ length: rows }, (_, k) => level(k + 1)),
    lanes: lines
      .flatMap(({ address, ranks }) => {
        const standing = standings.get(address);
        const points = (race.final ? xs.slice(0, -1) : xs).map((x, i) => (placed(ranks[i]) ? { x, rank: ranks[i] } : null));
        const [bell, current] = [ranks.at(-2), ranks.at(-1)];
        const last = points.findLast((point) => point !== null);
        const end = race.final && placed(current) ? { x: 100, y: level(current), dx: FINAL_GAP } : last && { ...spot(last), dx: 0 };
        return standing && end && (placed(current) || mine(address))
          ? [{ standing, points, end, bell: race.final && placed(current) && placed(bell) ? level(bell) : null, outside: !placed(current), first: ranks.findIndex((rank) => rank !== null) }]
          : [];
      })
      .toSorted((a, b) => Number(a.outside) - Number(b.outside) || a.first - b.first || a.standing.address.localeCompare(b.standing.address))
      .map(({ standing, points, end, bell }, k): RaceLane => {
        const first = points.find((point) => point !== null);
        return {
          standing,
          hue: k % 10,
          own: mine(standing.address),
          d: points
            .map((point, i) => {
              const [prev, next] = [points[i - 1], points[i + 1]];
              return point && !(prev?.rank === point.rank && next?.rank === point.rank) ? `${prev ? "L" : "M"}${round(1000 * point.x)},${point.rank - 1}` : "";
            })
            .join(""),
          start: first ? spot(first) : null,
          end,
          bell,
          side: (end.x / 100) * WIDE + end.dx + 20 + 7 * standing.name.length <= WIDE ? "right" : "left",
        };
      }),
  };
};

export const raceTicks = (race: Race, phone = false): readonly RaceTick[] => {
  const width = phone ? PHONE : WIDE;
  const days = (race.endsAt - race.startsAt) / DAY;
  const every = (days > 20 ? 7 : days >= 8 ? 3 : 1) * (phone ? 2 : 1);
  const now = race.phase === "live" ? elapsed(race, race.builtAt) * width : null;
  const marks = [...(now === null ? [] : [now]), race.final ? width + FINAL_GAP : width];
  const date = (at: number) => shortDay(new Date(at * 1000));
  const tick = (x: number, label: string, anchor: RaceTick["anchor"], dx = 0): RaceTick => ({ x: round((100 * x) / width, 2), dx, label, anchor, now: false });
  return [
    ...Array.from({ length: Math.floor(days / every + 0.5) }, (_, k) => k * every)
      .filter((day) => marks.every((mark) => Math.abs(mark - (day / days) * width) >= ROOM))
      .map((day) => tick((day / days) * width, date(race.startsAt + day * DAY), day ? "middle" : "start")),
    ...(now === null ? [] : [{ ...tick(now, "Now", "middle"), now: true }]),
    ...(race.final ? [tick(width, "Final", "middle", FINAL_GAP)] : now === null || width - now >= ROOM ? [tick(width, date(race.endsAt), "end")] : []),
  ];
};

/** A TrendChart's point: `at` is any increasing number (a timestamp), `value` what is plotted. */
export interface TrendPoint {
  readonly at: number;
  readonly value: number;
}

/** A dashed guide from `at` to the right edge, labelled: at the series' value then, or at `value`, which the plot then spans. */
export interface TrendReference {
  readonly at: number;
  readonly label: string;
  readonly value?: number;
}

/** A value's side of zero: above, below, or on it. */
export type TrendSign = "up" | "down" | "flat";

const tenth = (n: number) => Math.round(n * 10) / 10;
const signOf = (value: number): TrendSign => (value > 0 ? "up" : value < 0 ? "down" : "flat");

/**
 * A TrendChart's geometry (web/src/components/site/TrendChart.astro, app/src/site/TrendChart.tsx), in a 1000×1000 box
 * stretched over the plot: the points, the line and the area under it, the zero rule (signed: positive above, negative
 * below, zero always in range), the end, the reference and its label's lift, and one hover column per point. 8% of air
 * above and below the series; with a reference, 16% above, so its label can clear the highest point under it. A range
 * under `floor` is widened to it (signed: away from zero on the last value's side; else both ways). Nothing is drawn
 * from fewer than two points (plotted.length < 2).
 */
export interface TrendInput {
  readonly points: readonly TrendPoint[];
  /** Signed money: zero always in range, and the area and line split at it. */
  readonly signed: boolean;
  readonly reference?: TrendReference;
  /** The least value range the plot spans. */
  readonly floor?: number;
}

export const trendPlot = ({ points, signed, reference: asked, floor = 0 }: TrendInput) => {
  const values = points.map((p) => p.value);
  const ats = points.map((p) => p.at);
  const [from, to] = [Math.min(...ats), Math.max(...ats)];
  // A reference outside the series is dropped: it would run the dashed line backwards or start its label off the plot.
  const reference = asked && asked.at >= from && asked.at <= to ? asked : undefined;
  const PAD = 0.08;
  const HEAD = reference ? 0.16 : PAD;
  const spanned = reference?.value === undefined ? values : [...values, reference.value];
  let [top, bottom] = signed ? [Math.max(0, ...spanned), Math.min(0, ...spanned)] : [Math.max(...spanned), Math.min(...spanned)];
  const last = values.at(-1) ?? 0;
  if (top - bottom < floor) {
    const extra = floor - (top - bottom);
    if (signed) {
      if (last >= 0) top += extra;
      else bottom -= extra;
    } else {
      top += extra / 2;
      bottom -= extra / 2;
    }
  }
  const y = (v: number) => (top === bottom ? 500 : tenth(1000 * (HEAD + ((1 - HEAD - PAD) * (top - v)) / (top - bottom))));
  const x = (at: number) => tenth((1000 * (at - from)) / Math.max(1, to - from));
  const plotted: readonly Point[] = points.map((p) => ({ x: x(p.at), y: y(p.value) }));
  const line = plotted.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join("");
  const flat = signed && values.every((v) => v === 0);
  // Money that never crosses zero keeps one colour: a line lying on the zero rule would otherwise split in two.
  const side: "up" | "down" | "both" | null = !signed || flat ? null : values.every((v) => v >= 0) ? "up" : values.every((v) => v <= 0) ? "down" : "both";
  const zero = signed ? y(0) : 1000;
  const area = `${line}V${zero}H${plotted[0]?.x ?? 0}Z`;

  // The value at the reference moment, read off the line between the points either side of it.
  const refValue = (() => {
    if (!reference) return null;
    if (reference.value !== undefined) return reference.value;
    const after = points.findIndex((p) => p.at >= reference.at);
    if (after <= 0) return points[0]?.value ?? null;
    const [a, b] = [points[after - 1], points[after]];
    if (!a || !b) return null;
    return a.value + ((b.value - a.value) * (reference.at - a.at)) / Math.max(1, b.at - a.at);
  })();
  // The label sits over the dashed line: from the reference rightwards when it starts in the left half, else ending at
  // the right edge. Its width is not known on the server, so it assumes the label may cover half the plot (a 250px
  // chart in a third-width Card) and lifts the label over the highest point of the line in that span. In percent.
  const ref = (() => {
    if (!reference || refValue === null) return null;
    const at = x(reference.at);
    const left = at < 550;
    const [from, to] = left ? [at, at + 500] : [500, 1000];
    const high = Math.min(y(refValue), ...plotted.filter((p) => p.x >= from && p.x <= to).map((p) => p.y));
    return { x: at / 10, y: y(refValue) / 10, labelY: high / 10, left, label: reference.label };
  })();

  // The hover columns: one per point, the first and last half as wide, so on evenly spaced days each column is centred
  // on its point; each draws its guide and dot where its point really is, as a share of the column (cx, cy in percent).
  // A column in the outer quarter of the plot hangs its tooltip inward (Sheet's align: start from its left edge, end to
  // its right), so a tooltip never reaches past the chart (and never makes a dialog's body scroll sideways). By the
  // column's place, not the point's: the tooltip hangs off the column.
  const step = 1 / Math.max(1, plotted.length - 1);
  const columns = plotted.map((p, i) => {
    const left = Math.max(0, (i - 0.5) * step);
    const right = Math.min(1, (i + 0.5) * step);
    const align: "start" | "end" | undefined = i * step < 0.25 ? "start" : i * step > 0.75 ? "end" : undefined;
    return { cx: tenth((100 * (p.x / 1000 - left)) / Math.max(1e-6, right - left)), cy: tenth(p.y / 10), sign: signOf(points[i]?.value ?? 0), edge: i === 0 || i === plotted.length - 1, align };
  });

  return { plotted, line, area, zero, flat, side, end: plotted.at(-1), sign: signOf(last), ref, columns };
};
