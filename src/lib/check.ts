/**
 * Checks one layout. The result depends only on the lot, the items and the rules. What the map is
 * showing is not an input, so hiding a layer cannot hide a problem.
 */
import { uncertaintyBetween, type Accuracy, type SiteErrors, type Uncertainty } from "./accuracy";
import { accuracyOf, crownShape, itemShape, itemTags, kindOf, LOT_LINE, LOT_LINE_DOWNSLOPE, type Item } from "./catalogue";
import { CLASHES } from "./clashes";
import { area, edges, insideLot, linkToSegment, shapeLink, shapesOverlap, TOUCH, type Link, type Pt, type Shape } from "./geometry";
import { minMetres, type Level, type Rule, type RulePack } from "./rules";

export interface Lot {
  readonly corners: readonly Pt[];
  readonly sides: readonly { readonly name: string; readonly downslope: boolean }[];
  readonly accuracy: Accuracy;
}

interface FindingBase {
  readonly key: string;
  readonly itemId: string;
  readonly otherId: string | null;
  /**
   * For a rule: "fail" and "warn" are too close, "ok" is clear, and "undecided" is too close to call,
   * because the minimum falls within the error of the distance. A clash is only ever fail or warn.
   */
  readonly status: Level | "undecided" | "ok";
  readonly itemName: string;
  readonly otherName: string;
}
export interface ClashFinding extends FindingBase {
  readonly type: "clash" | "lot";
  readonly verb: string;
  readonly why: string | null;
}
export interface RuleFinding extends FindingBase {
  readonly type: "rule";
  readonly rule: Rule;
  readonly packId: string;
  readonly link: Link;
  readonly error: Uncertainty;
}
export type Finding = ClashFinding | RuleFinding;

export interface CheckResult {
  readonly findings: readonly Finding[];
  readonly clashes: number;
  /** The three results of a rule check, counted apart. */
  readonly tooClose: number;
  readonly undecided: number;
  readonly clear: number;
  /** How many rules were loaded. With none, a layout with no findings has not been checked at all. */
  readonly rules: number;
  /** The most serious result, or null when there is nothing to report on. */
  readonly worst: Finding["status"] | null;
}

interface Placed {
  readonly item: Item;
  readonly shape: Shape;
  readonly tags: ReadonlySet<string>;
}

const ORDER = { fail: 0, warn: 1, undecided: 2, ok: 3 } as const;

export function checkLayout(lot: Lot, items: readonly Item[], packs: readonly RulePack[], site: SiteErrors): CheckResult {
  const placed: Placed[] = items.map((item) => ({ item, shape: itemShape(item), tags: itemTags(item) })).filter((p) => p.shape.points.length > 0);
  const findings: Finding[] = [];

  if (lot.corners.length > 2) {
    for (const p of placed) {
      if (kindOf(p.item.kind)?.mayLeaveLot || insideLot(p.shape, lot.corners)) continue;
      findings.push({
        type: "lot", key: `lot:${p.item.id}`, itemId: p.item.id, otherId: null, status: "fail",
        itemName: p.item.name, otherName: "the lot line", verb: "crosses", why: null,
      });
    }
  }

  placed.forEach((a, i) => {
    placed.forEach((b, j) => {
      if (i === j) return;
      const hit = worstClash(a, b, j < i);
      if (hit) findings.push(hit);
    });
  });

  for (const pack of packs) {
    for (const rule of pack.rules) {
      for (const a of placed) {
        if (!rule.appliesTo.some((t) => a.tags.has(t))) continue;
        const line = nearestLotLine(a, rule, lot);
        if (line) findings.push(ruleFinding(pack, rule, a, null, line.name, line.link, uncertaintyBetween(accuracyOf(a.item), lot.accuracy, site)));
        for (const b of placed) {
          if (a === b || !rule.measuredFrom.some((t) => b.tags.has(t))) continue;
          const link = shapeLink(a.shape, b.shape);
          if (link) findings.push(ruleFinding(pack, rule, a, b.item.id, b.item.name, link, uncertaintyBetween(accuracyOf(a.item), accuracyOf(b.item), site)));
        }
      }
    }
  }

  findings.sort((p, q) => ORDER[p.status] - ORDER[q.status] || shortfall(q) - shortfall(p));
  const count = (test: (f: Finding) => boolean): number => findings.filter(test).length;
  return {
    findings,
    clashes: count((f) => f.type !== "rule"),
    tooClose: count((f) => f.type === "rule" && (f.status === "fail" || f.status === "warn")),
    undecided: count((f) => f.status === "undecided"),
    clear: count((f) => f.type === "rule" && f.status === "ok"),
    rules: packs.reduce((t, p) => t + p.rules.length, 0),
    worst: findings[0]?.status ?? null,
  };
}

/** Clashes sort ahead of short distances, and the shortest distances first. */
const shortfall = (f: Finding): number => (f.type === "rule" ? minMetres(f.rule) - f.link.distance : Number.MAX_SAFE_INTEGER);

