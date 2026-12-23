/** Works out how a lot sits on a sheet of paper at a round scale. Paper units are millimetres. */
import { bounds, type Pt } from "./geometry";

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

export const SCALES = [50, 100, 200, 250, 500, 750, 1000, 1250, 1500, 2000, 2500, 5000, 10000, 20000] as const;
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
  /** Ground length of the printed scale bar, in metres. */
  readonly bar: number;
}

export function layOutSheet(corners: readonly Pt[], paper: Paper, scale?: number): Sheet | null {
  const b = bounds(corners);
  if (!b || corners.length < 3) return null;
  const frame = { x: PAGE_MARGIN, y: PAGE_MARGIN, width: paper.width - 2 * PAGE_MARGIN, height: paper.height - 2 * PAGE_MARGIN - TITLE_HEIGHT };
  const need = (s: number): boolean =>
    ((b.maxX - b.minX) * 1000) / s <= frame.width - 2 * LABEL_ROOM && ((b.maxY - b.minY) * 1000) / s <= frame.height - 2 * LABEL_ROOM;
  const s = scale ?? SCALES.find(need) ?? SCALES[SCALES.length - 1] ?? 20000;
  const k = 1000 / s;
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  const mx = frame.x + frame.width / 2, my = frame.y + frame.height / 2;
  const bar = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].filter((m) => m * k <= 50).at(-1) ?? 1;
  return { paper, scale: s, fits: need(s), frame, bar, toPaper: (p) => ({ x: mx + (p.x - cx) * k, y: my - (p.y - cy) * k }) };
}
