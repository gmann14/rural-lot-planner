/** The printed sheet: the plan at a true scale, then the list of checks with their sources. */
import { edges, lerp, signedArea, type Pt } from "../lib/geometry";
import { currentLayout } from "../lib/project";
import { layOutSheet, PAPERS, PAGE_MARGIN, type Sheet } from "../lib/sheet";
import { formatBearing } from "../lib/survey";
import { formatArea, formatLength, formatMeasured, formatMinimum } from "../lib/units";
import { byId, h, s } from "./dom";
import { drawItem, labelPoint, labelRoom, pathData, uprightAngle } from "./draw";
import { getDerived, getProject, view } from "./store";

/** Line width of the lot boundary in millimetres. The print test relies on it. */
export const BOUNDARY_WIDTH = 0.5;

export function buildPlanSheet(sheet: Sheet): SVGSVGElement {
  const p = getProject();
  const { traverse, items, fit, check } = getDerived();
  const { paper, frame, toPaper, scale } = sheet;
  const k = 1000 / scale;
  const clip = `sheet-${Math.random().toString(36).slice(2)}`;
  const text = (x: number, y: number, size: number, t: string, props: Record<string, unknown> = {}): SVGTextElement => s("text", { x, y, "font-size": size, ...props }, t);
  const svg = s("svg", { class: "sheet", viewBox: `0 0 ${paper.width} ${paper.height}`, width: `${paper.width}mm`, height: `${paper.height}mm` });
  const plan = s("g", { "clip-path": `url(#${clip})` });
  svg.append(s("clipPath", { id: clip }, s("rect", { x: frame.x, y: frame.y, width: frame.width, height: frame.height })), plan);

  if (view.printPhoto && p.photo && fit) {
    const o = toPaper({ x: fit.e, y: fit.f });
    plan.append(s("image", { href: p.photo.src, width: p.photo.width, height: p.photo.height, preserveAspectRatio: "none", opacity: 0.55, transform: `matrix(${fit.a * k} ${fit.b * k} ${-fit.b * k} ${fit.a * k} ${o.x} ${o.y})` }));
  }
  for (const item of items) plan.append(drawItem(item, toPaper, k, 0.22));

  const labels: SVGTextElement[] = [];
  const corners = traverse.corners;
  plan.append(s("path", { class: "boundary", d: pathData(corners, toPaper, true), "stroke-width": BOUNDARY_WIDTH }));
  const turn = signedArea(corners) > 0 ? 1 : -1;
  edges(corners, true).forEach(([a, b], i) => {
    const call = p.calls[i], q = toPaper(a), r = toPaper(b), len = Math.hypot(r.x - q.x, r.y - q.y);
    plan.append(s("circle", { class: "corner", cx: q.x, cy: q.y, r: 0.8, "stroke-width": 0.25 }));
    if (!call || len < 16) return;
    const m = lerp(q, r, 0.5), off = 2.8;
    const x = m.x - ((r.y - q.y) / len) * turn * off, y = m.y - ((q.x - r.x) / len) * turn * off;
    const words = `${len > 48 ? `${formatBearing(call.bearing)}, ` : ""}${formatLength(call.distance, p.units)}`;
    plan.append(text(0, 0, 2.7, words, { transform: `translate(${x} ${y}) rotate(${uprightAngle(q, r)})`, dy: "0.35em", "text-anchor": "middle" }));
  });

  const room = labelRoom(1.45, 3);
  for (const f of check.findings) {
    if (f.type !== "rule" || (f.status !== "fail" && f.status !== "warn")) continue;
    const a = toPaper(f.link.from), b = toPaper(f.link.to), words = formatMeasured(f.link.distance, p.units);
    plan.append(s("path", { class: "short", d: `M${a.x} ${a.y}L${b.x} ${b.y}`, "stroke-width": 0.35 }));
    const m = room(words, [0.5, 0.35, 0.65, 0.2, 0.8, 0.95].map((t) => lerp(a, b, t)), "middle", true);
    if (m) labels.push(text(m.x, m.y, 2.5, words, { class: "halo short-text", dy: "0.35em", "text-anchor": "middle" }));
  }
  for (const item of items) {
    if (["effluent-pipe", "water-line"].includes(item.kind)) continue;
    let at = labelPoint(item);
    const onPaper = (q: Pt): boolean => { const c = toPaper(q); return c.x > frame.x + 8 && c.x < frame.x + frame.width - 8 && c.y > frame.y + 8 && c.y < frame.y + frame.height - 8; };
    // A stream or road can run well past the lot, so its name goes where it is still on the paper.
    if (at && item.form === "path" && !onPaper(at)) {
      const inside = item.points.filter(onPaper);
      at = inside[Math.floor(inside.length / 2)] ?? at;
    }
    if (!at) continue;
    const c = toPaper(at), w = (item.name.length + 0.8) * 1.45;
    const beside = item.form === "point" || item.form === "path" || item.kind === "septic-tank";
    const spots = beside
      ? [[2, -2], [2, 2.4], [-w - 2, -2], [-w - 2, 2.4]].map(([x, y]) => ({ x: c.x + (x ?? 0), y: c.y + (y ?? 0) }))
      : [0, -4, 4, -7, 7].map((dy) => ({ x: c.x, y: c.y + dy }));
    const q = room(item.name, spots, beside ? "start" : "middle", true);
    if (q) labels.push(text(q.x, q.y, 2.6, item.name, { class: "halo", dy: "0.35em", "text-anchor": beside ? "start" : "middle" }));
  }
  plan.append(...labels);

  // Frame, north arrow and scale bar.
  svg.append(s("rect", { class: "frame", x: frame.x, y: frame.y, width: frame.width, height: frame.height, "stroke-width": 0.25 }));
  const nx = frame.x + frame.width - 9, ny = frame.y + 13;
  svg.append(s("path", { class: "north", d: `M${nx} ${ny - 9}L${nx + 3} ${ny + 2}L${nx} ${ny}L${nx - 3} ${ny + 2}Z` }), text(nx, ny + 6, 3.4, "N", { "text-anchor": "middle" }));

  const base = frame.y + frame.height, left = PAGE_MARGIN, right = paper.width - PAGE_MARGIN;
  const barLength = sheet.bar * k, bx = right - 58, by = base + 13;
  const half = (n: number, fill: string): SVGRectElement => s("rect", { class: "bar", x: bx + (n * barLength) / 2, y: by, width: barLength / 2, height: 1.6, fill, stroke: "#000", "stroke-width": 0.2 });
  svg.append(half(0, "#000"), half(1, "#fff"),
    text(bx, by - 1.2, 2.6, "0"), text(bx + barLength, by - 1.2, 2.6, `${sheet.bar} m`, { "text-anchor": "middle" }),
    text(bx, base + 6.5, 4.2, `Scale 1:${scale}`, { "font-weight": 700 }),
    text(bx, by + 5, 2.4, `This bar is ${Number(barLength.toFixed(1))} mm long when printed at 100%.`));
  const t = traverse;
  svg.append(
    text(left, base + 6.5, 4.6, p.name, { "font-weight": 700 }),
    text(left, base + 11.8, 3.4, currentLayout(p)?.name ?? ""),
    text(left, base + 16.4, 2.6, `Lot area ${formatArea(t.area, p.units)}. Survey calls close to ${(t.closure.distance * 1000).toFixed(0)} mm.`),
    text(left, base + 20.4, 2.6, `${check.fails} failed and ${check.warns} warned of ${check.findings.length} checks. Printed ${new Date().toISOString().slice(0, 10)}.`),
    text(left, base + 24.4, 2.6, "Planning sketch only. Not a survey, a septic design or a permit approval.", { "font-weight": 700 }));
  return svg;
}

