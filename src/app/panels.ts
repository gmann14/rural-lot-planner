/** The controls beside the map. Each tab is rebuilt from the project after every change. */
import { accuracyParts, PLANNED, UNKNOWN, type Accuracy, type PlacedBy } from "../lib/accuracy";
import { accuracyOf, KINDS, kindOf, LOT_TAG_NAMES, TAG_NAMES, type Group, type Item } from "../lib/catalogue";
import { compareLayouts, type CheckResult, type Finding } from "../lib/check";
import { demoProject } from "../lib/demo";
import { bounds, type Pt } from "../lib/geometry";
import { currentLayout, emptyProject, type LotCall, type Project } from "../lib/project";
import { parseRulePack, ruleTitle, tagName, type Rule, type RulePack } from "../lib/rules";
import { layOutSheet, PAPERS, scaleName, SCALES } from "../lib/sheet";
import { formatBearing, parseBearing, parseCalls } from "../lib/survey";
import { formatArea, formatError, formatLength, formatMeasured, formatMinimum, formatSmallArea, formatWhole, fromUnits, toUnits } from "../lib/units";
import { closureText, errorText, findingText, lacksAccuracy, resultWord, settleText, sourceText, summarise, tally } from "../lib/words";
import { addKind, download, duplicateItem, fileName, openPhoto, openProjectFile } from "./actions";
import { h, s } from "./dom";
import { drawItem, pathData, tidyTurn } from "./draw";
import { buildPlanSheet } from "./print";
import { canRedo, canUndo, change, changeItem, getDerived, getProject, isExisting, LAYERS, mapItems, newId, redo, removeItem, say, show, undo, view, type Tab } from "./store";
import { demoPack, SHIPPED_PACKS } from "./packs";

type Node_ = HTMLElement | null;

export const TABS: readonly (readonly [Tab, string])[] = [["layout", "Layout"], ["compare", "Compare"], ["lot", "Lot"], ["photo", "Photo"], ["rules", "Rules"], ["print", "Print and files"]];

export function renderPanel(): Node_[] {
  switch (view.tab) {
    case "layout": return layoutTab();
    case "compare": return compareTab();
    case "lot": return lotTab();
    case "photo": return photoTab();
    case "rules": return rulesTab();
    case "print": return printTab();
  }
}

export function renderTop(): HTMLElement[] {
  const p = getProject();
  return [
    h("div", { class: "brand" }, h("h1", {}, "Rural Lot Planner"),
      h("span", { class: "tools" },
        h("button", { id: "undo", type: "button", disabled: !canUndo(), onclick: undo }, "Undo"),
        h("button", { id: "redo", type: "button", disabled: !canRedo(), onclick: redo }, "Redo"))),
    h("label", { class: "project" }, h("span", { class: "offscreen" }, "Project name"),
      h("input", { id: "project-name", value: p.name, maxlength: 120, onchange: (e: Event) => rename(valueOf(e)) })),
    ...(view.message ? [h("p", { class: view.message.bad ? "message bad" : "message" }, view.message.text, h("button", { id: "dismiss", type: "button", onclick: () => show({ message: null }) }, "Dismiss"))] : []),
  ];
}
const rename = (name: string): void => change((p) => ({ ...p, name: name.trim() || p.name }));

// ---- Small helpers

const valueOf = (e: Event): string => (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement ? e.target.value : "");
const checkedOf = (e: Event): boolean => e.target instanceof HTMLInputElement && e.target.checked;
const units = () => getProject().units;
const button = (id: string, text: string, onclick: () => void, props: Record<string, unknown> = {}): HTMLButtonElement => h("button", { id, type: "button", onclick, ...props }, text);
const lines = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** A length field, shown and typed in the units in use and kept in metres. */
function lengthField(id: string, label: string, metres: number, set: (m: number) => void, min = -1e6): HTMLElement {
  return numberField(id, `${label} (${units()})`, Number(toUnits(metres, units()).toFixed(2)), (v) => set(fromUnits(v, units())), toUnits(min, units()));
}
function numberField(id: string, label: string, value: number, set: (v: number) => void, min = -1e6, step = "any"): HTMLElement {
  return h("label", { class: "field" }, h("span", {}, label),
    h("input", {
      id, type: "number", inputmode: "decimal", step, value,
      onchange: (e: Event) => {
        const v = Number(valueOf(e));
        if (valueOf(e).trim() === "" || !Number.isFinite(v) || v < min || Math.abs(v) > 1e6) {
          say(`${label} needs a number${min > -1e6 ? ` of ${Number(min.toFixed(2))} or more` : ""}. The old value is kept.`, true);
        } else set(v);
      },
    }));
}

function fileButton(id: string, text: string, accept: string, open: (f: File) => void, primary = false): HTMLElement {
  const input = h("input", {
    id: `${id}-file`, type: "file", accept, class: "offscreen", tabindex: "-1", "aria-hidden": "true",
    onchange: () => { const f = input.files?.[0]; if (f) open(f); },
  });
  return h("span", {}, h("button", { id, type: "button", class: primary ? "primary" : "", onclick: () => input.click() }, text), input);
}

// ---- Findings

const MARK = { fail: "✕", warn: "!", undecided: "?", ok: "✓" } as const;

function sourceLine(r: Rule, full = false): HTMLElement {
  const legal = r.source.basis === "legal-minimum", where = sourceText(r);
  return h("p", { class: "source" }, h("b", { class: legal ? "legal" : "working" }, legal ? "Legal minimum" : "Working figure"), " ",
    r.source.url ? h("a", { href: r.source.url, target: "_blank", rel: "noopener noreferrer" }, where) : where,
    full && r.source.checkedOn ? `. Last checked ${r.source.checkedOn}.` : null);
}

const projectLink = (path: string, words: string): HTMLElement => h("a", { href: `${__REPOSITORY__}${path}`, target: "_blank", rel: "noopener noreferrer" }, words);

/** Keeps a number and its unit on one line. */
const together = (text: string): string => text.replace(/(\d) (m|ft|in)\b/g, "$1\u00a0$2");

function finding(f: Finding, i: number): HTMLElement {
  const u = units(), settle = settleText(f, u);
  return h("li", { class: `finding ${f.status}` },
    h("span", { class: "mark", "aria-hidden": "true" }, MARK[f.status]),
    h("div", {},
      h("button", { id: `finding-${i}`, type: "button", class: "plain", onclick: () => show({ selected: f.itemId }) }, h("span", { class: "offscreen" }, `${resultWord(f)}: `), together(findingText(f, u))),
      settle ? h("p", { class: "settle" }, together(settle)) : null,
      f.status === "undecided" ? h("p", { class: "source" }, together(errorText(f, u))) : null,
      f.type === "rule" ? sourceLine(f.rule) : null,
      f.type === "rule" && f.rule.note && f.status !== "ok" ? h("p", { class: "source" }, f.rule.note) : null));
}

