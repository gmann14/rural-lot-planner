/**
 * Plane geometry for lots, buildings, wells and pipes.
 * Units are metres, x runs east and y runs north.
 *
 * Every placed thing is a "shape": a core (a point, a line or a filled polygon) grown by a radius.
 * A well is a point with a radius, a driveway is a line with half its width as the radius, and a
 * building is a polygon with no radius. One distance function then covers every pair.
 */

export interface Pt {
  readonly x: number;
  readonly y: number;
}

export type Segment = readonly [Pt, Pt];

export interface Shape {
  readonly core: "point" | "line" | "polygon";
  readonly points: readonly Pt[];
  readonly radius: number;
}

/** Shapes closer than this (one micron) count as touching, not overlapping. It absorbs rounding. */
export const TOUCH = 1e-6;

export const pt = (x: number, y: number): Pt => ({ x, y });
export const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
export const cross = (a: Pt, b: Pt): number => a.x * b.y - a.y * b.x;
export const dot = (a: Pt, b: Pt): number => a.x * b.x + a.y * b.y;
export const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** The line segments of a path. A closed path also joins its last point to its first. */
export function edges(points: readonly Pt[], closed: boolean): Segment[] {
  const out: Segment[] = [];
  let prev: Pt | undefined;
  for (const p of points) {
    if (prev) out.push([prev, p]);
    prev = p;
  }
  const first = points[0];
  if (closed && prev && first && points.length > 2) out.push([prev, first]);
  return out;
}

/** Area with a sign: positive when the points run anticlockwise. */
export function signedArea(poly: readonly Pt[]): number {
  let twice = 0;
  for (const [a, b] of edges(poly, true)) twice += cross(a, b);
  return twice / 2;
}

export const area = (poly: readonly Pt[]): number => Math.abs(signedArea(poly));

export function perimeter(poly: readonly Pt[]): number {
  return edges(poly, true).reduce((sum, [a, b]) => sum + dist(a, b), 0);
}

export function bounds(points: readonly Pt[]): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (!points.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}

/** Corners of a rectangle centred on (x, y), turned anticlockwise by `rotation` degrees. */
export function rectangle(centre: Pt, width: number, depth: number, rotation = 0): Pt[] {
  const a = (rotation * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  const w = width / 2, d = depth / 2;
  return ([[-w, -d], [w, -d], [w, d], [-w, d]] as const).map(([u, v]) => ({
    x: centre.x + u * c - v * s,
    y: centre.y + u * s + v * c,
  }));
}

export interface Nearest {
  readonly point: Pt;
  readonly distance: number;
}

export function nearestOnSegment(p: Pt, [a, b]: Segment): Nearest {
  const d = sub(b, a);
  const len2 = dot(d, d);
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), d) / len2));
  const point = { x: a.x + t * d.x, y: a.y + t * d.y };
  return { point, distance: dist(p, point) };
}

export type Side = "inside" | "edge" | "outside";

/** Where a point lies relative to a simple polygon. Within TOUCH of an edge counts as on the edge. */
export function locate(p: Pt, poly: readonly Pt[]): Side {
  if (poly.length < 3) return "outside";
  let inside = false;
  for (const seg of edges(poly, true)) {
    if (nearestOnSegment(p, seg).distance <= TOUCH) return "edge";
    const [a, b] = seg;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside ? "inside" : "outside";
}

/** The point where two segments properly cross, if they do. Touching ends do not count. */
export function crossing([a, b]: Segment, [c, d]: Segment): Pt | null {
  const r = sub(b, a), s = sub(d, c);
  const denom = cross(r, s);
  if (denom === 0) return null;
  const t = cross(sub(c, a), s) / denom;
  const u = cross(sub(c, a), r) / denom;
  if (t <= 0 || t >= 1 || u <= 0 || u >= 1) return null;
  return lerp(a, b, t);
}

export interface Link {
  readonly distance: number;
  /** The two ends of the shortest line between the shapes. */
  readonly from: Pt;
  readonly to: Pt;
}

/**
 * Shortest link between two segments. When they do not cross, the shortest link always has an end
 * on one of the four segment ends, so both segments' ends have to be tried.
 */
export function segmentLink(s: Segment, t: Segment): Link {
  const x = crossing(s, t);
  if (x) return { distance: 0, from: x, to: x };
  let best: Link = { distance: Infinity, from: s[0], to: t[0] };
  for (const p of s) {
    const n = nearestOnSegment(p, t);
    if (n.distance < best.distance) best = { distance: n.distance, from: p, to: n.point };
  }
  for (const p of t) {
    const n = nearestOnSegment(p, s);
    if (n.distance < best.distance) best = { distance: n.distance, from: n.point, to: p };
  }
  return best;
}

/** Self-crossing or doubled-back outlines have no clear inside, so they are refused elsewhere. */
export function isSimple(poly: readonly Pt[]): boolean {
  if (poly.length < 3 || area(poly) <= TOUCH) return false;
  const es = edges(poly, true);
  for (let i = 0; i < es.length; i++) {
    for (let j = i + 1; j < es.length; j++) {
      const a = es[i], b = es[j];
      if (!a || !b) continue;
      const next = j === i + 1;
      const wrap = i === 0 && j === es.length - 1;
      if (next || wrap) {
        // Neighbours share one corner. They clash only if one folds back along the other.
        const corner = next ? a[1] : a[0];
        const p = next ? a[0] : a[1];
        const q = next ? b[1] : b[0];
        const u = sub(p, corner), v = sub(q, corner);
        const size = Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y);
        if (size === 0 || (Math.abs(cross(u, v)) <= 1e-12 * size && dot(u, v) > 0)) return false;
      } else if (segmentLink(a, b).distance <= TOUCH) return false;
    }
  }
  return true;
}

