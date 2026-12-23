/**
 * The geometry is compared with methods that share none of its code: the polygon-clipping library
 * for overlap and containment, plain interval arithmetic for flush rectangles, and walking the
 * outlines in small steps for distances.
 */
import * as fc from "fast-check";
import pc, { type Polygon } from "polygon-clipping";
import { describe, expect, it } from "vitest";
import {
  area, edges, insideLot, interiorPoint, isSimple, linkToSegment, locate, polygonsOverlap, rectangle, shapeLink, shapesOverlap, signedArea, triangulate,
  type Pt, type Shape,
} from "../../src/lib/geometry";
import { concave, lShape, point, real, rect, RUNS, turn } from "./arbitraries";

const polygon = (points: readonly Pt[]): Shape => ({ core: "polygon", points, radius: 0 });
const ring = (p: readonly Pt[]): Polygon => [p.map((q): [number, number] => [q.x, q.y])];
const clippedArea = (r: ReturnType<typeof pc.intersection>): number =>
  r.reduce((t, poly) => t + poly.reduce((s, hole, i) => s + (i ? -1 : 1) * shoelace(hole), 0), 0);
function shoelace(r: readonly (readonly [number, number])[]): number {
  let t = 0;
  for (let i = 0; i + 1 < r.length; i++) t += (r[i]?.[0] ?? 0) * (r[i + 1]?.[1] ?? 0) - (r[i + 1]?.[0] ?? 0) * (r[i]?.[1] ?? 0);
  return Math.abs(t) / 2;
}
/**
 * Runs the clipping library. It throws on some nearly coincident edges, which is its own known limit,
 * so those cases are skipped and counted: `skipped` must stay a small share of the runs.
 */
let skipped = 0;
function clip(run: () => ReturnType<typeof pc.intersection>): number {
  try {
    return clippedArea(run());
  } catch {
    skipped++;
    fc.pre(false);
    return NaN;
  }
}
/** Points every `step` metres along an outline. */
function walk(points: readonly Pt[], closed: boolean, step: number): Pt[] {
  return edges(points, closed).flatMap(([a, b]) => {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    return Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }));
  });
}
const nearest = (as: readonly Pt[], bs: readonly Pt[]): number => {
  let m = Infinity;
  for (const a of as) for (const b of bs) m = Math.min(m, Math.hypot(a.x - b.x, a.y - b.y));
  return m;
};

describe("overlap", () => {
  it("agrees with polygon clipping for rectangles and concave outlines", async () => {
    let hits = 0, misses = 0;
    skipped = 0;
    await fc.assert(
      fc.property(fc.oneof(rect(), concave()), fc.oneof(rect(), concave()), (a, b) => {
        const shared = clip(() => pc.intersection(ring(a), ring(b)));
        fc.pre(shared === 0 || shared > 1e-4);
        if (shared) hits++;
        else misses++;
        expect(polygonsOverlap(a, b)).toBe(shared > 0);
      }),
      { numRuns: RUNS },
    );
    expect(Math.min(hits, misses)).toBeGreaterThan(RUNS / 10);
    expect(skipped).toBeLessThan(RUNS / 50);
  });

  it("is right for flush rectangles sliding along each other at any angle", async () => {
    // Two rectangles share a direction and sit on a 0.5 m grid, so corners keep landing on edges.
    const half = fc.integer({ min: 1, max: 12 }).map((n) => n / 2);
    const place = fc.integer({ min: -12, max: 12 }).map((n) => n / 2);
    let flush = 0;
    await fc.assert(
      fc.property(half, half, half, half, place, place, real(0, 360), point(100), (w1, d1, w2, d2, dx, dy, deg, at) => {
        const gapX = Math.abs(dx) - (w1 + w2), gapY = Math.abs(dy) - (d1 + d2);
        if (gapX === 0 || gapY === 0 || Math.abs(dx) === Math.abs(w1 - w2) || Math.abs(dy) === Math.abs(d1 - d2)) flush++;
        const a = rectangle(at, 2 * w1, 2 * d1, deg);
        const b = rectangle(turn({ x: dx, y: dy }, (deg * Math.PI) / 180, at), 2 * w2, 2 * d2, deg);
        expect(polygonsOverlap(a, b)).toBe(gapX < 0 && gapY < 0);
        expect(polygonsOverlap(b, a)).toBe(gapX < 0 && gapY < 0);
      }),
      { numRuns: RUNS * 4 },
    );
    expect(flush).toBeGreaterThan(RUNS / 2);
  });

  it("counts identical and nested shapes as overlapping, and shared edges as not", () => {
    const a = rectangle({ x: 0, y: 0 }, 10, 6);
    expect(polygonsOverlap(a, a)).toBe(true);
    expect(polygonsOverlap(a, rectangle({ x: 0, y: 0 }, 2, 2))).toBe(true);
    expect(polygonsOverlap(a, rectangle({ x: 10, y: 0 }, 10, 6))).toBe(false);
    expect(polygonsOverlap(a, rectangle({ x: 10, y: 6 }, 10, 6))).toBe(false);
    expect(polygonsOverlap(a, [])).toBe(false);
  });

  it("agrees with stepping along the outlines for wells and driveways", async () => {
    await fc.assert(
      fc.property(rect(), fc.array(point(), { minLength: 1, maxLength: 4 }), real(0.05, 6), (r, line, radius) => {
        const path: Shape = { core: line.length > 1 ? "line" : "point", points: line, radius };
        const steps = line.length > 1 ? walk(line, false, 0.25) : line;
        const inside = steps.some((p) => locate(p, r) === "inside");
        const d = inside ? 0 : nearest(steps, walk(r, true, 0.25));
        fc.pre(Math.abs(d - radius) > 0.3);
        expect(shapesOverlap(polygon(r), path)).toBe(d < radius);
      }),
      { numRuns: RUNS / 3 },
    );
  });
});