/** The three results side by side, each with its own count. */
function verdict(c: CheckResult): HTMLElement {
  const clashes = c.clashes ? h("p", { class: `clashes ${c.findings.some((f) => f.type !== "rule" && f.status === "fail") ? "fail" : "warn"}` }, lines(c.clashes, "clash", "clashes")) : null;
  if (!c.rules) {
    return h("div", { class: "verdict none" }, clashes, c.undecided ? h("p", { class: "clashes unsure" }, `${c.undecided} too close to call`) : null, h("p", {}, h("strong", {}, "No rules are being checked.")),
      h("p", {}, "Drawing and measuring still work, and so do warnings about things that overlap or cross the lot line."), button("go-rules", "Choose rules", () => show({ tab: "rules" })));
  }
  if (!c.findings.length) return h("div", { class: "verdict none" }, h("p", {}, h("strong", {}, "Nothing to check yet")));
  return h("div", { class: "verdict" }, clashes, h("ul", { class: "tally", "aria-label": "Results" }, ...tally(c).map((t) => h("li", { class: t.n ? t.status : "zero" }, h("strong", {}, String(t.n)), ` ${t.text}`))));
}

// ---- Accuracy

const HOW: readonly (readonly [PlacedBy, string])[] = [["planned", "Planned, not there yet"], ["survey", "From the survey"], ["photo", "Traced on the photo"], ["typed", "Measured or typed in"], ["unknown", "Not known"]];

/** Asks how a position was found and how far out it could be. */
function accuracyFields(id: string, label: string, a: Accuracy, choices: readonly PlacedBy[], set: (a: Accuracy) => void): HTMLElement {
  const own = a.placed !== "unknown" && a.placed !== "planned";
  return h("div", { class: "fields sure" },
    h("label", { class: "field" }, h("span", {}, label), h("select", {
      id: `${id}-how`, value: a.placed,
      onchange: (e: Event) => { const placed = choices.find((c) => c === valueOf(e)) ?? "unknown"; set(placed === "planned" ? PLANNED : placed === "unknown" ? UNKNOWN : { placed, metres: null }); },
    }, ...HOW.filter(([k]) => choices.includes(k)).map(([k, name]) => h("option", { value: k }, name)))),
    own ? h("label", { class: "field" }, h("span", {}, `${a.placed === "photo" ? "Tracing good to" : "Good to"} (${units()})`), h("input", {
      id: `${id}-metres`, type: "number", inputmode: "decimal", step: "any", min: "0", placeholder: "unknown", value: a.metres === null ? "" : Number(toUnits(a.metres, units()).toFixed(2)),
      onchange: (e: Event) => {
        const t = valueOf(e).trim(), v = fromUnits(Number(t), units());
        if (t && !(v >= 0 && v <= 1000)) say("The accuracy needs a number of zero or more, or nothing if it is not known.", true);
        else set({ ...a, metres: t ? v : null });
      },
    })) : null);
}

function itemAccuracy(i: Item): HTMLElement {
  const a = accuracyOf(i), { errors } = getDerived(), u = units();
  const total = accuracyParts(a, errors).metres;
  const hint = a.placed === "planned" ? `It goes where you draw it, set out on site to within ${formatError(errors.setOut, u)}. Change that on the Lot tab.`
    : a.placed === "photo" && errors.photoFit === null ? "The photo's fit has not been tested, so this is unknown. Mark at least three points on the Photo tab."
      : total === null ? "Until this is known, checks against it are too close to call."
        : a.placed === "photo" ? `With the photo's worst miss of ${formatError(errors.photoFit, u)} added, it is good to ${formatError(total, u)}.` : null;
  return h("div", {}, accuracyFields("sel-sure", "How its position is known", a, HOW.map(([k]) => k), (accuracy) => changeItem(i.id, (q) => ({ ...q, accuracy }))), hint ? h("p", { class: "hint" }, together(hint)) : null);
}

// ---- Layout tab

function layoutTab(): Node_[] {
  const p = getProject();
  const { items, check, traverse } = getDerived();
  const cur = currentLayout(p);
  const sel = items.find((i) => i.id === view.selected);
  const open = check.findings.filter((f) => f.status !== "ok" && !lacksAccuracy(f)), blind = check.findings.filter(lacksAccuracy);
  const mine = sel ? check.findings.filter((f) => f.itemId === sel.id || f.otherId === sel.id) : [];
  return [
    h("div", { class: "row" },
      h("label", { class: "field grow" }, h("span", {}, "Layout"),
        h("select", { id: "layout-choice", value: cur?.id ?? "", onchange: (e: Event) => { const id = valueOf(e); change((q) => ({ ...q, current: id })); } }, ...p.layouts.map((l) => h("option", { value: l.id }, l.name)))),
      button("layout-copy", "Copy", () => {
        if (!cur) return;
        const id = newId("layout");
        change((q) => ({ ...q, layouts: [...q.layouts, { id, name: `${cur.name} copy`, items: cur.items }], current: id }));
      }),
      button("layout-new", "New", () => { const id = newId("layout"); change((q) => ({ ...q, layouts: [...q.layouts, { id, name: `Layout ${q.layouts.length + 1}`, items: [] }], current: id })); })),
    traverse.corners.length < 3 ? h("p", { class: "empty" }, "Start with the lot: enter the calls from your survey plan. ", button("go-lot", "Enter the lot", () => show({ tab: "lot" }), { class: "primary" })) : null,
    verdict(check),
    p.lotAccuracy.metres === null && check.rules && traverse.corners.length > 2 ? h("p", { class: "message" }, "Nobody has said how accurate the lot lines are, so no distance to them can be called.", button("go-lot-sure", "Say how accurate", () => { show({ tab: "lot" }); requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById("lot-sure-how")?.focus())); })) : null,
    sel ? editor(sel, mine) : null,
    open.length ? h("section", { id: "to-look" }, h("h2", {}, sel ? "Everything to look at" : "To look at"), h("ul", { class: "findings" }, ...open.map(finding))) : null,
    blind.length ? h("details", { id: "blind", open: detailsOpen.has("blind"), ontoggle: remember }, h("summary", {}, `${lines(blind.length, "check")} waiting for an accuracy`),
      h("ul", { class: "findings" }, ...blind.map((f, n) => finding(f, 2000 + n)))) : null,
    adder(),
    itemList("On this layout", cur?.items ?? [], check, "Nothing placed yet. Add a house, a well or a septic bed above."),
    itemList("On the ground now, in every layout", p.existing, check, "Nothing yet. Tick the box above to add a stream, a tree or a building that is already there."),
    h("section", {}, h("h2", {}, "Show on the map"),
      h("div", { class: "checks" }, ...LAYERS.map((l) => h("label", {}, h("input", {
        id: `layer-${l}`, type: "checkbox", checked: !view.hidden.has(l),
        onchange: (e: Event) => { const hidden = new Set(view.hidden); if (checkedOf(e)) hidden.delete(l); else hidden.add(l); show({ hidden }); },
      }), l === "Other" ? "Trees" : l))),
      view.hidden.size ? h("p", { class: "hint" }, "Hidden things are still checked.") : null),
    h("details", { id: "layout-more", open: detailsOpen.has("layout-more"), ontoggle: remember },
      h("summary", {}, "Rename or delete this layout"),
      h("div", { class: "row" },
        h("label", { class: "field grow" }, h("span", {}, "Name"), h("input", { id: "layout-name", value: cur?.name ?? "", maxlength: 120, onchange: (e: Event) => { const name = valueOf(e).trim(); if (name && cur) change((q) => ({ ...q, layouts: q.layouts.map((l) => (l.id === cur.id ? { ...l, name } : l)) })); } })),
        button("layout-delete", "Delete", () => change((q) => { const layouts = q.layouts.filter((l) => l.id !== cur?.id); return { ...q, layouts, current: layouts[0]?.id ?? "" }; }), { disabled: p.layouts.length < 2 }))),
  ];
}