type Triangle = readonly [Pt, Pt, Pt];

/** Cuts a simple polygon, concave or not, into triangles by clipping ears. */
export function triangulate(poly: readonly Pt[]): Triangle[] {
  const pts = signedArea(poly) < 0 ? [...poly].reverse() : [...poly];
  const out: Triangle[] = [];
  while (pts.length > 3) {
    const n = pts.length;
    let cut = -1;
    let flattest = -1;
    let flattestTurn = Infinity;
    for (let i = 0; i < n; i++) {
      const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n];
      if (!a || !b || !c) continue;
      const turn = cross(sub(b, a), sub(c, b));
      if (Math.abs(turn) < flattestTurn) {
        flattestTurn = Math.abs(turn);
        flattest = i;
      }
      if (turn <= 0) continue;
      const blocked = pts.some((p) => p !== a && p !== b && p !== c && inTriangle(p, a, b, c));
      if (!blocked) {
        cut = i;
        break;
      }
    }
    // Rounding can leave only corners on a straight line. Dropping the flattest one loses no area.
    const i = cut >= 0 ? cut : flattest;
    const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n];
    if (cut >= 0 && a && b && c) out.push([a, b, c]);
    pts.splice(i, 1);
  }
  const [a, b, c] = pts;
  if (a && b && c && cross(sub(b, a), sub(c, b)) > 0) out.push([a, b, c]);
  return out;
}

function inTriangle(p: Pt, a: Pt, b: Pt, c: Pt): boolean {
  return cross(sub(b, a), sub(p, a)) >= 0 && cross(sub(c, b), sub(p, b)) >= 0 && cross(sub(a, c), sub(p, c)) >= 0;
}

/**
 * Separating axis test for two convex polygons: they overlap unless some edge direction has a gap.
 * Corner-in-polygon tests miss flush shapes, because a corner that lands exactly on the other
 * outline is neither inside nor crossing. This test compares extents, so flush edges are ordinary.
 */
export function convexOverlap(a: readonly Pt[], b: readonly Pt[]): boolean {
  for (const [p, q] of [...edges(a, true), ...edges(b, true)]) {
    const len = dist(p, q);
    if (len === 0) continue;
    const nx = (q.y - p.y) / len, ny = (p.x - q.x) / len;
    let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
    for (const v of a) {
      const h = (v.x - p.x) * nx + (v.y - p.y) * ny;
      minA = Math.min(minA, h);
      maxA = Math.max(maxA, h);
    }
    for (const v of b) {
      const h = (v.x - p.x) * nx + (v.y - p.y) * ny;
      minB = Math.min(minB, h);
      maxB = Math.max(maxB, h);
    }
    if (Math.min(maxA, maxB) - Math.max(minA, minB) <= TOUCH) return false;
  }
  return true;
}

const isConvex = (poly: readonly Pt[]): boolean => {
  const n = poly.length;
  let sign = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n], c = poly[(i + 2) % n];
    if (!a || !b || !c) continue;
    const turn = Math.sign(cross(sub(b, a), sub(c, b)));
    if (turn !== 0 && sign !== 0 && turn !== sign) return false;
    if (turn !== 0) sign = turn;
  }
  return true;
};

const convexParts = (poly: readonly Pt[]): (readonly Pt[])[] =>
  isConvex(poly) && isSimple(poly) ? [poly] : triangulate(poly);

/** True when two simple polygons share some area. Sharing only an edge or a corner is not overlap. */
export function polygonsOverlap(a: readonly Pt[], b: readonly Pt[]): boolean {
  if (a.length < 3 || b.length < 3) return false;
  const partsB = convexParts(b);
  return convexParts(a).some((p) => partsB.some((q) => convexOverlap(p, q)));
}

