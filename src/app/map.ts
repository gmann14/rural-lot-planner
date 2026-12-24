/** The map: panning, zooming, dragging things, drawing lines, and clicking points on the photo. */
import { uncertaintyBetween, type Accuracy } from "../lib/accuracy";
import { accuracyOf, itemShape, itemTags, kindOf, LOT_LINE, LOT_LINE_DOWNSLOPE, type Item } from "../lib/catalogue";
import type { Finding } from "../lib/check";
import { bounds, edges, lerp, signedArea, type Pt, type Shape } from "../lib/geometry";
import { groundToPhoto } from "../lib/photo";
import { photoPairs } from "../lib/project";
import { minMetres } from "../lib/rules";
import { formatBearing } from "../lib/survey";
import { formatLength, formatMeasured } from "../lib/units";
import { lacksAccuracy, reading, shortReading } from "../lib/words";
import { s, h } from "./dom";
import { drawItem, labelPoint, labelRoom, pathData, tidyTurn, uprightAngle } from "./draw";
import { change, endGesture, getDerived, getProject, isExisting, moveByHand, removeItem, show, view, type Layer } from "./store";
import { finishDrawing } from "./actions";

interface Camera { x: number; y: number; k: number }

/** In photo mode the map shows the photo's own pixels, so y runs down instead of up. */
const photoMode = (): boolean => view.tab === "photo" && getProject().photo !== null;