const detailsOpen = new Set<string>();
const remember = (e: Event): void => {
  if (!(e.target instanceof HTMLDetailsElement)) return;
  if (e.target.open) detailsOpen.add(e.target.id);
  else detailsOpen.delete(e.target.id);
};

let addChoice = "house";
let addExisting = false;

function adder(): HTMLElement {
  const groups = [...new Set(KINDS.map((k) => k.group))];
  const line = view.drawing;
  return h("section", {}, h("h2", {}, "Add"),
    h("div", { class: "row" },
      h("label", { class: "field grow" }, h("span", {}, "What"),
        h("select", { id: "add-kind", value: addChoice, onchange: (e: Event) => { addChoice = valueOf(e); show({}); } },
          ...groups.map((g: Group) => h("optgroup", { label: g }, ...KINDS.filter((k) => k.group === g).map((k) => h("option", { value: k.id }, k.name)))))),
      button("add", ["path", "area"].includes(kindOf(addChoice)?.form ?? "") ? "Draw it" : "Add", () => addKind(addChoice, addExisting), { class: "primary" })),
    h("label", { class: "tick" }, h("input", { id: "add-existing", type: "checkbox", checked: addExisting, onchange: (e: Event) => { addExisting = checkedOf(e); show({}); } }), "Already on the ground, so part of every layout"),
    line ? h("form", { class: "row", onsubmit: (e: Event) => { e.preventDefault(); typedPoint(e); } },
      h("p", { class: "hint" }, "Click points on the map, or type them here, measured east and north from the first corner of the lot."),
      h("label", { class: "field" }, h("span", {}, `East (${units()})`), h("input", { id: "point-east", name: "east", type: "number", step: "any" })),
      h("label", { class: "field" }, h("span", {}, `North (${units()})`), h("input", { id: "point-north", name: "north", type: "number", step: "any" })),
      h("button", { id: "point-add", type: "submit" }, "Add point")) : null);
}

function typedPoint(e: Event): void {
  if (!(e.target instanceof HTMLFormElement) || !view.drawing) return;
  const d = new FormData(e.target);
  const east = String(d.get("east") ?? ""), north = String(d.get("north") ?? "");
  if (!east.trim() || !north.trim() || !Number.isFinite(Number(east)) || !Number.isFinite(Number(north))) {
    say("Type both the east and the north distance.", true);
    return;
  }
  e.target.reset();
  show({ drawing: { ...view.drawing, points: [...view.drawing.points, { x: fromUnits(Number(east), units()), y: fromUnits(Number(north), units()) }] }, message: null });
}

const sizeText = (i: Item): string => {
  const f = (m: number): string => String(Number(toUnits(m, units()).toFixed(1)));
  if (i.form === "rect") return `${f(i.width)} × ${f(i.depth)} ${units()}`;
  if (i.form === "path") return `${f(i.points.slice(1).reduce((t, q, n) => t + Math.hypot(q.x - (i.points[n]?.x ?? q.x), q.y - (i.points[n]?.y ?? q.y)), 0))} ${units()} long`;
  return "";
};

function itemList(title: string, items: readonly Item[], check: CheckResult, empty: string): HTMLElement {
  return h("section", {}, h("h2", {}, title),
    items.length ? h("ul", { class: "items" }, ...items.map((i) => {
      const found = check.findings.find((f) => f.itemId === i.id && f.status !== "ok" && !lacksAccuracy(f)), worst = found?.status ?? "ok";
      return h("li", {}, h("button", { id: `item-${i.id}`, type: "button", "aria-pressed": i.id === view.selected ? "true" : "false", onclick: () => show({ selected: i.id === view.selected ? null : i.id }) },
        h("span", { class: `mark ${worst}`, "aria-hidden": "true" }, worst === "ok" ? "" : MARK[worst]),
        h("span", { class: "grow" }, i.name, worst !== "ok" ? h("span", { class: "offscreen" }, `, ${found ? resultWord(found).toLowerCase() : ""}`) : null), h("span", { class: "size" }, sizeText(i))));
    })) : h("p", { class: "hint" }, empty));
}