/** The most serious clash between two things. `seen` skips same-kind pairs already reported the other way round. */
function worstClash(a: Placed, b: Placed, seen: boolean): ClashFinding | null {
  let worst: ClashFinding | null = null;
  for (const c of CLASHES) {
    if (!a.tags.has(c.over) || !b.tags.has(c.under) || (seen && a.tags.has(c.under) && b.tags.has(c.over))) continue;
    const under = c.crown ? crownShape(b.item) : b.shape;
    if (!under || !shapesOverlap(a.shape, under)) continue;
    if (c.endsAllowed && endsAt(b.shape, a.shape)) continue;
    if (worst && (worst.status === "fail" || c.level === "warn")) continue;
    worst = {
      type: "clash", key: `clash:${a.item.id}:${b.item.id}`, itemId: a.item.id, otherId: b.item.id, status: c.level,
      itemName: a.item.name, otherName: b.item.name, verb: c.verb, why: c.why ?? null,
    };
  }
  return worst;
}

function endsAt(path: Shape, building: Shape): boolean {
  if (path.core !== "line") return false;
  return [path.points[0], path.points.at(-1)].some((p) => {
    if (!p) return false;
    const l = shapeLink({ core: "point", points: [p], radius: path.radius }, building);
    return !!l && l.distance === 0;
  });
}

function nearestLotLine(a: Placed, rule: Rule, lot: Lot): { link: Link; name: string } | null {
  const any = rule.measuredFrom.includes(LOT_LINE);
  if (!any && !rule.measuredFrom.includes(LOT_LINE_DOWNSLOPE)) return null;
  let best: { link: Link; name: string } | null = null;
  edges(lot.corners, true).forEach((side, i) => {
    if (!any && !lot.sides[i]?.downslope) return;
    const link = linkToSegment(a.shape, side);
    if (link && (!best || link.distance < best.link.distance)) best = { link, name: lot.sides[i]?.name || `Side ${i + 1}` };
  });
  return best;
}

function ruleFinding(pack: RulePack, rule: Rule, a: Placed, otherId: string | null, otherName: string, link: Link, error: Uncertainty): RuleFinding {
  return {
    type: "rule", key: `${pack.id}/${rule.id}:${a.item.id}:${otherId ?? "lot"}`, itemId: a.item.id, otherId, itemName: a.item.name, otherName,
    status: judge(link.distance, minMetres(rule), error.metres) ?? rule.level,
    rule, packId: pack.id, link, error,
  };
}

/** Null when it is too close even at the far end of the error. An unknown error settles nothing. */
function judge(distance: number, min: number, error: number | null): "ok" | "undecided" | null {
  if (error === null) return "undecided";
  if (distance - error >= min - TOUCH) return "ok";
  return distance + error < min - TOUCH ? null : "undecided";
}

export interface LayoutSummary {
  readonly id: string;
  readonly name: string;
  readonly result: CheckResult;
  readonly builtArea: number;
  readonly coverage: number;
  readonly drivewayLength: number;
}

export interface Comparison {
  readonly layouts: readonly LayoutSummary[];
  /** One row per rule that applied to any layout, with each layout's most serious result, or the shortest distance among equals. */
  readonly rows: readonly { readonly rule: Rule; readonly key: string; readonly cells: readonly (RuleFinding | null)[] }[];
}

export function compareLayouts(
  lot: Lot,
  shared: readonly Item[],
  layouts: readonly { readonly id: string; readonly name: string; readonly items: readonly Item[] }[],
  packs: readonly RulePack[],
  site: SiteErrors,
): Comparison {
  const lotArea = area(lot.corners);
  const summaries = layouts.map(({ id, name, items }): LayoutSummary => {
    const all = [...shared, ...items];
    const result = checkLayout(lot, all, packs, site);
    const builtArea = all.reduce((t, it) => t + (it.form === "rect" && itemTags(it).has("structure") ? it.width * it.depth : 0), 0);
    const drivewayLength = all.reduce(
      (t, it) => t + (it.form === "path" && itemTags(it).has("driven") ? edges(it.points, false).reduce((s, [a, b]) => s + Math.hypot(a.x - b.x, a.y - b.y), 0) : 0), 0);
    return { id, name, result, builtArea, coverage: lotArea > 0 ? builtArea / lotArea : 0, drivewayLength };
  });
  const rows = packs.flatMap((pack) =>
    pack.rules.map((rule) => ({
      rule,
      key: `${pack.id}/${rule.id}`,
      cells: summaries.map((s) => {
        // The findings are already in order, most serious first and then shortest.
        return s.result.findings.find((f): f is RuleFinding => f.type === "rule" && f.packId === pack.id && f.rule.id === rule.id) ?? null;
      }),
    })),
  ).filter((r) => r.cells.some(Boolean));
  return { layouts: summaries, rows };
}
