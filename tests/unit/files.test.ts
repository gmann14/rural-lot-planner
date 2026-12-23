import { describe, expect, it } from "vitest";
import { parseAccuracy, UNKNOWN } from "../../src/lib/accuracy";
import { demoProject } from "../../src/lib/demo";
import { emptyProject, parseItem, parseProject } from "../../src/lib/project";
import { minMetres, parseRulePack, safeUrl } from "../../src/lib/rules";
import { layOutSheet, PAPERS, SCALES, scaleName } from "../../src/lib/sheet";
import { formatArea, formatError, formatLength, formatMeasured, formatMinimum, fromUnits, toUnits } from "../../src/lib/units";
import json from "../../rules/ca/ns/onsite-sewage-2022.json";

const parsed = parseRulePack(json);
if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
const demo = demoProject(parsed.value);
const copy = () => JSON.parse(JSON.stringify(demo));
const errors = (v: unknown): string => {
  const r = parseProject(v);
  return r.ok ? "" : r.errors.join(" ");
};

describe("saved files", () => {
  it("come back exactly as saved", () => {
    const r = parseProject(copy());
    expect(r).toEqual({ ok: true, value: demo });
    expect(parseProject(JSON.parse(JSON.stringify(emptyProject())))).toEqual({ ok: true, value: emptyProject() });
  });

  it.each([null, undefined, 3, "x", [], {}, { format: "other" }])("refuse %j", (v) => expect(errors(v)).toMatch(/not saved by this planner/));

  it("say which part is wrong", () => {
    expect(errors({ ...copy(), version: 2 })).toMatch(/version 2/);
    expect(errors({ ...copy(), layouts: [] })).toMatch(/no layouts/);
    const bad = copy();
    bad.layouts[1].items[0].x = "12";
    expect(errors(bad)).toMatch(/Layout "House at the back", item 1 cannot be read/);
    const call = copy();
    call.calls[2].distance = -1;
    expect(errors(call)).toMatch(/Survey call 3/);
    const twice = copy();
    twice.existing.push(twice.existing[0]);
    expect(errors(twice)).toMatch(/twice/);
  });

  it("keep each accuracy, and read a missing or odd one as unknown", () => {
    const r = parseProject(copy());
    expect(r.ok && r.value.existing[0]?.accuracy).toEqual({ placed: "photo", metres: 1 });
    for (const accuracy of [undefined, null, 0, "exact", { placed: "exact", metres: 0 }, { metres: 0 }]) {
      const bad = copy();
      bad.existing[0].accuracy = accuracy;
      bad.lotAccuracy = accuracy;
      const q = parseProject(bad);
      expect(q.ok && [q.value.existing[0]?.accuracy, q.value.lotAccuracy], JSON.stringify(accuracy)).toEqual([UNKNOWN, UNKNOWN]);
    }
    for (const metres of [-1, "1", null, Infinity]) expect(parseAccuracy({ placed: "survey", metres })).toEqual({ placed: "survey", metres: null });
  });

  it("start with no rules, no country and nothing claimed about the lot", () => {
    expect(emptyProject()).toMatchObject({ packs: [], grid: "", scale: null, lotAccuracy: UNKNOWN });
    expect(parseProject({ ...copy(), paper: "napkin", scale: -5 })).toMatchObject({ ok: true, value: { paper: "a4", scale: null } });
  });

  it("refuse photos that would load from the web", () => {
    for (const src of ["https://example.com/a.png", "//example.com/a.png", "data:image/svg+xml;base64,AAAA", "data:text/html;base64,AAAA", "../secret.jpg"]) {
      expect(errors({ ...copy(), photo: { ...copy().photo, src } }), src).toMatch(/photo/);
    }
    expect(errors({ ...copy(), photo: { ...copy().photo, src: "data:image/png;base64,iVBORw0KGgo=" } })).toBe("");
  });

  it("drop items of an unknown kind or shape", () => {
    expect(parseItem({ id: "a", kind: "toString", form: "rect" })).toBeNull();
    expect(parseItem({ id: "a", kind: "house", form: "rect", x: 0, y: 0, width: 0, depth: 5 })).toBeNull();
    expect(parseItem({ id: "a", kind: "driveway", form: "path", width: 3, points: [{ x: 0, y: 0 }] })).toBeNull();
    expect(parseItem({ id: "a", kind: "house", form: "rect", x: 0, y: 0, width: 5, depth: 5, flags: { foundationDrain: "yes", other: true } })).toMatchObject({ name: "House", rotation: 0, flags: { foundationDrain: true } });
  });
});

