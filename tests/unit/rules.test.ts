import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Accuracy, SiteErrors } from "../../src/lib/accuracy";
import { itemShape, itemTags, KINDS, TAG_NAMES, type Item } from "../../src/lib/catalogue";
import { checkLayout, compareLayouts, type Finding, type Lot } from "../../src/lib/check";
import { CLASHES } from "../../src/lib/clashes";
import { demoProject } from "../../src/lib/demo";
import { shapeLink, type Pt } from "../../src/lib/geometry";
import { lotTraverse, projectFit, projectLot, siteErrors } from "../../src/lib/project";
import { parseRulePack, type RulePack } from "../../src/lib/rules";
import json from "../../rules/ca/ns/onsite-sewage-2022.json";
import { real, RUNS, turn } from "./arbitraries";

const parsed = parseRulePack(json);
if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
const standard: RulePack = parsed.value;

// Positions with no error at all, so that these tests see only the distances.
const EXACT: Accuracy = { placed: "typed", metres: 0 };
const NO_ERROR: SiteErrors = { photoFit: 0, setOut: 0 };

const lot = (corners: Pt[], downslope: number[] = []): Lot => ({ corners, accuracy: EXACT, sides: corners.map((_, i) => ({ name: `Side ${i + 1}`, downslope: downslope.includes(i) })) });
const big = lot([{ x: -500, y: -500 }, { x: 500, y: -500 }, { x: 500, y: 500 }, { x: -500, y: 500 }], [0]);
const rect = (kind: string, x: number, y: number, width = 10, depth = 10, rotation = 0, flags = {}): Item => ({ id: `${kind}-${x}-${y}`, kind, name: kind, flags, accuracy: EXACT, form: "rect", x, y, width, depth, rotation });
const spot = (kind: string, x: number, y: number, width = 1): Item => ({ id: `${kind}-${x}-${y}`, kind, name: kind, flags: {}, accuracy: EXACT, form: "point", x, y, width });
const line = (kind: string, points: Pt[], width = 0.1, flags = {}): Item => ({ id: `${kind}-${points[0]?.x}`, kind, name: kind, flags, accuracy: EXACT, form: "path", points, width });
const problems = (r: { findings: readonly Finding[] }) => r.findings.filter((f) => f.status === "fail" || f.status === "warn");