function buildCheckList(): HTMLElement {
  const p = getProject();
  const { check } = getDerived();
  const word = { fail: "Fail", warn: "Warning", close: "Close", ok: "Pass" };
  const rules = check.findings.filter((f) => f.type === "rule");
  const clashes = check.findings.filter((f) => f.type !== "rule");
  return h("section", { class: "check-list" }, h("h1", {}, `Checks for ${currentLayout(p)?.name ?? p.name}`),
    clashes.length ? h("ul", {}, ...clashes.map((f) => h("li", {}, `${word[f.status]}: ${f.itemName} ${f.verb} ${f.otherName}.`))) : null,
    h("table", {}, h("thead", {}, h("tr", {}, ...["Result", "From", "To", "Measured", "Minimum", "Source"].map((x) => h("th", {}, x)))),
      h("tbody", {}, ...rules.map((f) => (f.type === "rule" ? h("tr", {}, h("td", {}, word[f.status]), h("td", {}, f.itemName), h("td", {}, f.otherName), h("td", {}, formatMeasured(f.link.distance, p.units)), h("td", {}, formatMinimum(f.rule.minDistance, p.units)),
        h("td", {}, `${f.rule.source.basis === "legal-minimum" ? "Legal minimum" : "Working figure"}: ${[f.rule.source.document, f.rule.source.section, f.rule.source.date].filter(Boolean).join(", ")}`)) : null)))),
    h("p", {}, "Distances are measured on the plan, edge to edge. They are only as good as the survey calls, the photo and the positions entered."));
}

/** Rebuilt just before printing, whether from the button or the browser's own print command. */
export function preparePrint(): void {
  const paper = PAPERS.find((q) => q.id === view.paper) ?? PAPERS[0];
  const sheet = paper ? layOutSheet(getDerived().traverse.corners, paper, view.scale ?? undefined) : null;
  const root = byId("print");
  if (!paper || !sheet) {
    root.replaceChildren(h("p", {}, "Enter the lot before you print it."));
    return;
  }
  let style = document.getElementById("page-size");
  if (!style) {
    style = h("style", { id: "page-size" });
    document.head.append(style);
  }
  style.textContent = `@page { size: ${paper.width}mm ${paper.height}mm; margin: 0; }`;
  root.replaceChildren(h("div", { class: "plan-page" }, buildPlanSheet(sheet)), buildCheckList());
}