describe("rule packs", () => {
  const withRule = (change: Record<string, unknown>) => {
    const rule = { ...json.rules[0], ...change };
    const r = parseRulePack({ ...json, rules: [rule] });
    return r.ok ? "" : r.errors.join(" ");
  };
  it("insist on a source", () => {
    expect(withRule({})).toBe("");
    expect(withRule({ source: undefined })).toMatch(/source document/);
    expect(withRule({ source: { ...json.rules[0]?.source, basis: "someone said" } })).toMatch(/legal-minimum or working-figure/);
    expect(withRule({ source: { ...json.rules[0]?.source, url: null } })).toMatch(/needs a section, a date and a link/);
    expect(withRule({ source: { document: "My own guess", basis: "working-figure" } })).toBe("");
  });
  it("need the day each legal minimum was last checked", () => {
    const { checkedOn: _, ...rest } = json.rules[0]!.source;
    expect(withRule({ source: rest })).toMatch(/last checked/);
    for (const checkedOn of ["June 2022", "2026-02-30", 20260101]) expect(withRule({ source: { ...rest, checkedOn } })).toMatch(/checkedOn/);
  });
  it("take metres or feet, and nothing else", () => {
    const r = parseRulePack({ ...json, rules: [{ ...json.rules[0], minDistance: 50, unit: "ft" }] });
    expect(r.ok && minMetres(r.value.rules[0]!)).toBeCloseTo(15.24, 12);
    expect(withRule({ unit: "yards" })).toMatch(/unit/);
  });
  it("refuse bad distances, unknown things and script links", () => {
    for (const minDistance of [0, -1, "3", null, Infinity]) expect(withRule({ minDistance })).toMatch(/minDistance/);
    expect(withRule({ appliesTo: ["castle"] })).toMatch(/appliesTo/);
    expect(withRule({ appliesTo: ["constructor"] })).toMatch(/appliesTo/);
    expect(withRule({ measuredFrom: [] })).toMatch(/measuredFrom/);
    expect(withRule({ source: { document: "x", basis: "working-figure", url: "javascript:alert(1)" } })).toMatch(/must start with http/);
    expect(safeUrl("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(safeUrl("https://example.com/\"onclick")).toBeNull();
  });
  it("refuse repeated ids and things that are not packs", () => {
    expect(parseRulePack({ ...json, rules: [json.rules[0], json.rules[0]] }).ok).toBe(false);
    for (const v of [null, [], "x", { id: "a", name: "b" }]) expect(parseRulePack(v).ok).toBe(false);
  });
});

describe("sheet", () => {
  const corners = [{ x: -10, y: 5 }, { x: 140, y: 0 }, { x: 130, y: 90 }];
  it("picks the largest round scale that fits, and keeps every corner in the frame", () => {
    for (const paper of PAPERS) {
      const s = layOutSheet(corners, paper, "m");
      expect(s?.fits).toBe(true);
      for (const c of corners) {
        const p = s?.toPaper(c);
        expect(p?.x).toBeGreaterThan(s?.frame.x ?? NaN);
        expect(p?.y).toBeLessThan((s?.frame.y ?? 0) + (s?.frame.height ?? NaN));
      }
    }
    expect(layOutSheet(corners, PAPERS[0]!, "m")?.scale).toBe(750);
    expect(layOutSheet(corners, PAPERS[0]!, "m", 100)?.fits).toBe(false);
  });
  it("puts one metre at the stated number of millimetres", () => {
    const s = layOutSheet(corners, PAPERS[1]!, "m", 1000)!;
    const a = s.toPaper({ x: 0, y: 0 }), b = s.toPaper({ x: 30, y: 40 });
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(50, 9);
    expect(b.y).toBeLessThan(a.y);
  });
  it("uses engineer's scales in feet, and names them that way", () => {
    const s = layOutSheet(corners, PAPERS[0]!, "ft")!;
    expect(s.scale).toBe(720);
    expect(scaleName(s.scale, "ft")).toBe("1 in = 60 ft (1:720)");
    expect(scaleName(500, "m")).toBe("1:500");
    expect(SCALES.ft.every((x) => x % 12 === 0)).toBe(true);
    expect(s.bar).toEqual({ ground: 100, paper: expect.closeTo(25.4 * (100 / 60), 9) });
  });
  it("needs a lot", () => expect(layOutSheet([], PAPERS[0]!, "m")).toBeNull());
});

describe("units", () => {
  it("never rounds a short distance up to the minimum", () => {
    expect(formatMeasured(2.9999, "m")).toBe("2.99 m");
    expect(formatMeasured(3, "m")).toBe("3.00 m");
    expect(formatMeasured(Infinity, "m")).toBe("no reading");
  });
  it("never shows an error smaller than it is, or an unknown one as zero", () => {
    expect(formatError(1.01, "m")).toBe("1.1 m");
    expect(formatError(0.101, "m")).toBe("0.11 m");
    expect(formatError(1, "m")).toBe("1 m");
    expect(formatError(null, "m")).toBe("unknown");
  });
  it("converts both ways", () => {
    expect(fromUnits(toUnits(12.3, "ft"), "ft")).toBeCloseTo(12.3, 12);
    expect(formatLength(3.048, "ft")).toBe("10.0 ft");
    expect(formatMinimum({ minDistance: 1.5, unit: "m" }, "m")).toBe("1.5 m");
    expect(formatMinimum({ minDistance: 30, unit: "m" }, "ft")).toBe("30 m (98.4 ft)");
    expect(formatMinimum({ minDistance: 50, unit: "ft" }, "m")).toBe("50 ft (15.24 m)");
    expect(formatArea(10000, "m")).toContain("1.00 ha");
    expect(formatArea(NaN, "ft")).toBe("no reading");
  });
});