describe("distance", () => {
  it("matches the nearest pair found by walking both outlines", async () => {
    const step = 0.4;
    await fc.assert(
      fc.property(fc.oneof(rect(60), concave(25)), fc.oneof(rect(60), concave(25)), (a, b) => {
        const link = shapeLink(polygon(a), polygon(b));
        if (polygonsOverlap(a, b)) {
          expect(link?.distance).toBe(0);
          return;
        }
        const walked = nearest(walk(a, true, step), walk(b, true, step));
        expect(link?.distance).toBeLessThanOrEqual(walked + 1e-9);
        expect(link?.distance).toBeGreaterThanOrEqual(walked - step);
      }),
      { numRuns: RUNS / 3 },
    );
  });

  it("measures to the lot's own corners, not only from the building's", () => {
    // A notch corner pokes at the middle of a wall. Building corners alone read more than the real 1 m.
    const wall = rectangle({ x: -5, y: 0 }, 10, 20);
    const notch: [Pt, Pt][] = [[{ x: 1, y: 0 }, { x: 9, y: 8 }], [{ x: 1, y: 0 }, { x: 9, y: -8 }]];
    for (const side of notch) expect(linkToSegment(polygon(wall), side)?.distance).toBeCloseTo(1, 12);
  });

  it("has ends that are really that far apart, one on each shape", async () => {
    await fc.assert(
      fc.property(rect(60), fc.array(point(), { minLength: 2, maxLength: 4 }), real(0, 3), (r, line, radius) => {
        const l = shapeLink(polygon(r), { core: "line", points: line, radius });
        expect(l).not.toBeNull();
        if (!l || l.distance === 0) return;
        expect(Math.hypot(l.from.x - l.to.x, l.from.y - l.to.y)).toBeCloseTo(l.distance, 6);
        expect(nearest([l.from], walk(r, true, 0.05))).toBeLessThan(0.06);
      }),
      { numRuns: RUNS / 5 },
    );
  });
});