describe("the Nova Scotia pack", () => {
  // Typed in from the table on page 9 of the document, separately from the JSON file.
  const TABLE_2: [string, string, number][] = [
    ["septic", "lot-line", 3], ["septic", "lot-line-downslope", 9], ["septic", "drilled-well", 15], ["septic", "dug-well", 30],
    ["septic-open", "cistern", 8], ["septic-open", "surface-water", 30], ["septic-open", "ditch-downslope", 15], ["septic-open", "water-line", 6],
    ["septic-open", "foundation-drain", 6],
    ["septic-watertight", "cistern", 5], ["septic-watertight", "surface-water", 15], ["septic-watertight", "foundation-drain", 1.5],
    ["septic-watertight", "water-line-private", 3], ["effluent-pressure", "water-line-central", 3], ["effluent-gravity", "water-line-central", 0.3],
  ];

  it("holds every horizontal row of Table 2 and nothing else", () => {
    expect(standard.rules.map((r) => [r.appliesTo.join(), r.measuredFrom.join(), r.minDistance])).toEqual(TABLE_2);
  });

  it("gives a full source for every rule", () => {
    for (const r of standard.rules) {
      expect(r.source.basis).toBe("legal-minimum");
      expect(r.source.section).toMatch(/^Section 4\(1\), Table 2/);
      expect(r.source.date).toBe("June 2022");
      expect(r.source.url).toMatch(/^https:\/\/novascotia\.ca\//);
    }
    expect(standard.notChecked.filter((s) => s.startsWith("Vertical"))).toHaveLength(3);
  });

  it("fails just under each distance and passes at it", () => {
    // One pair of things per row, `gap` metres apart edge to edge.
    const make = (from: string, to: string, gap: number): Item[] => {
      const x = gap;
      const a: Item = from === "septic" || from === "septic-open" ? rect("septic-bed", -5, 0)
        : from === "septic-watertight" ? rect("septic-tank", -5, 0)
          : line("effluent-pipe", [{ x: -0.05, y: -5 }, { x: -0.05, y: 5 }], 0.1, { pumped: from === "effluent-pressure" });
      const upright = (kind: string, w: number, flags = {}) => line(kind, [{ x: x + w / 2, y: -5 }, { x: x + w / 2, y: 5 }], w, flags);
      const b: Record<string, () => Item> = {
        "drilled-well": () => spot("drilled-well", x + 0.5, 0), "dug-well": () => spot("dug-well", x + 0.5, 0), cistern: () => rect("cistern", x + 5, 0),
        "surface-water": () => upright("stream", 2), "ditch-downslope": () => upright("ditch", 1, { downslope: true }), "water-line": () => upright("water-line", 0.1),
        "foundation-drain": () => rect("house", x + 5, 0, 10, 10, 0, { foundationDrain: true }),
        "water-line-private": () => upright("water-line", 0.1, { central: false }), "water-line-central": () => upright("water-line", 0.1, { central: true }),
      };
      const other = b[to];
      if (!other) throw new Error(to);
      return [a, other()];
    };
    for (const [from, to, min] of TABLE_2) {
      if (to.startsWith("lot-line")) continue;
      expect(problems(checkLayout(big, make(from, to, min - 0.01), [standard], NO_ERROR)), `${from} to ${to}`).toHaveLength(1);
      expect(problems(checkLayout(big, make(from, to, min), [standard], NO_ERROR)), `${from} to ${to}`).toHaveLength(0);
    }
  });

  it("holds the downslope line to 9 m and the others to 3 m", () => {
    const at = (x: number, y: number) => problems(checkLayout(big, [rect("septic-bed", x, y)], [standard], NO_ERROR)).map((f) => (f.type === "rule" ? f.rule.minDistance : f.type));
    expect(at(0, -500 + 5 + 8.9)).toEqual([9]);
    expect(at(0, -500 + 5 + 9)).toEqual([]);
    expect(at(0, 500 - 5 - 3)).toEqual([]);
    expect(at(0, 500 - 5 - 2.9)).toEqual([3]);
  });
});

describe("things that share ground", () => {
  const clash = (...items: Item[]) => problems(checkLayout(big, items, [], NO_ERROR));

  it("checks buildings against the well and the driveway", () => {
    expect(clash(rect("house", 0, 0), spot("drilled-well", 2, 2))).toMatchObject([{ status: "fail", verb: "sits on" }]);
    const through = line("driveway", [{ x: -40, y: 0 }, { x: 40, y: 0 }], 3.5);
    expect(clash(rect("house", 0, 0), through)).toMatchObject([{ status: "fail", verb: "blocks" }]);
    expect(clash(rect("house", 0, 0), line("driveway", [{ x: -40, y: 0 }, { x: -5, y: 0 }], 3.5))).toEqual([]);
  });

  it("reports a pair of buildings once, and tells trunk from crown", () => {
    expect(clash(rect("house", 0, 0), rect("house", 4, 0))).toHaveLength(1);
    expect(clash(rect("house", 0, 0), spot("tree", 0, 0, 8))).toMatchObject([{ status: "fail" }]);
    expect(clash(rect("house", 0, 0), spot("tree", 8, 0, 8))).toMatchObject([{ status: "warn", verb: "is under", otherName: "the crown of tree" }]);
    expect(clash(rect("house", 0, 0), spot("tree", 9.1, 0, 8))).toEqual([]);
  });

  it("names only tags that exist", () => {
    const made = new Set(KINDS.flatMap((k) => [...k.tags, ...(k.flags ?? []).flatMap((f) => [f.tagOn, f.tagOff])]));
    for (const c of CLASHES) for (const t of [c.over, c.under]) expect(made.has(t), t).toBe(true);
    for (const t of Object.keys(TAG_NAMES)) expect(made.has(t), t).toBe(true);
  });

  it("catches a building across the notch of an L-shaped lot", () => {
    const l = lot([{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 30 }, { x: 30, y: 30 }, { x: 30, y: 60 }, { x: 0, y: 60 }]);
    expect(problems(checkLayout(l, [rect("house", 30, 30, 30, 4, 135)], [], NO_ERROR))).toMatchObject([{ type: "lot", status: "fail" }]);
    expect(problems(checkLayout(l, [rect("house", 25, 25, 30, 4, 135)], [], NO_ERROR))).toEqual([]);
  });
});

describe("whole layouts", () => {
  const demo = demoProject(standard);
  const site = projectLot(demo);
  const errors = siteErrors(demo, projectFit(demo, site.corners));
  const outcome = (fs: readonly Finding[]) => fs.map((f) => `${f.key} ${f.status} ${f.type === "rule" ? f.link.distance.toFixed(6) : ""}`).sort();

  it("gives the same answer wherever the lot is and whichever way it faces", async () => {
    await fc.assert(
      fc.property(real(0, 6.28), real(-5000, 5000), real(-5000, 5000), fc.constantFrom(...demo.layouts), (a, x, y, layout) => {
        const move = (p: Pt) => turn(p, a, { x, y });
        const moved = (it: Item): Item => {
          if (it.form === "path" || it.form === "area") return { ...it, points: it.points.map(move) };
          return it.form === "rect" ? { ...it, ...move(it), rotation: it.rotation + (a * 180) / Math.PI } : { ...it, ...move(it) };
        };
        const items = [...demo.existing, ...layout.items];
        const here = checkLayout(site, items, demo.packs, errors);
        const there = checkLayout({ ...site, corners: site.corners.map(move) }, items.map(moved), demo.packs, errors);
        expect(outcome(there.findings)).toEqual(outcome(here.findings));
      }),
      { numRuns: RUNS / 15 },
    );
  });

  it("never misses a short distance that a plain double loop finds", async () => {
    const kinds = KINDS.filter((k) => k.form === "rect" || k.form === "point");
    const item = fc.record({ k: fc.constantFrom(...kinds), x: real(-60, 60), y: real(-60, 60), r: real(0, 360) }).map(({ k, x, y, r }) =>
      k.form === "rect" ? rect(k.id, x, y, k.width, k.depth, r) : spot(k.id, x, y, k.width));
    await fc.assert(
      fc.property(fc.array(item, { minLength: 2, maxLength: 7 }), (raw) => {
        const items = raw.map((it, i) => ({ ...it, id: `i${i}` }));
        const want: string[] = [];
        for (const a of items) for (const b of items) for (const r of standard.rules) {
          if (a === b || !r.appliesTo.some((t) => itemTags(a).has(t)) || !r.measuredFrom.some((t) => itemTags(b).has(t))) continue;
          const d = shapeLink(itemShape(a), itemShape(b))?.distance ?? Infinity;
          if (d < r.minDistance - 1e-6) want.push(`${standard.id}/${r.id}:${a.id}:${b.id}`);
        }
        const got = checkLayout(big, items, [standard], NO_ERROR).findings.filter((f) => f.type === "rule" && f.status === "fail").map((f) => f.key);
        expect(got.sort()).toEqual(want.sort());
      }),
      { numRuns: RUNS / 5 },
    );
  });

  it("copes with no lot, no items and no rules, and says when nothing was checked", () => {
    expect(checkLayout(lot([]), [], [], NO_ERROR)).toEqual({ findings: [], clashes: 0, tooClose: 0, undecided: 0, clear: 0, rules: 0, worst: null });
    expect(checkLayout(lot([]), [rect("house", 0, 0)], [standard], NO_ERROR)).toMatchObject({ tooClose: 0, rules: 15 });
    expect(compareLayouts(lot([]), [], [{ id: "a", name: "A", items: [rect("house", 0, 0)] }], [standard], NO_ERROR).layouts[0]?.coverage).toBe(0);
  });

  it("shows a demo that has something to find, and a photo that lines up to under half a metre", () => {
    const c = compareLayouts(site, demo.existing, demo.layouts, demo.packs, errors);
    expect(c.layouts.map((l) => [l.name, l.result.clashes, l.result.tooClose, l.result.undecided, l.result.clear > 0])).toEqual([["House by the road", 0, 2, 1, true], ["House at the back", 0, 0, 0, true], ["House in the middle", 1, 0, 1, true]]);
    expect(demo.current).toBe(demo.layouts[0]?.id);
    const t = lotTraverse(demo);
    expect(t.closure.distance).toBeLessThan(0.02);
    const fit = projectFit(demo, t.corners);
    expect(fit?.worst).toBeGreaterThan(0.05);
    expect(fit?.worst).toBeLessThan(0.5);
    const row = c.rows.find((r) => r.rule.id === "open-surface-water");
    expect(row?.cells.map((x) => x?.status)).toEqual(["undecided", "ok", "ok"]);
  });
});
