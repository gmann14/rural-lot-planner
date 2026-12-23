import { describe, expect, it } from "vitest";
import { demoProject } from "../../src/lib/demo";
import { emptyProject, parseItem, parseProject } from "../../src/lib/project";
import { parseRulePack, safeUrl } from "../../src/lib/rules";
import { layOutSheet, PAPERS } from "../../src/lib/sheet";
import { formatArea, formatLength, formatMeasured, formatMinimum, fromUnits, toUnits } from "../../src/lib/units";
import json from "../../src/packs/ns-onsite-sewage-2022.json";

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
      const s = layOutSheet(corners, paper);
      expect(s?.fits).toBe(true);
      for (const c of corners) {
        const p = s?.toPaper(c);
        expect(p?.x).toBeGreaterThan(s?.frame.x ?? NaN);
        expect(p?.y).toBeLessThan((s?.frame.y ?? 0) + (s?.frame.height ?? NaN));
      }
    }
    expect(layOutSheet(corners, PAPERS[0]!)?.scale).toBe(750);
    expect(layOutSheet(corners, PAPERS[0]!, 100)?.fits).toBe(false);
  });
  it("puts one metre at the stated number of millimetres", () => {
    const s = layOutSheet(corners, PAPERS[1]!, 1000)!;
    const a = s.toPaper({ x: 0, y: 0 }), b = s.toPaper({ x: 30, y: 40 });
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(50, 9);
    expect(b.y).toBeLessThan(a.y);
  });
  it("needs a lot", () => expect(layOutSheet([], PAPERS[0]!)).toBeNull());
});

describe("units", () => {
  it("never rounds a short distance up to the minimum", () => {
    expect(formatMeasured(2.9999, "m")).toBe("2.99 m");
    expect(formatMeasured(3, "m")).toBe("3.00 m");
    expect(formatMeasured(Infinity, "m")).toBe("no reading");
  });
  it("converts both ways", () => {
    expect(fromUnits(toUnits(12.3, "ft"), "ft")).toBeCloseTo(12.3, 12);
    expect(formatLength(3.048, "ft")).toBe("10.0 ft");
    expect(formatMinimum(1.5, "m")).toBe("1.5 m");
    expect(formatMinimum(30, "ft")).toBe("30 m (98.4 ft)");
    expect(formatArea(10000, "m")).toContain("1.00 ha");
    expect(formatArea(NaN, "ft")).toBe("no reading");
  });
});
