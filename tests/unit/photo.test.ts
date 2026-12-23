import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Pt } from "../../src/lib/geometry";
import { fitPhoto, groundToPhoto, photoToGround } from "../../src/lib/photo";
import { point, real, RUNS } from "./arbitraries";

/** The same fit by brute force: normal equations for the four unknowns, solved by elimination. */
function solveFit(pairs: { pixel: Pt; ground: Pt }[]): number[] {
  const m = Array.from({ length: 4 }, () => new Array<number>(5).fill(0));
  for (const { pixel: p, ground: g } of pairs) {
    for (const [row, want] of [[[p.x, -p.y, 1, 0], g.x], [[-p.y, -p.x, 0, 1], g.y]] as [number[], number][]) {
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 4; j++) m[i]![j]! += row[i]! * row[j]!;
        m[i]![4]! += row[i]! * want;
      }
    }
  }
  for (let i = 0; i < 4; i++) {
    let k = i;
    for (let r = i; r < 4; r++) if (Math.abs(m[r]![i]!) > Math.abs(m[k]![i]!)) k = r;
    [m[i], m[k]] = [m[k]!, m[i]!];
    for (let r = 0; r < 4; r++) {
      if (r === i) continue;
      const q = m[r]![i]! / m[i]![i]!;
      for (let c = i; c < 5; c++) m[r]![c]! -= q * m[i]![c]!;
    }
  }
  return m.map((r, i) => r[4]! / r[i]!);
}

const camera = fc.record({ scale: real(0.02, 0.5), turn: real(0, 6.28), at: point(200) });
const look = (c: { scale: number; turn: number; at: Pt }, p: Pt): Pt => {
  const u = p.x * c.scale, v = -p.y * c.scale;
  return { x: u * Math.cos(c.turn) - v * Math.sin(c.turn) + c.at.x, y: u * Math.sin(c.turn) + v * Math.cos(c.turn) + c.at.y };
};
const pixels = (minLength: number) =>
  fc.array(fc.record({ x: real(0, 4000), y: real(0, 3000) }), { minLength, maxLength: 9 }).filter((ps) => {
    const w = Math.max(...ps.map((p) => p.x)) - Math.min(...ps.map((p) => p.x));
    return w > 200;
  });

describe("photo fit", () => {
  it("finds the scale, turn and place of an exact photo", async () => {
    await fc.assert(
      fc.property(camera, pixels(2), (c, ps) => {
        const fit = fitPhoto(ps.map((pixel) => ({ pixel, ground: look(c, pixel) })));
        expect(fit?.metresPerPixel).toBeCloseTo(c.scale, 9);
        expect(fit?.worst).toBeLessThan(1e-6);
        expect(fit?.checked).toBe(ps.length > 2);
      }),
      { numRuns: RUNS / 3 },
    );
  });

  it("matches a brute-force least-squares solve when clicks are off", async () => {
    await fc.assert(
      fc.property(camera, pixels(3), fc.array(point(3), { minLength: 9, maxLength: 9 }), (c, ps, slips) => {
        const pairs = ps.map((pixel, i) => {
          const g = look(c, pixel), s = slips[i] ?? { x: 0, y: 0 };
          return { pixel, ground: { x: g.x + s.x, y: g.y + s.y } };
        });
        const fit = fitPhoto(pairs);
        expect(fit).not.toBeNull();
        if (!fit) return;
        // Unknowns: x = a·px + s·(−py)·(−1)…, written as x = a·px − s·(−py) and y = s·px + a·(−py).
        const [a, minusS, e, f] = solveFit(pairs);
        const other = { a: a!, b: minusS!, e: e!, f: f! };
        for (const p of [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 0, y: 3000 }]) {
          const g = photoToGround(fit, p);
          const h = { x: other.a * p.x + other.b * -p.y + other.e, y: other.a * -p.y - other.b * p.x + other.f };
          expect(Math.hypot(g.x - h.x, g.y - h.y)).toBeLessThan(1e-5);
        }
      }),
      { numRuns: RUNS / 3 },
    );
  });

  it("goes there and back", async () => {
    await fc.assert(
      fc.property(camera, pixels(3), point(500), (c, ps, g) => {
        const fit = fitPhoto(ps.map((pixel) => ({ pixel, ground: look(c, pixel) })));
        if (!fit) throw new Error("no fit");
        const back = photoToGround(fit, groundToPhoto(fit, g));
        expect(Math.hypot(back.x - g.x, back.y - g.y)).toBeLessThan(1e-6);
      }),
      { numRuns: RUNS / 5 },
    );
  });

  it("shows a bad click as a miss rather than hiding it", () => {
    const c = { scale: 0.1, turn: 0.3, at: { x: 0, y: 0 } };
    const ps = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 800 }, { x: 0, y: 800 }];
    const pairs = ps.map((pixel, i) => ({ pixel: i === 2 ? { x: pixel.x + 50, y: pixel.y } : pixel, ground: look(c, pixel) }));
    const fit = fitPhoto(pairs);
    expect(fit?.worst).toBeGreaterThan(1);
    expect(fit?.misses.indexOf(fit.worst)).toBe(2);
  });

  it("returns nothing when there is too little to go on", () => {
    const p = { pixel: { x: 5, y: 5 }, ground: { x: 1, y: 1 } };
    expect(fitPhoto([])).toBeNull();
    expect(fitPhoto([p])).toBeNull();
    expect(fitPhoto([p, p])).toBeNull();
    expect(fitPhoto([p, { pixel: { x: 9, y: 5 }, ground: { x: 1, y: 1 } }])).toBeNull();
  });
});
