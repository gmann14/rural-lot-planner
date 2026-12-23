/** Works out how a lot sits on a sheet of paper at a round scale. Paper units are millimetres. */
import { bounds, type Pt } from "./geometry";
import { fromUnits, type Units } from "./units";

export interface Paper {
  readonly id: string;
  readonly name: string;
  readonly width: number;
  readonly height: number;
}

/** Landscape sizes. */
export const PAPERS: readonly Paper[] = [
  { id: "letter", name: "Letter", width: 279.4, height: 215.9 },
  { id: "a4", name: "A4", width: 297, height: 210 },
  { id: "tabloid", name: "Tabloid (11 × 17)", width: 431.8, height: 279.4 },
  { id: "a3", name: "A3", width: 420, height: 297 },
];

/** Round scales in each system. In feet these are the engineer's scales: 1 inch to 10, 20, 30 feet and so on. */
export const SCALES: Readonly<Record<Units, readonly number[]>> = {
  m: [50, 100, 200, 250, 500, 750, 1000, 1250, 1500, 2000, 2500, 5000, 10000, 20000],
  ft: [48, 96, 120, 240, 360, 480, 600, 720, 1200, 2400, 3600, 4800, 6000, 12000, 24000],
};

export const scaleName = (scale: number, u: Units): string => (u === "ft" ? `1 in = ${Number((scale / 12).toFixed(2))} ft (1:${scale})` : `1:${scale}`);
export const PAGE_MARGIN = 10;
export const TITLE_HEIGHT = 27;
const LABEL_ROOM = 9;

export interface Sheet {
  readonly paper: Paper;
  /** The 500 in 1:500. */
  readonly scale: number;
  /** False when the chosen scale is too large for the paper. */
  readonly fits: boolean;
  readonly toPaper: (p: Pt) => Pt;
  readonly frame: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  /** The printed scale bar: its ground length in the units in use, and its length on paper. */
  readonly bar: { readonly ground: number; readonly paper: number };
}

export function layOutSheet(corners: readonly Pt[], paper: Paper, units: Units, scale?: number | null): Sheet | null {
  const b = bounds(corners);
  if (!b || corners.length < 3) return null;
  const frame = { x: PAGE_MARGIN, y: PAGE_MARGIN, width: paper.width - 2 * PAGE_MARGIN, height: paper.height - 2 * PAGE_MARGIN - TITLE_HEIGHT };
  const need = (s: number): boolean =>
    ((b.maxX - b.minX) * 1000) / s <= frame.width - 2 * LABEL_ROOM && ((b.maxY - b.minY) * 1000) / s <= frame.height - 2 * LABEL_ROOM;
  const s = scale ?? SCALES[units].find(need) ?? SCALES[units].at(-1) ?? 20000;
  const k = 1000 / s;
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  const mx = frame.x + frame.width / 2, my = frame.y + frame.height / 2;
  const ground = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000].filter((n) => fromUnits(n, units) * k <= 50).at(-1) ?? 1;
  const bar = { ground, paper: fromUnits(ground, units) * k };
  return { paper, scale: s, fits: need(s), frame, bar, toPaper: (p) => ({ x: mx + (p.x - cx) * k, y: my - (p.y - cy) * k }) };
}