describe("inside the lot", () => {
  it("agrees with polygon clipping on concave lots", async () => {
    let inside = 0, crossing = 0;
    skipped = 0;
    await fc.assert(
      fc.property(concave(70), point(40), real(0.5, 25), real(0.5, 25), real(0, 360), (lot, c, w, d, a) => {
        const r = rectangle(c, w, d, a);
        const outside = clip(() => pc.difference(ring(r), ring(lot)));
        fc.pre(outside === 0 || outside > 1e-4);
        if (outside) crossing++;
        else inside++;
        expect(insideLot(polygon(r), lot)).toBe(outside === 0);
      }),
      { numRuns: RUNS },
    );
    expect(Math.min(inside, crossing)).toBeGreaterThan(RUNS / 10);
    expect(skipped).toBeLessThan(RUNS / 50);
  });

  it("catches a building that crosses the notch of an L with every corner inside", async () => {
    let found = 0;
    await fc.assert(
      fc.property(lShape, real(0.05, 0.95), real(1, 8), real(0.05, 0.9), ({ lot, angle, nx, ny }, slant, width, poke) => {
        // A wall lying across the notch corner at a slant, pushed `poke` of its width past it.
        const dir = Math.PI / 2 + slant * (Math.PI / 2); // up and to the left, so it spans the corner
        const reach = Math.min(nx, ny) * 0.45;
        const normal = { x: Math.sin(dir), y: -Math.cos(dir) };
        const mid = { x: nx + normal.x * width * (poke - 0.5), y: ny + normal.y * width * (poke - 0.5) };
        const flat = rectangle(mid, 2 * reach, width, (dir * 180) / Math.PI);
        const r = flat.map((p) => turn(p, angle));
        const cornersInside = r.every((p) => locate(p, lot) === "inside");
        if (cornersInside) found++;
        expect(insideLot(polygon(r), lot)).toBe(false);
      }),
      { numRuns: RUNS / 2 },
    );
    expect(found).toBeGreaterThan(20);
  });

  it("allows a building flush against the lot line and refuses one a centimetre over", async () => {
    await fc.assert(
      fc.property(lShape, real(2, 15), real(2, 15), ({ lot, angle, nx, ny }, w, d) => {
        fc.pre(d < ny || w < nx); // otherwise it covers the notch corner
        const at = (x: number, y: number) => rectangle({ x, y }, w, d).map((p) => turn(p, angle));
        expect(insideLot(polygon(at(w / 2, d / 2)), lot)).toBe(true);
        expect(insideLot(polygon(at(w / 2 - 0.01, d / 2)), lot)).toBe(false);
        // Under the notch, flush with it, and with its corner on the notch corner.
        if (d < ny && w < nx) expect(insideLot(polygon(at(nx - w / 2 + Math.min(1, w / 4), ny - d / 2)), lot)).toBe(true);
        if (d < ny && w < nx) expect(insideLot(polygon(at(nx - w / 2, ny - d / 2)), lot)).toBe(true);
      }),
      { numRuns: RUNS / 3 },
    );
  });
});

describe("outlines", () => {
  it("cuts any concave outline into triangles that add up to its area", async () => {
    await fc.assert(
      fc.property(concave(), (p) => {
        const parts = triangulate(p).reduce((t, tri) => t + signedArea(tri), 0);
        expect(parts).toBeCloseTo(area(p), 6);
      }),
      { numRuns: RUNS },
    );
  });

  it("finds a label point inside concave outlines", async () => {
    await fc.assert(
      fc.property(concave(), (p) => {
        const c = interiorPoint(p);
        if (c) expect(locate(c, p)).toBe("inside");
      }),
      { numRuns: RUNS / 5 },
    );
  });

  it("refuses outlines that cross themselves or have no area", () => {
    const p = (x: number, y: number): Pt => ({ x, y });
    expect(isSimple([p(0, 0), p(4, 0), p(4, 4), p(0, 4)])).toBe(true);
    expect(isSimple([p(0, 0), p(4, 4), p(4, 0), p(0, 4)])).toBe(false);
    expect(isSimple([p(0, 0), p(4, 0), p(8, 0)])).toBe(false);
    expect(isSimple([p(0, 0), p(4, 0)])).toBe(false);
    expect(isSimple([])).toBe(false);
  });

  it("copes with empty shapes", () => {
    const none: Shape = { core: "line", points: [], radius: 1 };
    expect(shapeLink(none, polygon(rectangle({ x: 0, y: 0 }, 1, 1)))).toBeNull();
    expect(shapesOverlap(none, none)).toBe(false);
    expect(insideLot(none, [])).toBe(false);
    expect(interiorPoint([])).toBeNull();
    expect(area([])).toBe(0);
  });
});