function editor(i: Item, mine: readonly Finding[]): HTMLElement {
  const kind = kindOf(i.kind);
  const set = (fn: (i: Item) => Item): void => changeItem(i.id, fn);
  const place = i.form === "rect" || i.form === "point"
    ? [lengthField("sel-x", "East", i.x, (x) => set((q) => ({ ...q, x }) as Item)), lengthField("sel-y", "North", i.y, (y) => set((q) => ({ ...q, y }) as Item))] : [];
  const size = i.form === "rect"
    ? [lengthField("sel-w", "Length", i.width, (width) => set((q) => ({ ...q, width }) as Item), 0.1), lengthField("sel-d", "Width", i.depth, (depth) => set((q) => ({ ...q, depth }) as Item), 0.1),
      numberField("sel-r", "Turn (°)", i.rotation, (r) => set((q) => ({ ...q, rotation: tidyTurn(r) }) as Item))]
    : i.form === "area" ? [] : [lengthField("sel-w", i.form === "path" ? "Line width" : kind?.trunk ? "Crown width" : "Width", i.width, (width) => set((q) => ({ ...q, width }) as Item), 0.01)];
  return h("section", { class: "editor", "aria-label": `Edit ${i.name}` },
    h("div", { class: "row" }, h("label", { class: "field grow" }, h("span", {}, kind?.name ?? "Name"), h("input", { id: "sel-name", value: i.name, maxlength: 120, onchange: (e: Event) => { const name = valueOf(e).trim(); if (name) set((q) => ({ ...q, name })); } })),
      button("sel-close", "Close", () => show({ selected: null }))),
    h("div", { class: "fields" }, ...size, ...place),
    itemAccuracy(i),
    ...(kind?.flags ?? []).map((f) => h("label", { class: "tick" }, h("input", { id: `flag-${f.id}`, type: "checkbox", checked: i.flags[f.id] ?? f.initial, onchange: (e: Event) => { const on = checkedOf(e); set((q) => ({ ...q, flags: { ...q.flags, [f.id]: on } })); } }), f.label)),
    i.form === "rect" ? h("div", { class: "row" }, button("square", "Square to the nearest lot line", () => squareUp(i)), button("quarter", "Turn 90°", () => set((q) => (q.form === "rect" ? { ...q, rotation: tidyTurn(q.rotation + 90) } : q)))) : null,
    i.form === "path" || i.form === "area" ? pointTable(i) : null,
    h("div", { class: "row" },
      button("sel-copy", "Copy", () => duplicateItem(i, isExisting(i.id))),
      button("sel-remove", "Remove", () => removeItem(i.id)),
      button("sel-move", isExisting(i.id) ? "Only on this layout" : "On every layout", () => { const e = isExisting(i.id); change((p) => mapItems(p, (items, ex) => (ex === e ? items.filter((q) => q.id !== i.id) : [...items, i]))); view.selected = i.id; show({}); })),
    h("details", { id: "sel-checks", open: detailsOpen.has("sel-checks"), ontoggle: remember }, h("summary", {}, `All ${lines(mine.length, "check")} for ${i.name}`),
      mine.length ? h("ul", { class: "findings" }, ...mine.map((f, n) => finding(f, 1000 + n))) : h("p", { class: "hint" }, getDerived().check.rules ? "None of your rules applies to this." : "No rules are being checked.")));
}

function squareUp(i: Item): void {
  if (i.form !== "rect") return;
  const { corners } = getDerived().traverse;
  let best: { d: number; deg: number } | null = null;
  corners.forEach((a, n) => {
    const b = corners[(n + 1) % corners.length] ?? a;
    const len2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
    const t = len2 ? Math.max(0, Math.min(1, ((i.x - a.x) * (b.x - a.x) + (i.y - a.y) * (b.y - a.y)) / len2)) : 0;
    const d = Math.hypot(i.x - a.x - t * (b.x - a.x), i.y - a.y - t * (b.y - a.y));
    if (!best || d < best.d) best = { d, deg: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI };
  });
  const found = best as { d: number; deg: number } | null;
  if (!found) return;
  // The turn nearest to how it sits now, so squaring up never spins it round.
  const off = ((((i.rotation - found.deg) % 90) + 135) % 90) - 45;
  changeItem(i.id, (q) => (q.form === "rect" ? { ...q, rotation: tidyTurn(q.rotation - off) } : q));
}

function pointTable(i: Extract<Item, { points: readonly Pt[] }>): HTMLElement {
  const least = i.form === "area" ? 3 : 2;
  const set = (points: Pt[]): void => changeItem(i.id, (q) => (q.form === "path" || q.form === "area" ? { ...q, points } : q));
  const cell = (n: number, axis: "x" | "y", v: number): HTMLElement => h("td", {}, h("input", {
    id: `pt-${n}-${axis}`, type: "number", step: "any", value: Number(toUnits(v, units()).toFixed(2)), "aria-label": `Point ${n + 1}, ${axis === "x" ? "east" : "north"}`,
    onchange: (e: Event) => { const t = valueOf(e).trim(), m = fromUnits(Number(t), units()); if (t && Number.isFinite(m) && Math.abs(m) < 1e6) set(i.points.map((q, k) => (k === n ? { ...q, [axis]: m } : q))); else say("A point needs a number.", true); },
  }));
  return h("details", { id: "sel-points", open: detailsOpen.has("sel-points"), ontoggle: remember }, h("summary", {}, `${i.points.length} points`),
    h("table", { class: "grid-table" }, h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Point"), h("th", { scope: "col" }, `East (${units()})`), h("th", { scope: "col" }, `North (${units()})`), h("th", { scope: "col" }, h("span", { class: "offscreen" }, "Change")))),
      h("tbody", {}, ...i.points.map((q, n) => h("tr", {}, h("th", { scope: "row" }, String(n + 1)), cell(n, "x", q.x), cell(n, "y", q.y),
        h("td", {}, button(`pt-${n}-split`, "+", () => { const next = i.points[n + 1] ?? (i.form === "area" ? i.points[0] : { x: q.x + 5, y: q.y }) ?? q; set([...i.points.slice(0, n + 1), { x: (q.x + next.x) / 2, y: (q.y + next.y) / 2 }, ...i.points.slice(n + 1)]); }, { "aria-label": `Add a point after ${n + 1}` }),
          button(`pt-${n}-drop`, "−", () => set(i.points.filter((_, k) => k !== n)), { "aria-label": `Remove point ${n + 1}`, disabled: i.points.length <= least })))))));
}

// ---- Compare tab

function compareTab(): Node_[] {
  const p = getProject();
  const { lot, traverse, errors } = getDerived();
  const c = compareLayouts(lot, p.existing, p.layouts, p.packs, errors);
  const use = (id: string): void => { view.tab = "layout"; change((q) => ({ ...q, current: id })); show({}); };
  const row = (name: string, cells: string[]): HTMLElement => h("tr", {}, h("th", { scope: "row" }, name), ...cells.map((t) => h("td", {}, t)));
  return [
    h("h2", {}, `${lines(p.layouts.length, "layout")} on the same lot`),
    h("div", { class: "scroll", tabindex: "0", role: "region", "aria-label": "Layouts compared" },
      h("table", { class: "compare" },
        h("thead", {}, h("tr", {}, h("td", {}), ...c.layouts.map((l, i) => h("th", { scope: "col" },
          thumbnail(traverse.corners, [...p.existing, ...(p.layouts[i]?.items ?? [])]),
          button(`use-${l.id}`, l.name, () => use(l.id), { class: "plain", "aria-current": l.id === p.current ? "true" : undefined }))))),
        h("tbody", {},
          h("tr", {}, h("th", { scope: "row" }, "Result"), ...c.layouts.map((l) => h("td", { class: `cell ${l.result.rules ? (l.result.worst ?? "") : ""}` }, ...summarise(l.result).split(", ").map((x) => h("div", {}, x))))),
          row("Buildings", c.layouts.map((l) => formatSmallArea(l.builtArea, p.units))),
          row("Share of lot built on", c.layouts.map((l) => `${(l.coverage * 100).toFixed(1)}%`)),
          row("Driveway", c.layouts.map((l) => formatLength(l.drivewayLength, p.units, 0))),
          c.rows.length ? h("tr", { class: "split" }, h("th", { colspan: String(c.layouts.length + 1), scope: "colgroup" }, "Most serious result under each rule")) : null,
          ...c.rows.map((r) => h("tr", {}, h("th", { scope: "row" }, ruleTitle(r.rule), h("small", {}, `${r.rule.source.basis === "legal-minimum" ? "Legal minimum" : "Working figure"} ${together(formatMinimum(r.rule, p.units))}`)),
            ...r.cells.map((f) => (f ? h("td", { class: `cell ${f.status}` }, h("span", { class: "offscreen" }, `${resultWord(f)}: `), f.status === "ok" ? "" : `${MARK[f.status]} `, together(formatMeasured(f.link.distance, p.units)), h("small", {}, f.error.metres === null ? "accuracy unknown" : `± ${together(formatError(f.error.metres, p.units))}`)) : h("td", { class: "none" }, "none")))))))),
    h("p", { class: "hint" }, "Choose a layout's name to open it. To try a variation, copy a layout on the Layout tab and change the copy."),
  ];
}