export function createMap(stage: HTMLElement): { render: () => void; fit: () => void } {
  const svg = s("svg", { id: "map", tabindex: "0", role: "group", "aria-label": "Lot map. Choose something in the list, then use the arrow keys to move it and the square brackets to turn it. With nothing chosen, the arrow keys move the map." });
  const bar = h("div", { id: "drawbar" });
  const zoom = h("div", { id: "zoom" },
    h("button", { type: "button", "aria-label": "Zoom in", onclick: () => zoomBy(1.35) }, "+"),
    h("button", { type: "button", "aria-label": "Zoom out", onclick: () => zoomBy(1 / 1.35) }, "−"),
    h("button", { type: "button", "aria-label": "Fit the whole lot", onclick: () => fit() }, "Fit"));
  stage.append(svg, zoom, bar);

  const cams: { ground: Camera; photo: Camera } = { ground: { x: 0, y: 0, k: 1 }, photo: { x: 0, y: 0, k: 1 } };
  const cam = (): Camera => (photoMode() ? cams.photo : cams.ground);
  const flip = (): number => (photoMode() ? 1 : -1);
  let size = { w: 1, h: 1 };

  const toScreen = (p: Pt): Pt => ({ x: size.w / 2 + (p.x - cam().x) * cam().k, y: size.h / 2 + flip() * (p.y - cam().y) * cam().k });
  const toWorld = (p: Pt): Pt => ({ x: cam().x + (p.x - size.w / 2) / cam().k, y: cam().y + (flip() * (p.y - size.h / 2)) / cam().k });
  const at = (e: { clientX: number; clientY: number }): Pt => {
    const r = svg.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  /** Takes up the stage's real size, keeping what was in view in view. */
  function measure(): void {
    const r = stage.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || (Math.abs(r.width - size.w) < 1 && Math.abs(r.height - size.h) < 1)) return;
    const f = Math.min(r.width / size.w, r.height / size.h);
    if (size.w > 1) for (const c of [cams.ground, cams.photo]) c.k *= f;
    size = { w: r.width, h: r.height };
  }

  function fit(): void {
    measure();
    const photo = getProject().photo;
    const p = photoMode() && photo ? [{ x: 0, y: 0 }, { x: photo.width, y: photo.height }] : getDerived().traverse.corners;
    const items = getDerived().items.filter((i) => i.form !== "path").flatMap((i) => itemShape(i).points);
    const b = bounds(p.length > 1 ? p : items) ?? { minX: 0, minY: 0, maxX: 100, maxY: 80 };
    const c = cam();
    c.x = (b.minX + b.maxX) / 2;
    c.y = (b.minY + b.maxY) / 2;
    // Room round the edge for the north arrow on the left and the scale bar along the bottom.
    const pad = photoMode() ? { left: 10, right: 10, top: 10, bottom: 10 } : { left: 44, right: 30, top: 34, bottom: size.w < 600 ? 72 : 56 };
    const w = Math.max(20, size.w - pad.left - pad.right), tall = Math.max(20, size.h - pad.top - pad.bottom);
    c.k = Math.max(1e-3, Math.min(w / Math.max(1, b.maxX - b.minX), tall / Math.max(1, b.maxY - b.minY)));
    c.x -= (pad.left - pad.right) / 2 / c.k;
    c.y += (flip() * (pad.bottom - pad.top)) / 2 / c.k;
    render();
  }

  function zoomBy(f: number, about: Pt = { x: size.w / 2, y: size.h / 2 }): void {
    const c = cam();
    const before = toWorld(about);
    c.k = Math.max(photoMode() ? 0.02 : 0.05, Math.min(photoMode() ? 20 : 400, c.k * f));
    const after = toWorld(about);
    c.x += before.x - after.x;
    c.y += before.y - after.y;
    render();
  }

  // ---- Pointer input

  type Drag =
    | { type: "pan"; last: Pt }
    | { type: "move"; id: string; start: Pt; from: Item }
    | { type: "turn"; id: string; centre: Pt }
    | { type: "vertex"; id: string; index: number };
  let drag: Drag | null = null;
  let moved = 0;
  const fingers = new Map<number, Pt>();
  let pinch: { d: number; mid: Pt } | null = null;

  svg.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    const p = at(e);
    fingers.set(e.pointerId, p);
    svg.setPointerCapture(e.pointerId);
    moved = 0;
    if (fingers.size === 2) {
      drag = null;
      pinch = measurePinch();
      return;
    }
    const target = e.target instanceof Element ? e.target : null;
    const handle = target?.closest("[data-handle]")?.getAttribute("data-handle");
    const id = target?.closest("[data-item]")?.getAttribute("data-item") ?? null;
    const sel = getDerived().items.find((i) => i.id === view.selected);
    if (view.drawing || photoMode()) drag = { type: "pan", last: p };
    else if (handle === "turn" && sel?.form === "rect") drag = { type: "turn", id: sel.id, centre: { x: sel.x, y: sel.y } };
    else if (handle && sel) drag = { type: "vertex", id: sel.id, index: Number(handle) };
    else if (id) {
      const item = getDerived().items.find((i) => i.id === id);
      // Things already on the ground move only once chosen, so a stray drag does not shift the stream.
      const free = item && (!isExisting(id) || view.selected === id);
      drag = free ? { type: "move", id, start: toWorld(p), from: item } : { type: "pan", last: p };
      if (view.selected !== id) show({ selected: id, tab: view.tab === "compare" || view.tab === "print" ? "layout" : view.tab });
    } else drag = { type: "pan", last: p };
  });

  svg.addEventListener("pointermove", (e) => {
    const p = at(e);
    const old = fingers.get(e.pointerId);
    if (!old) return;
    fingers.set(e.pointerId, p);
    moved += Math.hypot(p.x - old.x, p.y - old.y);
    if (pinch && fingers.size >= 2) {
      const now = measurePinch();
      if (now && pinch.d > 0) {
        cam().x -= (now.mid.x - pinch.mid.x) / cam().k;
        cam().y -= (flip() * (now.mid.y - pinch.mid.y)) / cam().k;
        zoomBy(now.d / pinch.d, now.mid);
      }
      pinch = now;
      return;
    }
    if (!drag || (moved < 4 && drag.type !== "pan")) return;
    if (drag.type === "pan") {
      cam().x -= (p.x - drag.last.x) / cam().k;
      cam().y -= (flip() * (p.y - drag.last.y)) / cam().k;
      drag.last = p;
      render();
      return;
    }
    const w = toWorld(p);
    if (drag.type === "move") {
      const { start, from } = drag;
      moveByHand(drag.id, () => shift(from, w.x - start.x, w.y - start.y), "drag");
    } else if (drag.type === "turn") {
      const deg = Math.round((Math.atan2(w.y - drag.centre.y, w.x - drag.centre.x) * 180) / Math.PI - 90);
      moveByHand(drag.id, (i) => (i.form === "rect" ? { ...i, rotation: tidyTurn(deg) } : i), "drag");
    } else {
      const { index } = drag;
      moveByHand(drag.id, (i) => (i.form === "path" || i.form === "area" ? { ...i, points: i.points.map((q, n) => (n === index ? round(w) : q)) } : i), "drag");
    }
  });

  const release = (e: PointerEvent): void => {
    const wasClick = fingers.size === 1 && moved < 5 && e.type === "pointerup";
    fingers.delete(e.pointerId);
    pinch = null;
    const was = drag;
    drag = null;
    endGesture();
    if (!wasClick || was?.type !== "pan") return;
    const w = toWorld(at(e));
    if (photoMode()) clickPhoto(w);
    else if (view.drawing) show({ drawing: { ...view.drawing, points: [...view.drawing.points, round(w)] } });
    else if (!(e.target instanceof Element && e.target.closest("[data-item]")) && view.selected && !hitItem(e)) show({ selected: null });
  };
  // With the pointer captured, the target is always the map, so look up what is under it.
  const hitItem = (e: PointerEvent): boolean => !!document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-item]");
  svg.addEventListener("pointerup", release);
  svg.addEventListener("pointercancel", release);

  function measurePinch(): { d: number; mid: Pt } | null {
    const [a, b] = [...fingers.values()];
    return a && b ? { d: Math.hypot(a.x - b.x, a.y - b.y), mid: lerp(a, b, 0.5) } : null;
  }

  svg.addEventListener("wheel", (e) => {
    e.preventDefault();
    zoomBy(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.012 : 0.004)), at(e));
  }, { passive: false });

  svg.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 5 : 0.5;
    const dir = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] } as Record<string, [number, number]>)[e.key];
    const id = view.selected;
    if (view.drawing) {
      if (e.key === "Enter") finishDrawing();
      else if (e.key === "Escape") show({ drawing: null });
      else return;
    } else if (dir && id && !photoMode()) moveByHand(id, (i) => shift(i, dir[0] * step, dir[1] * step), "nudge");
    else if (dir) {
      cam().x += (dir[0] * 40) / cam().k;
      cam().y += (-flip() * dir[1] * 40) / cam().k;
      render();
    } else if ((e.key === "[" || e.key === "]") && id) {
      const by = e.key === "[" ? 1 : -1;
      moveByHand(id, (i) => (i.form === "rect" ? { ...i, rotation: tidyTurn(i.rotation + by) } : i), "nudge");
    } else if ((e.key === "Delete" || e.key === "Backspace") && id) removeItem(id);
    else if (e.key === "Escape") show({ selected: null, aligning: null });
    else if (e.key === "+" || e.key === "=") zoomBy(1.35);
    else if (e.key === "-") zoomBy(1 / 1.35);
    else return;
    e.preventDefault();
  });

  function clickPhoto(p: Pt): void {
    const target = view.aligning;
    const { photo, calls } = getProject();
    if (target === null || !photo || p.x < 0 || p.y < 0 || p.x > photo.width || p.y > photo.height) return;
    if (typeof target === "object") {
      change((q) => (q.photo ? { ...q, photo: { ...q.photo, points: [...q.photo.points, { corner: null, ...target, pixel: p }] } } : q));
      show({ aligning: null });
      return;
    }
    const ground = getDerived().traverse.corners[target];
    if (!ground) return;
    const rest = photo.points.filter((q) => q.corner !== target);
    change((q) => (q.photo ? { ...q, photo: { ...q.photo, points: [...rest, { corner: target, name: "", ground, pixel: p }].sort((a, b) => (a.corner ?? 1e9) - (b.corner ?? 1e9)) } } : q));
    const next = calls.findIndex((_, i) => i !== target && !rest.some((q) => q.corner === i));
    show({ aligning: next >= 0 ? next : null });
  }

  // ---- Drawing

  function render(): void {
    measure();
    svg.setAttribute("viewBox", `0 0 ${size.w} ${size.h}`);
    svg.setAttribute("class", photoMode() ? (view.aligning === null ? "photo" : "photo picking") : view.drawing ? "picking" : "");
    svg.replaceChildren(...(photoMode() ? photoLayer() : groundLayers()));
    renderBar();
  }

  function groundLayers(): Node[] {
    const project = getProject();
    const { traverse, items, fit: photoFit, check } = getDerived();
    const { k } = cam();
    const out: Node[] = [];
    const hidden = (l: Layer): boolean => view.hidden.has(l);
    if (project.photo && photoFit && !hidden("Photo")) {
      const o = toScreen({ x: photoFit.e, y: photoFit.f });
      const { a, b } = photoFit;
      out.push(s("image", { href: project.photo.src, width: project.photo.width, height: project.photo.height, preserveAspectRatio: "none", transform: `matrix(${a * k} ${b * k} ${-b * k} ${a * k} ${o.x} ${o.y})` }));
    } else out.push(grid());

    const corners = traverse.corners;
    if (corners.length > 2) {
      const lotPath = pathData(corners, toScreen, true);
      out.push(s("path", { class: "beyond", "fill-rule": "evenodd", d: `M0 0H${size.w}V${size.h}H0Z${lotPath}` }));
      const sel = items.find((i) => i.id === view.selected);
      if (sel) out.push(...zones(sel, lotPath));
    }

    const status = new Map<string, Finding["status"]>();
    for (const f of check.findings) if (f.status !== "ok" && !lacksAccuracy(f) && !status.has(f.itemId)) status.set(f.itemId, f.status); // most serious first
    const depth: Record<string, number> = { wetland: 0, stream: 1, ditch: 1, driveway: 2, parking: 2, "septic-bed": 3, tree: 5, house: 6, outbuilding: 6 };
    const shown = items.filter((i) => !hidden(kindOf(i.kind)?.group ?? "Other")).sort((a, b) => (depth[a.kind] ?? 4) - (depth[b.kind] ?? 4));
    for (const item of shown) {
      const g = drawItem(item, toScreen, k, 1);
      g.setAttribute("data-item", item.id);
      const state = status.get(item.id);
      if (state) g.classList.add(state);
      if (item.id === view.selected) g.classList.add("selected");
      if (isExisting(item.id)) g.classList.add("existing");
      // A wider invisible band makes thin and small things easy to pick up with a finger.
      const shape = itemShape(item);
      const reach = shape.core === "polygon" ? 10 : Math.max(22, 2 * shape.radius * k);
      g.append(s("path", { class: "reach", d: pathData(shape.points.length === 1 ? [...shape.points, ...shape.points] : shape.points, toScreen, shape.core === "polygon"), "stroke-width": reach, fill: shape.core === "polygon" ? "transparent" : "none" }));
      out.push(g);
    }

    if (corners.length > 1) {
      out.push(s("path", { class: "lotline-halo", d: pathData(corners, toScreen, true) }), s("path", { class: "lotline", d: pathData(corners, toScreen, true) }));
      const turn = signedArea(corners) > 0 ? 1 : -1;
      edges(corners, true).forEach(([a, b], i) => {
        const p = toScreen(a), q = toScreen(b), len = Math.hypot(q.x - p.x, q.y - p.y);
        const call = project.calls[i];
        out.push(s("circle", { class: "corner", cx: p.x, cy: p.y, r: 4 }));
        if (!call || len < 130) return;
        const nx = ((q.y - p.y) / len) * -turn, ny = ((p.x - q.x) / len) * -turn;
        const m = { x: (p.x + q.x) / 2 + nx * 13, y: (p.y + q.y) / 2 + ny * 13 };
        const text = `${len > 230 ? `${formatBearing(call.bearing)}, ` : ""}${formatLength(call.distance, project.units)}`;
        out.push(s("text", { class: "call", transform: `translate(${m.x} ${m.y}) rotate(${uprightAngle(p, q)})`, dy: "0.35em" }, text));
      });
    }

    // Labels: short distances first, then names, then distances that pass. Each tries a few spots and
    // the less important ones are left out rather than printed on top of another.
    const room = labelRoom(7.2, 17);
    const place = (text: string, spots: readonly Pt[], cls: string, anchor: "middle" | "start", must: boolean): void => {
      const p = room(text, spots, anchor, must);
      if (p) labels.push(s("text", { class: cls, x: p.x, y: p.y, dy: "0.35em", "text-anchor": anchor }, text));
    };
    const labels: Node[] = [];
    const later: (() => void)[] = [];
    for (const f of check.findings) {
      const r = reading(f);
      if (!r) continue;
      const mine = view.selected !== null && (f.itemId === view.selected || f.otherId === view.selected);
      const short = f.status === "fail" || f.status === "warn";
      const open = short || (f.status === "undecided" && !lacksAccuracy(f));
      if (!open && !mine) continue;
      const a = toScreen(r.link.from), b = toScreen(r.link.to);
      const line = `M${a.x} ${a.y}L${b.x} ${b.y}`;
      out.push(s("path", { class: "measure-halo", d: line }), s("path", { class: `measure ${f.status}`, d: line }));
      const put = (): void => place(open ? shortReading(f, project.units) : formatMeasured(r.link.distance, project.units), [0.5, 0.35, 0.65, 0.2, 0.8].map((t) => lerp(a, b, t)), `reading ${f.status}`, "middle", open && mine);
      if (open) put();
      else if (Math.hypot(a.x - b.x, a.y - b.y) > 46) later.push(put);
    }
    const rank = (i: Item): number => (i.id === view.selected ? 0 : i.kind === "house" ? 1 : ["outbuilding", "septic-bed"].includes(i.kind) ? 2 : 3);
    for (const item of [...shown].sort((a, b) => rank(a) - rank(b))) {
      const p = labelPoint(item);
      if (!p || ((item.kind === "effluent-pipe" || item.kind === "water-line") && item.id !== view.selected) || (k < 2.2 && rank(item) > 2)) continue;
      const q = toScreen(p);
      if (item.form === "point" || item.kind === "septic-tank") {
        const w = item.name.length * 7.2 + 14;
        place(item.name, [[10, -9], [10, 11], [-w, -9], [-w, 11]].map(([x, y]) => ({ x: q.x + (x ?? 0), y: q.y + (y ?? 0) })), "name", "start", item.id === view.selected);
      } else place(item.name, [0, -20, 20, -34, 34].map((dy) => ({ x: q.x, y: q.y + dy })), "name", "middle", item.id === view.selected);
    }
    for (const put of later) put();
    out.push(...labels);

    const sel = shown.find((i) => i.id === view.selected);
    if (sel) out.push(...handles(sel));
    if (view.drawing) {
      out.push(s("path", { class: "sketch", d: pathData(view.drawing.points, toScreen, kindOf(view.drawing.kind)?.form === "area") }));
      for (const p of view.drawing.points) {
        const q = toScreen(p);
        out.push(s("circle", { class: "handle", cx: q.x, cy: q.y, r: 5 }));
      }
    }
    out.push(...furniture());
    return out;
  }

  /**
   * Shades the ground the chosen thing has to stay out of, for each rule that applies to it. Red is
   * too close whatever the error. Around it, violet is where the answer depends on the error.
   */
  function zones(item: Item, lotPath: string): Node[] {
    const { lot, items, errors } = getDerived();
    const { k } = cam();
    const tags = itemTags(item);
    const unsure = s("g", { class: "unsure" }), red = s("g");
    const band = (shape: Shape, min: number, other: Accuracy): void => {
      const error = uncertaintyBetween(accuracyOf(item), other, errors).metres;
      const pts = shape.points.length === 1 ? [...shape.points, ...shape.points] : shape.points;
      const draw = (g: SVGGElement, reach: number): void => g.append(s("path", { d: pathData(pts, toScreen, shape.core === "polygon"), "stroke-width": 2 * (shape.radius + reach) * k, class: shape.core === "polygon" ? "solid" : "" }));
      draw(unsure, min + (error ?? 0));
      if (error !== null && min > error) draw(red, min - error);
    };
    for (const rule of getProject().packs.flatMap((p) => p.rules)) {
      if (!rule.appliesTo.some((t) => tags.has(t))) continue;
      edges(lot.corners, true).forEach((points, i) => {
        if (rule.measuredFrom.includes(LOT_LINE) || (rule.measuredFrom.includes(LOT_LINE_DOWNSLOPE) && lot.sides[i]?.downslope)) band({ core: "line", points, radius: 0 }, minMetres(rule), lot.accuracy);
      });
      for (const other of items) {
        if (other.id === item.id) continue;
        const t = itemTags(other);
        if (rule.measuredFrom.some((m) => t.has(m))) band(itemShape(other), minMetres(rule), accuracyOf(other));
      }
    }
    if (!unsure.childNodes.length) return [];
    return [s("clipPath", { id: "in-lot" }, s("path", { d: lotPath })), s("g", { class: "zones", "clip-path": "url(#in-lot)" }, unsure, red)];
  }

  function handles(item: Item): Node[] {
    const { k } = cam();
    if (item.form === "rect") {
      const a = (item.rotation * Math.PI) / 180;
      const reach = item.depth / 2 + 26 / k;
      const top = toScreen({ x: item.x - (Math.sin(a) * item.depth) / 2, y: item.y + (Math.cos(a) * item.depth) / 2 });
      const p = toScreen({ x: item.x - Math.sin(a) * reach, y: item.y + Math.cos(a) * reach });
      return [s("path", { class: "stem", d: `M${top.x} ${top.y}L${p.x} ${p.y}` }), s("circle", { class: "handle", "data-handle": "turn", cx: p.x, cy: p.y, r: 8 }, s("title", {}, "Drag to turn"))];
    }
    if (item.form === "point") return [];
    return item.points.map((v, i) => {
      const p = toScreen(v);
      return s("circle", { class: "handle", "data-handle": i, cx: p.x, cy: p.y, r: 7 }, s("title", {}, `Drag to move point ${i + 1}`));
    });
  }

  function grid(): Node {
    const { k } = cam();
    const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find((m) => m * k > 34) ?? 5000;
    const a = toWorld({ x: 0, y: size.h }), b = toWorld({ x: size.w, y: 0 });
    let d = "";
    for (let x = Math.ceil(a.x / step) * step; x < b.x; x += step) d += `M${toScreen({ x, y: 0 }).x} 0V${size.h}`;
    for (let y = Math.ceil(a.y / step) * step; y < b.y; y += step) d += `M0 ${toScreen({ x: 0, y }).y}H${size.w}`;
    return s("g", {}, s("rect", { class: "ground", width: size.w, height: size.h }), s("path", { class: "grid", d }));
  }

  function furniture(): Node[] {
    const { k } = cam();
    const { units } = getProject();
    const per = units === "ft" ? 0.3048 : 1;
    const len = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000].filter((m) => m * per * k <= 130).at(-1) ?? 1;
    const w = len * per * k, y = size.h - 18;
    return [
      s("g", { class: "scalebar", transform: `translate(14 ${y})` }, s("path", { class: "halo", d: `M0 -6V0H${w}V-6` }), s("path", { d: `M0 -6V0H${w}V-6` }), s("text", { x: w / 2, y: -7 }, `${len} ${units}`)),
      s("g", { class: "north", transform: "translate(26 40)" }, s("path", { d: "M0 -22L8 6L0 0L-8 6Z" }), s("text", { y: 20 }, "N")),
    ];
  }

  function photoLayer(): Node[] {
    const { photo } = getProject();
    const { fit: photoFit, traverse } = getDerived();
    if (!photo) return [];
    const { k } = cam();
    const o = toScreen({ x: 0, y: 0 });
    const out: Node[] = [
      s("rect", { class: "ground", width: size.w, height: size.h }),
      s("image", { href: photo.src, width: photo.width, height: photo.height, preserveAspectRatio: "none", transform: `matrix(${k} 0 0 ${k} ${o.x} ${o.y})` }),
    ];
    if (photoFit && traverse.corners.length > 1) {
      const d = pathData(traverse.corners.map((c) => groundToPhoto(photoFit, c)), toScreen, true);
      out.push(s("path", { class: "lotline-halo", d }), s("path", { class: "lotline", d }));
    }
    photoPairs(photo, traverse.corners).forEach((q) => {
      const p = toScreen(q.pixel);
      out.push(s("path", { class: "pick-halo", d: `M${p.x - 11} ${p.y}H${p.x + 11}M${p.x} ${p.y - 11}V${p.y + 11}` }), s("path", { class: "pick", d: `M${p.x - 11} ${p.y}H${p.x + 11}M${p.x} ${p.y - 11}V${p.y + 11}` }));
      out.push(s("text", { class: "name", x: p.x + 12, y: p.y - 10, "text-anchor": "start" }, q.name));
    });
    return out;
  }

  function renderBar(): void {
    const d = view.drawing;
    if (d) {
      const kind = kindOf(d.kind);
      const least = kind?.form === "area" ? 3 : 2;
      bar.replaceChildren(
        h("span", {}, `${kind?.name ?? "Line"}: click each point. ${d.points.length} so far.`),
        h("button", { type: "button", disabled: d.points.length === 0, onclick: () => show({ drawing: { ...d, points: d.points.slice(0, -1) } }) }, "Undo point"),
        h("button", { type: "button", class: "primary", disabled: d.points.length < least, onclick: finishDrawing }, "Finish"),
        h("button", { type: "button", onclick: () => show({ drawing: null }) }, "Cancel"));
    } else if (photoMode() && view.aligning !== null) {
      bar.replaceChildren(
        h("span", {}, typeof view.aligning === "object" ? `Click ${view.aligning.name || "the known point"} on the photo.` : `Click corner ${view.aligning + 1} on the photo.`),
        h("button", { type: "button", onclick: () => show({ aligning: null }) }, "Stop"));
    } else bar.replaceChildren();
  }

  new ResizeObserver(() => {
    const first = size.w === 1;
    if (first) fit();
    else render();
  }).observe(stage);
  return { render, fit };
}

/** Places are kept to the centimetre: finer than anyone can stake out, and easy to read. */
const round = (p: Pt): Pt => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 });

function shift(i: Item, dx: number, dy: number): Item {
  const move = (p: Pt): Pt => round({ x: p.x + dx, y: p.y + dy });
  return i.form === "path" || i.form === "area" ? { ...i, points: i.points.map(move) } : { ...i, ...move(i) };
}
