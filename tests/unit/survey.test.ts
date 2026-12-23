import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { callsFromCorners, formatBearing, parseAngle, parseBearing, parseCalls, runTraverse, type Call } from "../../src/lib/survey";
import { concave, real, RUNS } from "./arbitraries";

/** Area by double meridian distances, the way it was done by hand from a table of calls. */
function dmdArea(calls: readonly Call[]): number {
  let dmd = 0, prevDep = 0, twice = 0;
  for (const c of calls) {
    const dep = c.distance * Math.sin((c.bearing * Math.PI) / 180), lat = c.distance * Math.cos((c.bearing * Math.PI) / 180);
    dmd += prevDep + dep;
    prevDep = dep;
    twice += dmd * lat;
  }
  return Math.abs(twice) / 2;
}

describe("bearings", () => {
  it.each([
    ["123.5", 123.5], ["123°30'15\"", 123 + 30 / 60 + 15 / 3600], ["123-30-15", 123 + 30 / 60 + 15 / 3600], ["123 30 15", 123 + 30 / 60 + 15 / 3600],
    ["N 45 E", 45], ["n45°30'e", 45.5], ["S 45 E", 135], ["S 45°W", 225], ["N 45 W", 315], ["N 0 E", 0], ["S 90-00-00 E", 90], ["360", 0],
    ["N 12°30’15” E", 12 + 30 / 60 + 15 / 3600],
  ])("reads %s", (text, want) => expect(parseBearing(text)).toBeCloseTo(want, 9));

  it.each(["", "north", "N 95 E", "N 45", "361", "45°61'", "45°10'75\"", "45.5°30'", "-10", "N -5 E", "NaN", "1e3"])("refuses %j", (text) =>
    expect(parseBearing(text)).toBeNull());

  it("comes back the same, to half a second, after printing and reading", async () => {
    await fc.assert(
      fc.property(real(0, 360), fc.constantFrom("quadrant" as const, "circle" as const), (b, style) => {
        const back = parseBearing(formatBearing(b, style));
        expect(back).not.toBeNull();
        const off = Math.abs((back ?? 0) - b);
        expect(Math.min(off, 360 - off)).toBeLessThanOrEqual(0.5 / 3600 + 1e-9);
      }),
      { numRuns: RUNS },
    );
  });

  it("does not print 60 seconds", () => {
    expect(formatBearing(89.99999)).toBe("N 90°00'00\" E");
    expect(formatBearing(12.9999999)).toBe("N 13°00'00\" E");
    expect(formatBearing(359.99999)).toBe("N 0°00'00\" E");
    expect(parseAngle("12°")).toBe(12);
  });
});

describe("pasted calls", () => {
  it("reads common styles and reports the lines it cannot", () => {
    const r = parseCalls("N 6°10'00\" W, 132.26\n\nS 87-34-10 W   139.13 m\n95.5\t40\nroad curve\nN 10 E 0");
    expect(r.calls.map((c) => c.distance)).toEqual([132.26, 139.13, 40]);
    expect(r.calls[0]?.bearing).toBeCloseTo(353.8333, 3);
    expect(r.errors).toEqual([{ line: 5, text: "road curve" }, { line: 6, text: "N 10 E 0" }]);
  });
  it("converts feet", () => expect(parseCalls("N 10 E 100", 0.3048).calls[0]?.distance).toBeCloseTo(30.48));
  it("takes nothing from nothing", () => expect(parseCalls("  \n ")).toEqual({ calls: [], errors: [] }));
});

describe("traverse", () => {
  it("gives back the lot and its area, checked by double meridian distances", async () => {
    await fc.assert(
      fc.property(concave(100), (corners) => {
        const calls = callsFromCorners(corners);
        const t = runTraverse(calls, corners[0]);
        expect(t.closure.distance).toBeLessThan(1e-9);
        expect(t.problem).toBeNull();
        t.corners.forEach((p, i) => expect(Math.hypot(p.x - (corners[i]?.x ?? NaN), p.y - (corners[i]?.y ?? NaN))).toBeLessThan(1e-9));
        expect(t.area / dmdArea(calls)).toBeCloseTo(1, 9);
      }),
      { numRuns: RUNS / 3 },
    );
  });

  it("closes to within rounding when calls are rounded as on a plan", async () => {
    await fc.assert(
      fc.property(concave(100), (corners) => {
        const calls = callsFromCorners(corners).map((c) => ({ bearing: parseBearing(formatBearing(c.bearing)) ?? 0, distance: Math.round(c.distance * 1000) / 1000 }));
        const t = runTraverse(calls, corners[0]);
        // Half a millimetre and half a second per side, at worst all in one direction.
        const limit = calls.reduce((s, c) => s + 0.0005 + (c.distance * 0.5 * Math.PI) / (180 * 3600), 0);
        expect(t.closure.distance).toBeLessThanOrEqual(limit + 1e-9);
      }),
      { numRuns: RUNS / 3 },
    );
  });

  it("reports a known error and shares it out by length", () => {
    // A 100 by 50 rectangle whose last side is 0.3 m short.
    const t = runTraverse([{ bearing: 0, distance: 50 }, { bearing: 90, distance: 100 }, { bearing: 180, distance: 50 }, { bearing: 270, distance: 99.7 }]);
    expect(t.closure.distance).toBeCloseTo(0.3, 9);
    expect(t.closure.east).toBeCloseTo(0.3, 9);
    expect(t.precision).toBeCloseTo(299.7 / 0.3, 6);
    expect(t.corners[1]?.x).toBeCloseTo((-0.3 * 50) / 299.7, 9);
    expect(t.problem).toMatch(/do not close well/);
  });

  it("explains lots it cannot use", () => {
    expect(runTraverse([]).problem).toMatch(/at least three/);
    expect(runTraverse([]).area).toBe(0);
    const bow = callsFromCorners([{ x: 0, y: 0 }, { x: 40, y: 40 }, { x: 40, y: 0 }, { x: 0, y: 40 }]);
    expect(runTraverse(bow).problem).toMatch(/crosses itself/);
  });
});