function thumbnail(corners: readonly Pt[], items: readonly Item[]): SVGSVGElement {
  const b = bounds(corners);
  const W = 120, H = 96;
  const svg = s("svg", { class: "thumb", viewBox: `0 0 ${W} ${H}`, "aria-hidden": "true" });
  if (!b || corners.length < 3) return svg;
  const k = Math.min((W - 10) / (b.maxX - b.minX), (H - 10) / (b.maxY - b.minY));
  const to = (q: Pt): Pt => ({ x: W / 2 + (q.x - (b.minX + b.maxX) / 2) * k, y: H / 2 - (q.y - (b.minY + b.maxY) / 2) * k });
  const d = pathData(corners, to, true), id = `thumb-${Math.random().toString(36).slice(2)}`;
  svg.append(s("clipPath", { id }, s("path", { d })), s("path", { class: "ground", d }), s("g", { "clip-path": `url(#${id})` }, ...items.map((i) => drawItem(i, to, k, 0.45))), s("path", { class: "lotline", d }));
  return svg;
}

// ---- Lot tab

function lotTab(): Node_[] {
  const p = getProject();
  const { traverse: t } = getDerived();
  const setCall = (n: number, patch: Partial<LotCall>): void => change((q) => ({ ...q, calls: q.calls.map((c, i) => (i === n ? { ...c, ...patch } : c)) }));
  return [
    h("p", { class: "lead" }, "Copy the bearing and distance of each side from the survey plan, in order around the lot."),
    h("div", { class: "checks", role: "radiogroup", "aria-label": "Units" }, ...([["m", "Metres"], ["ft", "Feet"]] as const).map(([u, name]) => h("label", {}, h("input", { id: `units-${u}`, type: "radio", name: "units", checked: p.units === u, onchange: () => change((q) => ({ ...q, units: u, scale: null })) }), name))),
    p.calls.length ? h("div", { class: "scroll", tabindex: "0", role: "region", "aria-label": "Survey calls" }, h("table", { class: "grid-table calls" },
      h("thead", {}, h("tr", {}, ...["Side", "Bearing", `Distance (${p.units})`, "Downhill", ""].map((x) => h("th", { scope: "col" }, x || h("span", { class: "offscreen" }, "Remove"))))),
      h("tbody", {}, ...p.calls.map((c, n) => h("tr", {},
        h("td", {}, h("input", { id: `call-${n}-name`, value: c.name, placeholder: `Side ${n + 1}`, "aria-label": `Name of side ${n + 1}`, maxlength: 60, onchange: (e: Event) => setCall(n, { name: valueOf(e).trim() }) })),
        h("td", {}, h("input", { id: `call-${n}-bearing`, class: "bearing", value: formatBearing(c.bearing), "aria-label": `Bearing of side ${n + 1}`, autocomplete: "off", onchange: (e: Event) => { const b = parseBearing(valueOf(e)); if (b === null) say(`"${valueOf(e)}" is not a bearing. Write it like N 45°30'15" E, N 45-30-15 E, or 45.504.`, true); else setCall(n, { bearing: b }); } })),
        h("td", {}, h("input", { id: `call-${n}-distance`, type: "number", step: "any", value: Number(toUnits(c.distance, p.units).toFixed(3)), "aria-label": `Length of side ${n + 1}`, onchange: (e: Event) => { const d = fromUnits(Number(valueOf(e)), p.units); if (d > 0 && d <= 100000) setCall(n, { distance: d }); else say("A side needs a length above zero.", true); } })),
        h("td", { class: "mid" }, h("input", { id: `call-${n}-down`, type: "checkbox", checked: c.downslope, "aria-label": `Side ${n + 1} is downhill`, onchange: (e: Event) => setCall(n, { downslope: checkedOf(e) }) })),
        h("td", {}, button(`call-${n}-drop`, "−", () => change((q) => ({ ...q, calls: q.calls.filter((_, i) => i !== n) })), { "aria-label": `Remove side ${n + 1}` }))))))) : null,
    h("div", { class: "row" }, button("call-add", "Add a side", () => change((q) => ({ ...q, calls: [...q.calls, { bearing: ((q.calls.at(-1)?.bearing ?? 270) + 90) % 360, distance: 30, name: "", downslope: false }] })))),
    p.calls.length ? h("dl", { class: "facts" },
      h("div", {}, h("dt", {}, "Closure error"), h("dd", {}, p.calls.length > 2 ? closureText(t.closure.distance, p.units) : "not closed yet")),
      h("div", {}, h("dt", {}, "Precision"), h("dd", {}, p.calls.length < 3 ? "none yet" : Number.isFinite(t.precision) ? `1 in ${formatWhole(t.precision)}` : "exact")),
      h("div", {}, h("dt", {}, "Area"), h("dd", {}, formatArea(t.area, p.units))),
      h("div", {}, h("dt", {}, "Around the edge"), h("dd", {}, formatLength(t.length, p.units)))) : null,
    t.problem && p.calls.length ? h("p", { class: "message bad" }, t.problem) : null,
    p.calls.length > 2 ? h("p", { class: "hint" }, "The closure error is how far the last call lands from the first corner. It is shared along the sides in proportion to length. Check the area against the one on your plan.") : null,
    p.calls.length > 2 ? h("section", {}, h("h2", {}, "How sure the lines are"),
      accuracyFields("lot-sure", "How the lot lines are known", p.lotAccuracy, ["survey", "typed", "unknown"], (lotAccuracy) => change((q) => ({ ...q, lotAccuracy }))),
      h("p", { class: "hint" }, "This is how far the real corner marks could be from where the plan puts them. The closure error tests only the arithmetic. Look for an accuracy on the plan, or ask the surveyor."),
      lengthField("set-out", "Planned things can be set out to within", p.setOut, (setOut) => change((q) => ({ ...q, setOut })), 0)) : null,
    h("details", { id: "paste", open: detailsOpen.has("paste") || !p.calls.length, ontoggle: remember }, h("summary", {}, "Paste a list of calls"),
      h("label", { class: "field" }, h("span", {}, `One side per line: bearing, then distance in ${p.units === "ft" ? "feet" : "metres"}`),
        h("textarea", { id: "paste-text", rows: 5, spellcheck: "false", placeholder: "N 45°30'15\" E  60.25\nS 44-29-45 E  82.10" })),
      button("paste-use", "Use these calls", () => {
        const el = document.getElementById("paste-text");
        const r = parseCalls(el instanceof HTMLTextAreaElement ? el.value : "", p.units === "ft" ? 0.3048 : 1);
        if (r.errors.length) say(`Line ${r.errors.map((x) => x.line).join(", ")} could not be read. Each line needs a bearing and then a distance.`, true);
        else if (r.calls.length < 3) say("A lot needs at least three sides.", true);
        else { if (el instanceof HTMLTextAreaElement) el.value = ""; change((q) => ({ ...q, calls: r.calls.map((c) => ({ ...c, name: "", downslope: false })) })); view.message = null; fitMap(); }
      }, { class: "primary" })),
    h("p", { class: "hint" }, "For a curved side, use the chord: the straight line between its ends. Tick a side as downhill if water runs off the lot across it."),
    h("label", { class: "field" }, h("span", {}, "North or map grid the bearings are from, if the plan says"), h("input", { id: "grid", value: p.grid, maxlength: 120, onchange: (e: Event) => { const grid = valueOf(e).trim(); change((q) => ({ ...q, grid })); } })),
    h("p", { class: "hint" }, "This is printed on the sheet. The lot is drawn from the plan's own bearings, and nothing is converted between map grids."),
  ];
}

