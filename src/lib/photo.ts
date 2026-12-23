/** Lines an aerial photo up with the ground from points clicked on both. */
import type { Pt } from "./geometry";

export interface PhotoPair {
  /** Pixels: x runs right and y runs down from the top left of the photo. */
  readonly pixel: Pt;
  /** Metres on the ground. */
  readonly ground: Pt;
}

export interface PhotoFit {
  readonly metresPerPixel: number;
  /** Degrees to turn the photo anticlockwise so that north is up. */
  readonly rotation: number;
  /** Ground position is x: a·px − b·py + e, y: −b·px − a·py + f. */
  readonly a: number;
  readonly b: number;
  readonly e: number;
  readonly f: number;
  /** Distance in metres between each clicked point and where the fit puts it. */
  readonly misses: number[];
  readonly rms: number;
  readonly worst: number;
  /** Two points always fit exactly, so the error says nothing until there is a third. */
  readonly checked: boolean;
}

/**
 * Least-squares similarity fit: one scale, one turn and one shift, never a stretch. A stretch would
 * hide a badly clicked point; here it shows up as a miss. Returns null when the points cannot set a scale.
 */
export function fitPhoto(pairs: readonly PhotoPair[]): PhotoFit | null {
  const n = pairs.length;
  if (n < 2) return null;
  let px = 0, py = 0, gx = 0, gy = 0;
  for (const { pixel, ground } of pairs) {
    px += pixel.x / n;
    py -= pixel.y / n; // flip to y up
    gx += ground.x / n;
    gy += ground.y / n;
  }
  let spread = 0, groundSpread = 0, re = 0, im = 0;
  for (const { pixel, ground } of pairs) {
    const u = pixel.x - px, v = -pixel.y - py, x = ground.x - gx, y = ground.y - gy;
    spread += u * u + v * v;
    groundSpread += x * x + y * y;
    re += u * x + v * y;
    im += u * y - v * x;
  }
  if (spread < 1e-9 || groundSpread < 1e-9) return null;
  const a = re / spread, s = im / spread;
  const scale = Math.hypot(a, s);
  if (scale < 1e-9 || !Number.isFinite(scale)) return null;
  const e = gx - a * px + s * py;
  const f = gy - s * px - a * py;
  const fit = { a, b: -s, e, f };
  const misses = pairs.map(({ pixel, ground }) => {
    const g = photoToGround(fit, pixel);
    return Math.hypot(g.x - ground.x, g.y - ground.y);
  });
  return {
    ...fit,
    metresPerPixel: scale,
    rotation: (Math.atan2(s, a) * 180) / Math.PI,
    misses,
    rms: Math.sqrt(misses.reduce((t, m) => t + m * m, 0) / n),
    worst: Math.max(...misses),
    checked: n > 2,
  };
}

type Coefficients = Pick<PhotoFit, "a" | "b" | "e" | "f">;

export function photoToGround(fit: Coefficients, p: Pt): Pt {
  return { x: fit.a * p.x - fit.b * p.y + fit.e, y: -fit.b * p.x - fit.a * p.y + fit.f };
}

export function groundToPhoto(fit: Coefficients, g: Pt): Pt {
  const k = fit.a * fit.a + fit.b * fit.b;
  const x = g.x - fit.e, y = g.y - fit.f;
  return { x: (fit.a * x - fit.b * y) / k, y: (-fit.b * x - fit.a * y) / k };
}
