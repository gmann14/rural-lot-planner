import * as fc from "fast-check";
import { rectangle, signedArea, isSimple, type Pt } from "../../src/lib/geometry";

export const RUNS = 1500;

export const real = (min: number, max: number) => fc.double({ min, max, noNaN: true, noDefaultInfinity: true });
export const point = (r = 60) => fc.record({ x: real(-r, r), y: real(-r, r) });
export const rect = (r = 40) =>
  fc.record({ c: point(r), w: real(0.5, 30), d: real(0.5, 30), a: real(0, 360) }).map(({ c, w, d, a }) => rectangle(c, w, d, a));

/** Star-shaped outlines: always simple, usually concave. */
export const concave = (size = 40) =>
  fc
    .record({ c: point(20), radii: fc.array(real(0.25, 1), { minLength: 5, maxLength: 11 }), turn: real(0, 6.28) })
    .map(({ c, radii, turn }): Pt[] =>
      radii.map((r, i) => {
        const a = turn + (i * 2 * Math.PI) / radii.length;
        return { x: c.x + r * size * Math.cos(a), y: c.y + r * size * Math.sin(a) };
      }))
    .filter((p) => isSimple(p) && Math.abs(signedArea(p)) > 1);

/** An L-shaped lot with its notch in the top right, turned by some angle. */
export const lShape = fc
  .record({ w: real(40, 120), h: real(40, 120), nw: real(0.2, 0.8), nh: real(0.2, 0.8), a: real(0, 6.28) })
  .map(({ w, h, nw, nh, a }) => {
    const flat: Pt[] = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h * nh }, { x: w * nw, y: h * nh }, { x: w * nw, y: h }, { x: 0, y: h }];
    return { lot: flat.map((p) => turn(p, a)), notch: turn({ x: w * nw, y: h * nh }, a), angle: a, w, h, nx: w * nw, ny: h * nh };
  });

export const turn = (p: Pt, a: number, t: Pt = { x: 0, y: 0 }): Pt => ({
  x: p.x * Math.cos(a) - p.y * Math.sin(a) + t.x,
  y: p.x * Math.sin(a) + p.y * Math.cos(a) + t.y,
});