let fitMap: () => void = () => {};
export const onFit = (fn: () => void): void => { fitMap = fn; };

// ---- Photo tab

function photoTab(): Node_[] {
  const p = getProject();
  const { fit, traverse } = getDerived();
  const photo = p.photo;
  const load = fileButton("photo-open", photo ? "Use another photo" : "Choose a photo", "image/jpeg,image/png,image/webp", (f) => { void openPhoto(f).then((ok) => ok && fitMap()); }, !photo);
  if (!photo) return [h("p", { class: "lead" }, "Use a drone photo or an aerial picture taken from straight above. It stays in this browser."), h("div", { class: "row" }, load)];
  if (!traverse.corners.length) return [h("p", { class: "lead" }, "Enter the lot first, then mark its corners on the photo."), h("div", { class: "row" }, button("go-lot", "Enter the lot", () => show({ tab: "lot" }), { class: "primary" }), load)];
  let k = 0;
  const missOf = new Map<unknown, number>();
  for (const q of photo.points) if (q.corner === null || traverse.corners[q.corner]) missOf.set(q, fit?.misses[k++] ?? NaN);
  const setPixel = (q: (typeof photo.points)[number], axis: "x" | "y", v: string): void => {
    const n = Number(v);
    if (!v.trim() || !Number.isFinite(n)) say("A photo point needs a number of pixels.", true);
    else change((o) => (o.photo ? { ...o, photo: { ...o.photo, points: o.photo.points.map((r) => (r === q ? { ...r, pixel: { ...r.pixel, [axis]: n } } : r)) } } : o));
  };
  const drop = (q: unknown): void => change((o) => (o.photo ? { ...o, photo: { ...o.photo, points: o.photo.points.filter((r) => r !== q) } } : o));
  const row = (id: string, name: string, q: (typeof photo.points)[number] | undefined, mark: (() => void) | null, active: boolean): HTMLElement => {
    const miss = q ? missOf.get(q) : undefined;
    return h("tr", { class: active ? "active" : "" }, h("th", { scope: "row" }, name),
      h("td", {}, mark ? button(`mark-${id}`, active ? "Click it now" : q ? "Move" : "Mark", mark, { "aria-pressed": active ? "true" : "false" }) : null),
      ...(["x", "y"] as const).map((a) => h("td", {}, q ? h("input", { id: `px-${id}-${a}`, type: "number", step: "any", value: Number(q.pixel[a].toFixed(1)), "aria-label": `${name}, pixels ${a === "x" ? "across" : "down"}`, onchange: (e: Event) => setPixel(q, a, valueOf(e)) }) : null)),
      h("td", { class: `num ${fit?.checked && miss !== undefined && miss > 1 ? "bad" : ""}` }, fit?.checked && miss !== undefined && Number.isFinite(miss) ? formatLength(miss, p.units) : ""),
      h("td", {}, q ? button(`drop-${id}`, "−", () => drop(q), { "aria-label": `Clear ${name}` }) : null));
  };
  return [
    h("p", { class: "lead" }, "Choose Mark, then click that corner on the photo. Two points place the photo. Three or more show how well it fits."),
    fit ? h("dl", { class: "facts" },
      h("div", {}, h("dt", {}, "Typical miss"), h("dd", {}, fit.checked ? formatLength(fit.rms, p.units) : "needs a third point")),
      h("div", {}, h("dt", {}, "Worst miss"), h("dd", {}, fit.checked ? formatLength(fit.worst, p.units) : "needs a third point")),
      h("div", {}, h("dt", {}, "Scale"), h("dd", {}, `${(toUnits(fit.metresPerPixel, p.units) * (p.units === "ft" ? 12 : 100)).toFixed(1)} ${p.units === "ft" ? "in" : "cm"} per pixel`)),
      h("div", {}, h("dt", {}, "Photo turned"), h("dd", {}, `${Math.abs(fit.rotation).toFixed(1)}° ${fit.rotation < 0 ? "clockwise" : "anticlockwise"}`))) : null,
    fit?.checked && fit.worst > 1 ? h("p", { class: "message bad" }, "One point misses by more than a metre. Check it was clicked on the right corner.") : null,
    h("div", { class: "scroll", tabindex: "0", role: "region", "aria-label": "Photo points" }, h("table", { class: "grid-table photo-points" },
      h("thead", {}, h("tr", {}, ...["Point", "", "Across", "Down", "Miss", ""].map((x) => h("th", { scope: "col" }, x || h("span", { class: "offscreen" }, "Action"))))),
      h("tbody", {}, ...traverse.corners.map((_, i) => row(String(i), `Corner ${i + 1}`, photo.points.find((q) => q.corner === i), () => show({ aligning: view.aligning === i ? null : i }), view.aligning === i)),
        ...photo.points.filter((q) => q.corner === null).map((q, i) => row(`other-${i}`, q.name || `Point ${i + 1}`, q, null, false))))),
    h("details", { id: "other-point", open: detailsOpen.has("other-point"), ontoggle: remember }, h("summary", {}, "Use another known point"),
      h("form", { onsubmit: (e: Event) => {
        e.preventDefault();
        if (!(e.target instanceof HTMLFormElement)) return;
        const d = new FormData(e.target), x = String(d.get("east")), y = String(d.get("north"));
        if (!x.trim() || !y.trim() || !Number.isFinite(Number(x)) || !Number.isFinite(Number(y))) say("Type both the east and the north distance.", true);
        else { e.target.reset(); show({ aligning: { name: String(d.get("name")).trim(), ground: { x: fromUnits(Number(x), p.units), y: fromUnits(Number(y), p.units) } }, message: null }); }
      } },
      h("p", { class: "hint" }, "For corners hidden by trees: any spot you have measured from the first corner of the lot."),
      h("div", { class: "fields" }, h("label", { class: "field" }, h("span", {}, "Name"), h("input", { id: "other-name", name: "name", maxlength: 60 })),
        h("label", { class: "field" }, h("span", {}, `East (${p.units})`), h("input", { id: "other-east", name: "east", type: "number", step: "any" })),
        h("label", { class: "field" }, h("span", {}, `North (${p.units})`), h("input", { id: "other-north", name: "north", type: "number", step: "any" }))),
      h("button", { id: "other-mark", type: "submit" }, "Mark it on the photo"))),
    h("div", { class: "row" }, load, button("photo-remove", "Remove the photo", () => { view.aligning = null; change((q) => ({ ...q, photo: null })); fitMap(); })),
    h("p", { class: "hint" }, "The fit only scales, turns and slides the photo. It cannot correct a photo taken at an angle or over steep ground, and the misses will show that."),
  ];
}

