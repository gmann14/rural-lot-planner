/** Drawing shared by the map, the comparison thumbnails and the printed sheet. */
import { crownShape, itemShape, kindOf, type Item } from "../lib/catalogue";
import { interiorPoint, lerp, type Pt } from "../lib/geometry";
import { s } from "./dom";

export type Project2D = (p: Pt) => Pt;

export const pathData = (points: readonly Pt[], to: Project2D, closed = false): string => {
  const d = points.map((p, i) => {
    const q = to(p);
    return `${i ? "L" : "M"}${q.x.toFixed(3)} ${q.y.toFixed(3)}`;
  }).join("");
  return closed && d ? `${d}Z` : d;
};

/** An item as SVG. `k` is drawing units per metre and `px` is one thin-line width in drawing units. */
export function drawItem(item: Item, to: Project2D, k: number, px: number): SVGGElement {
  const shape = itemShape(item);
  const g = s("g", { class: `thing ${item.kind} ${kindOf(item.kind)?.group ?? ""}` });
  const first = shape.points[0];
  if (!first) return g;
  if (item.form === "path") {
    const d = pathData(item.points, to);
    const width = Math.max(item.width * k, item.width < 0.5 ? 1.8 * px : px);
    g.append(s("path", { class: "band", d, "stroke-width": width, fill: "none" }));
  } else if (item.form === "point") {
    const c = to(first);
    const crown = crownShape(item);
    if (crown) {
      g.append(s("circle", { class: "crown", cx: c.x, cy: c.y, r: crown.radius * k, "stroke-width": px }));
      g.append(s("circle", { class: "trunk", cx: c.x, cy: c.y, r: Math.max(shape.radius * k, 1.6 * px) }));
    } else {
      // Wells are small, so they get a symbol of a fixed size with the true size inside it.
      const r = Math.max(shape.radius * k, 5.5 * px);
      g.append(s("circle", { class: "symbol", cx: c.x, cy: c.y, r, "stroke-width": 1.6 * px }));
      g.append(s("path", { class: "symbol-cross", d: `M${c.x - r} ${c.y}H${c.x + r}M${c.x} ${c.y - r}V${c.y + r}`, "stroke-width": px }));
    }
  } else {
    g.append(s("path", { class: "body", d: pathData(shape.points, to, true), "stroke-width": 1.5 * px }));
    const [a, b, c, d] = shape.points;
    if (item.kind === "septic-bed" && a && b && c && d) {
      for (const t of [0.2, 0.4, 0.6, 0.8]) g.append(s("path", { class: "pipes", d: pathData([lerp(lerp(a, d, t), lerp(b, c, t), 0.05), lerp(lerp(a, d, t), lerp(b, c, t), 0.95)], to), "stroke-width": px }));
    }
    if (item.kind === "house" && a && b && c && d) {
      const m = lerp(a, d, 0.5), n = lerp(b, c, 0.5);
      g.append(s("path", { class: "ridge", d: pathData([m, n], to), "stroke-width": px }));
    }
  }
  return g;
}

/** Where an item's name goes. */
export function labelPoint(item: Item): Pt | null {
  if (item.form === "rect" || item.form === "point") return { x: item.x, y: item.y };
  if (item.form === "area") return interiorPoint(item.points);
  let length = 0;
  const legs = item.points.slice(1).map((b, i) => {
    const a = item.points[i] ?? b;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    length += d;
    return { a, b, d };
  });
  let left = length / 2;
  for (const { a, b, d } of legs) {
    if (left <= d) return d > 0 ? lerp(a, b, left / d) : a;
    left -= d;
  }
  return item.points[0] ?? null;
}

/** Angle for text along a line, turned if needed so that it is never upside down. */
export function uprightAngle(a: Pt, b: Pt): number {
  const deg = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  return deg > 90 ? deg - 180 : deg <= -90 ? deg + 180 : deg;
}

/** A turn kept between 0 and 360, without the noise that adding decimals leaves. */
export const tidyTurn = (degrees: number): number => Number((((degrees % 360) + 360) % 360).toFixed(3)) % 360;

/**
 * Hands out room for labels, first come first served. Each label offers a few spots and gets the
 * first one that covers no other label, or none.
 */
export function labelRoom(charWidth: number, height: number): (text: string, spots: readonly Pt[], anchor: "middle" | "start", must: boolean) => Pt | null {
  const taken: { x: number; y: number; w: number }[] = [];
  return (text, spots, anchor, must) => {
    const w = (text.length + 0.8) * charWidth;
    const box = (p: Pt): { x: number; y: number; w: number } => ({ x: anchor === "middle" ? p.x - w / 2 : p.x, y: p.y, w });
    const free = spots.find((p) => {
      const q = box(p);
      return !taken.some((r) => q.x < r.x + r.w && r.x < q.x + q.w && Math.abs(q.y - r.y) < height);
    }) ?? (must ? spots[0] : undefined);
    if (!free) return null;
    taken.push(box(free));
    return free;
  };
}