/** Shortest link between two shapes' cores, ignoring radii. Zero when one core lies on the other. */
function coreLink(a: Shape, b: Shape): Link | null {
  const a0 = a.points[0], b0 = b.points[0];
  if (!a0 || !b0) return null;
  if (a.core === "polygon" && locate(b0, a.points) !== "outside") return { distance: 0, from: b0, to: b0 };
  if (b.core === "polygon" && locate(a0, b.points) !== "outside") return { distance: 0, from: a0, to: a0 };
  const ea = coreEdges(a), eb = coreEdges(b);
  let best: Link | null = null;
  for (const s of ea) {
    for (const t of eb) {
      const l = segmentLink(s, t);
      if (!best || l.distance < best.distance) best = l;
      if (best.distance === 0) return best;
    }
  }
  return best;
}

function coreEdges(s: Shape): Segment[] {
  const first = s.points[0];
  if (!first) return [];
  if (s.core === "point" || s.points.length === 1) return [[first, first]];
  return edges(s.points, s.core === "polygon");
}

/** Shortest edge-to-edge distance between two shapes: zero when they touch or overlap. */
export function shapeLink(a: Shape, b: Shape): Link | null {
  const l = coreLink(a, b);
  if (!l) return null;
  const gap = l.distance - a.radius - b.radius;
  if (gap <= 0) {
    const mid = lerp(l.from, l.to, 0.5);
    return { distance: 0, from: mid, to: mid };
  }
  return {
    distance: gap,
    from: lerp(l.from, l.to, a.radius / l.distance),
    to: lerp(l.to, l.from, b.radius / l.distance),
  };
}

export function shapesOverlap(a: Shape, b: Shape): boolean {
  if (a.core === "polygon" && b.core === "polygon" && a.radius === 0 && b.radius === 0) {
    return polygonsOverlap(a.points, b.points);
  }
  const l = coreLink(a, b);
  return !!l && l.distance < a.radius + b.radius - TOUCH;
}

/** Shortest link from a shape to one line, such as a lot side. */
export function linkToSegment(shape: Shape, side: Segment): Link | null {
  return shapeLink(shape, { core: "line", points: side, radius: 0 });
}

/**
 * True when the whole shape is inside the lot. Touching the lot line from inside is allowed.
 *
 * Testing corners is not enough: on an L-shaped lot a building can have every corner inside and
 * still cross the notch. Here each edge is cut wherever it meets the lot line and every piece is
 * tested. A lot has no holes, so if the whole outline is inside, everything within it is too.
 */
export function insideLot(shape: Shape, lot: readonly Pt[]): boolean {
  if (lot.length < 3 || !shape.points.length) return false;
  if (shape.points.some((p) => locate(p, lot) === "outside")) return false;
  const lotEdges = edges(lot, true);
  for (const seg of coreEdges(shape)) {
    const [a, b] = seg;
    const len = dist(a, b);
    if (len <= TOUCH) continue;
    const cuts = [0, 1];
    for (const le of lotEdges) {
      const x = crossing(seg, le);
      if (x) cuts.push(dist(a, x) / len);
      for (const v of le) {
        const n = nearestOnSegment(v, seg);
        if (n.distance <= TOUCH) cuts.push(dist(a, n.point) / len);
      }
    }
    cuts.sort((p, q) => p - q);
    let prev = 0;
    for (const t of cuts) {
      if ((t - prev) * len > TOUCH && locate(lerp(a, b, (t + prev) / 2), lot) === "outside") return false;
      prev = t;
    }
  }
  if (shape.radius > 0) {
    for (const seg of coreEdges(shape)) {
      for (const le of lotEdges) if (segmentLink(seg, le).distance < shape.radius - TOUCH) return false;
    }
  }
  return true;
}

/** A point well inside a polygon: a good spot for a label or a newly added item. */
export function interiorPoint(poly: readonly Pt[]): Pt | null {
  const b = bounds(poly);
  if (!b || poly.length < 3) return null;
  const es = edges(poly, true);
  let best: Pt | null = null;
  let bestD = -1;
  const steps = 24;
  for (let i = 1; i < steps; i++) {
    for (let j = 1; j < steps; j++) {
      const p = { x: b.minX + ((b.maxX - b.minX) * i) / steps, y: b.minY + ((b.maxY - b.minY) * j) / steps };
      if (locate(p, poly) !== "inside") continue;
      const d = Math.min(...es.map((e) => nearestOnSegment(p, e).distance));
      if (d > bestD) {
        bestD = d;
        best = p;
      }
    }
  }
  return best;
}