// ---- Rules tab

const OWN = "my-figures";

function rulesTab(): Node_[] {
  const p = getProject();
  const free = SHIPPED_PACKS.filter((q) => !p.packs.some((r) => r.id === q.id));
  const first = free.find((q) => q.id === packChoice) ?? free[0];
  return [
    h("p", { class: "lead" }, "Every distance checked here says where it comes from. A legal minimum comes from a published document. A working figure is a number somebody chose."),
    getDerived().check.rules ? null : h("div", { class: "verdict none" }, h("p", {}, h("strong", {}, "No rules are being checked.")), h("p", {}, "Drawing and measuring still work. Choose a region, open a rule pack, or add a rule of your own.")),
    ...p.packs.map(packSection),
    h("section", {}, h("h2", {}, "Rules for a region"),
      first ? h("div", { class: "row" },
        h("label", { class: "field grow" }, h("span", {}, "Region"), h("select", { id: "region", value: first.id, onchange: (e: Event) => { packChoice = valueOf(e); show({}); } }, ...free.map((q) => h("option", { value: q.id }, `${q.place}: ${q.name}`)))),
        button("region-add", "Check these rules", () => change((o) => ({ ...o, packs: [...o.packs, first] })), { class: "primary" }))
        : h("p", {}, "You are using every pack that comes with this page."),
      h("p", { class: "hint" }, "Only regions somebody has added are listed. For anywhere else, look up the distances yourself and add them below, or ", projectLink("/blob/main/CONTRIBUTING.md", "write a rule pack"), " for everyone to use.")),
    ownRule(),
    h("section", {}, h("h2", {}, "Rule pack files"),
      h("p", { class: "hint" }, "A rule pack is a small text file, so rules for another place can be written, shared and checked without changing this page."),
      h("div", { class: "row" }, fileButton("pack-open", "Open a rule pack", ".json,application/json", (f) => void openPack(f)))),
  ];
}
let packChoice = "";

async function openPack(f: File): Promise<void> {
  let raw: unknown;
  try { raw = JSON.parse(await f.text()); } catch { say(`${f.name} is not a rule pack. It should be a JSON file.`, true); return; }
  const r = parseRulePack(raw);
  if (!r.ok) { say(`${f.name} was not added. ${r.errors.slice(0, 3).join(" ")}`, true); return; }
  change((p) => ({ ...p, packs: [...p.packs.filter((q) => q.id !== r.value.id), r.value] }));
  say(`Added ${r.value.name}: ${lines(r.value.rules.length, "rule")}.`);
}

function packSection(pack: RulePack): HTMLElement {
  const u = units();
  return h("section", { class: "pack" }, h("h2", {}, pack.name),
    pack.place ? h("p", { class: "hint" }, pack.place) : null,
    pack.about ? h("p", {}, pack.about) : null,
    h("details", { id: `rules-${pack.id}`, open: detailsOpen.has(`rules-${pack.id}`), ontoggle: remember }, h("summary", {}, lines(pack.rules.length, "rule")),
      h("ul", { class: "rules" }, ...pack.rules.map((r, i) => h("li", {},
        h("div", { class: "row" }, h("span", { class: "grow" }, ruleTitle(r)), h("b", {}, together(formatMinimum(r, u))), h("span", { class: "level" }, r.level === "fail" ? "fail" : "warning"),
          pack.id === OWN ? button(`own-drop-${i}`, "−", () => change((p) => ({ ...p, packs: p.packs.map((q) => (q.id === OWN ? { ...q, rules: q.rules.filter((x) => x.id !== r.id) } : q)).filter((q) => q.id !== OWN || q.rules.length) })), { "aria-label": `Remove ${ruleTitle(r)}` }) : null),
        sourceLine(r, true), r.note ? h("p", { class: "source" }, r.note) : null)))),
    pack.notChecked.length ? h("details", { id: `not-${pack.id}`, open: detailsOpen.has(`not-${pack.id}`), ontoggle: remember }, h("summary", {}, `Not checked here (${pack.notChecked.length})`), h("ul", { class: "not-checked" }, ...pack.notChecked.map((t) => h("li", {}, t)))) : null,
    h("div", { class: "row" }, button(`pack-save-${pack.id}`, "Save as a file", () => download(`${pack.id}.rules.json`, JSON.stringify(pack, null, 2))),
      button(`pack-drop-${pack.id}`, "Stop using this pack", () => change((p) => ({ ...p, packs: p.packs.filter((q) => q.id !== pack.id) })))));
}

function ownRule(): HTMLElement {
  const things = Object.keys(TAG_NAMES).map((t) => h("option", { value: t }, tagName(t)));
  const from = [...Object.keys(LOT_TAG_NAMES), ...Object.keys(TAG_NAMES)].map((t) => h("option", { value: t }, tagName(t)));
  const field = (id: string, name: string, text: string, props: Record<string, unknown> = {}): HTMLElement => h("label", { class: "field" }, h("span", {}, text), h("input", { id, name, maxlength: 300, ...props }));
  return h("details", { id: "own-rule", open: detailsOpen.has("own-rule"), ontoggle: remember }, h("summary", {}, "Add a rule of your own"),
    h("form", { onsubmit: (e: Event) => { e.preventDefault(); if (e.target instanceof HTMLFormElement && addOwn(new FormData(e.target))) e.target.reset(); } },
      h("div", { class: "fields" },
        h("label", { class: "field" }, h("span", {}, "Applies to"), h("select", { id: "own-to", name: "to" }, ...things)),
        h("label", { class: "field" }, h("span", {}, "Measured from"), h("select", { id: "own-from", name: "from" }, ...from)),
        field("own-min", "min", `Minimum (${units()})`, { type: "number", step: "any", min: "0" }),
        h("label", { class: "field" }, h("span", {}, "If it is closer"), h("select", { id: "own-level", name: "level" }, h("option", { value: "fail" }, "Fail"), h("option", { value: "warn" }, "Warn"))),
        h("label", { class: "field" }, h("span", {}, "What kind of number"), h("select", { id: "own-basis", name: "basis" }, h("option", { value: "working-figure" }, "Working figure"), h("option", { value: "legal-minimum" }, "Legal minimum"))),
        field("own-doc", "document", "Where it comes from"), field("own-section", "section", "Section"), field("own-date", "date", "Date of the document"), field("own-url", "url", "Link", { type: "url", placeholder: "https://" })),
      h("p", { class: "hint" }, "A legal minimum needs the document, section, date and link."),
      h("button", { id: "own-add", type: "submit" }, "Add the rule")));
}

function addOwn(d: FormData): boolean {
  const t = (k: string): string => String(d.get(k) ?? "").trim();
  const raw = { id: newId("rule"), appliesTo: [t("to")], measuredFrom: [t("from")], minDistance: Number(t("min")), unit: units(), level: t("level"),
    source: { document: t("document"), section: t("section"), date: t("date"), url: t("url") || null, checkedOn: new Date().toISOString().slice(0, 10), basis: t("basis") } };
  const old = getProject().packs.find((q) => q.id === OWN);
  const r = parseRulePack({ id: OWN, name: "My figures", place: "", region: null, about: "", notChecked: [], rules: [...(old?.rules ?? []), raw satisfies Record<keyof Omit<Rule, "note">, unknown>] });
  if (!r.ok) { say(`The rule was not added: ${r.errors.join(" ").replace(/Rule \d+: /g, "")}`, true); return false; }
  detailsOpen.add(`rules-${OWN}`);
  view.message = null;
  change((p) => ({ ...p, packs: [...p.packs.filter((q) => q.id !== OWN), r.value] }));
  return true;
}

// ---- Print and files tab

function printTab(): Node_[] {
  const p = getProject();
  const { traverse } = getDerived();
  const paper = PAPERS.find((q) => q.id === p.paper) ?? PAPERS[0];
  const sheet = paper ? layOutSheet(traverse.corners, paper, p.units, p.scale) : null;
  const name = (x: number | undefined): string => (x === undefined ? "?" : scaleName(x, p.units));
  const scales = p.scale === null || SCALES[p.units].includes(p.scale) ? SCALES[p.units] : [p.scale, ...SCALES[p.units]];
  const replace = (q: Project): void => { view.selected = null; view.hidden.clear(); change(() => q); fitMap(); };
  return [
    h("h2", {}, "Plan to scale"),
    sheet ? h("div", { class: "fields" },
      h("label", { class: "field" }, h("span", {}, "Paper"), h("select", { id: "paper", value: p.paper, onchange: (e: Event) => { const id = valueOf(e); change((q) => ({ ...q, paper: id })); } }, ...PAPERS.map((q) => h("option", { value: q.id }, q.name)))),
      h("label", { class: "field" }, h("span", {}, "Scale"), h("select", { id: "scale", value: p.scale === null ? "" : String(p.scale), onchange: (e: Event) => { const x = valueOf(e) ? Number(valueOf(e)) : null; change((q) => ({ ...q, scale: x })); } },
        h("option", { value: "" }, `Best fit, ${name(layOutSheet(traverse.corners, sheet.paper, p.units)?.scale)}`), ...scales.map((x) => h("option", { value: String(x) }, name(x)))))) : null,
    p.photo && sheet ? h("label", { class: "tick" }, h("input", { id: "print-photo", type: "checkbox", checked: view.printPhoto, onchange: (e: Event) => show({ printPhoto: checkedOf(e) }) }), "Print the photo underneath") : null,
    sheet && !sheet.fits ? h("p", { class: "message bad" }, `The lot does not fit on ${sheet.paper.name} paper at ${name(sheet.scale)}. Choose a smaller scale or larger paper.`) : null,
    sheet ? h("div", { class: "preview", "aria-hidden": "true" }, buildPlanSheet(sheet)) : h("p", { class: "empty" }, "Enter the lot before you print it."),
    sheet ? h("div", { class: "row" }, button("print-now", `Print at ${name(sheet.scale)}`, () => window.print(), { class: "primary" })) : null,
    sheet ? h("p", { class: "hint" }, "In the print window choose 100% or actual size, not \"fit to page\". Then lay a ruler on the printed scale bar to be sure.") : null,
    h("h2", {}, "Files"),
    h("p", { class: "hint" }, "Your work is kept in this browser only. Save a file to back it up or to open it on another computer. The file holds everything, including your photo."),
    h("div", { class: "row" }, button("file-save", "Save a file", () => download(fileName(p), JSON.stringify(p))), fileButton("file-open", "Open a file", ".json,application/json", (f) => { void openProjectFile(f).then((ok) => ok && fitMap()); })),
    h("h2", {}, "Start again"),
    h("div", { class: "row" },
      button("start-empty", "Start an empty lot", () => { view.tab = "lot"; replace({ ...emptyProject(), units: p.units, paper: p.paper }); }),
      button("start-demo", "Open the demo lot", () => { view.tab = "layout"; replace(demoProject(demoPack())); })),
    h("p", { class: "hint" }, "An empty lot keeps your units and paper size, and starts with no rules. Undo brings back what you had."),
    h("p", { class: "disclaimer" }, "This is a planning sketch. It is not a survey, a septic design or a permit approval. ", projectLink("", "Code, limits and how it is tested"), "."),
  ];
}

