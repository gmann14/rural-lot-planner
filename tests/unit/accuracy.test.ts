import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { accuracyParts, afterHandMove, PLANNED, UNKNOWN, uncertaintyBetween, type Accuracy, type SiteErrors } from "../../src/lib/accuracy";
import type { Item } from "../../src/lib/catalogue";
import { checkLayout, type Lot, type RuleFinding } from "../../src/lib/check";
import type { RulePack } from "../../src/lib/rules";
import { errorText, findingText, settleText, summarise } from "../../src/lib/words";
import { real, RUNS } from "./arbitraries";

const survey = (metres: number | null): Accuracy => ({ placed: "survey", metres });
const photo = (metres: number | null): Accuracy => ({ placed: "photo", metres });
const typed = (metres: number | null): Accuracy => ({ placed: "typed", metres });
const site: SiteErrors = { photoFit: 0.4, setOut: 0.1 };

/** One rule: a drilled well stays 15 m from a dug well. Both are points, so distances are easy to check by hand. */
const pack: RulePack = {
  id: "t", name: "t", place: "", region: null, about: "", notChecked: [],
  rules: [{ id: "r", appliesTo: ["drilled-well"], measuredFrom: ["dug-well"], minDistance: 15, unit: "m", level: "fail", source: { document: "d", section: "", date: "", url: null, checkedOn: "", basis: "working-figure" } }],
};
const none: Lot = { corners: [], sides: [], accuracy: UNKNOWN };
const well = (kind: string, name: string, x: number, accuracy?: Accuracy, y = 0): Item => ({ id: name, kind, name, flags: {}, form: "point", x, y, width: 0.0001, ...(accuracy ? { accuracy } : {}) });
function check(distance: number, a: Accuracy | undefined, b: Accuracy | undefined, errors = site): RuleFinding {
  const f = checkLayout(none, [well("drilled-well", "New well", 0, a), well("dug-well", "Old well", distance + 0.0001, b)], [pack], errors).findings[0];
  if (f?.type !== "rule") throw new Error("no rule finding");
  return f;
}

describe("the error of a distance", () => {
  it("adds both ends together", () => {
    expect(uncertaintyBetween(survey(0.05), typed(0.5), site).metres).toBeCloseTo(0.55, 12);
    expect(uncertaintyBetween(PLANNED, PLANNED, site).metres).toBeCloseTo(0.2, 12);
  });
  it("counts the photo fit once when only one end was traced on the photo", () => {
    for (const other of [survey(0.05), PLANNED, typed(0.05)]) {
      const own = other === PLANNED ? site.setOut : 0.05;
      expect(uncertaintyBetween(photo(1), other, site).metres).toBeCloseTo(1 + own + 0.4, 12);
      expect(uncertaintyBetween(other, photo(1), site).metres).toBeCloseTo(1 + own + 0.4, 12);
    }
  });
  it("leaves the photo fit out between two things traced on the same photo", () => {
    const e = uncertaintyBetween(photo(1), photo(0.5), site);
    expect(e.metres).toBeCloseTo(1.5, 12);
    expect(e.samePhoto).toBe(true);
    // So it does not matter there if the fit was never tested.
    expect(uncertaintyBetween(photo(1), photo(0.5), { ...site, photoFit: null }).metres).toBeCloseTo(1.5, 12);
  });
  it("is unknown when any part is unknown, never zero", () => {
    for (const a of [UNKNOWN, survey(null), photo(null), typed(null)]) expect(uncertaintyBetween(a, survey(0), site).metres).toBeNull();
    expect(uncertaintyBetween(photo(1), survey(0), { ...site, photoFit: null }).metres).toBeNull();
    expect(accuracyParts(photo(1), { ...site, photoFit: null }).metres).toBeNull();
    expect(accuracyParts(photo(1), site).metres).toBeCloseTo(1.4, 12);
  });
  it("is lost when a measured thing is dragged, and kept when a planned or traced one is", () => {
    expect([survey(0.1), typed(1), photo(1), PLANNED].map(afterHandMove)).toEqual([UNKNOWN, UNKNOWN, photo(1), PLANNED]);
  });
});

describe("the three results", () => {
  it("are too close, too close to call and clear", () => {
    expect(check(13.9, survey(0), survey(1)).status).toBe("fail");
    expect(check(14.1, survey(0), survey(1)).status).toBe("undecided");
    expect(check(14.8, survey(0), survey(1)).status).toBe("undecided");
    expect(check(15.9, survey(0), survey(1)).status).toBe("undecided");
    expect(check(16, survey(0), survey(1)).status).toBe("ok");
  });
  it("cannot be called when an accuracy is missing, however far apart the two are", () => {
    for (const d of [1, 14.9, 15.1, 400]) expect(check(d, PLANNED, undefined).status).toBe("undecided");
  });

  /**
   * Moves the wells about by every kind of error at once, with one shared shift for whatever was
   * traced on the photo, and looks at where they really end up. Clear must then always be clear, and
   * too close always too close.
   */
  it("hold for any real position the errors allow", () => {
    const metres = real(0, 3);
    const accuracy = fc.oneof(metres.map(survey), metres.map(photo), metres.map(typed), fc.constant(PLANNED));
    const push = fc.record({ angle: real(0, 6.2832), size: real(0, 1) });
    const seen = { ok: 0, fail: 0, undecided: 0, warn: 0 };
    fc.assert(
      fc.property(real(8, 24), accuracy, accuracy, real(0, 2), real(0, 1), push, push, push, (d, a, b, photoFit, setOut, pa, pb, shared) => {
        const errors = { photoFit, setOut };
        const f = check(d, a, b, errors);
        seen[f.status]++;
        const at = (x: number, acc: Accuracy, p: { angle: number; size: number }) => {
          const own = (acc.placed === "planned" ? setOut : (acc.metres ?? 0)) * p.size, fit = acc.placed === "photo" ? photoFit * shared.size : 0;
          return { x: x + own * Math.cos(p.angle) + fit * Math.cos(shared.angle), y: own * Math.sin(p.angle) + fit * Math.sin(shared.angle) };
        };
        const p = at(0, a, pa), q = at(d, b, pb);
        const real_ = Math.hypot(p.x - q.x, p.y - q.y);
        if (f.status === "ok") expect(real_).toBeGreaterThan(15 - 1e-5);
        if (f.status === "fail") expect(real_).toBeLessThan(15 + 1e-5);
      }),
      { numRuns: RUNS },
    );
    for (const n of [seen.ok, seen.fail, seen.undecided]) expect(n).toBeGreaterThan(RUNS / 50);
  });
});

describe("things that nearly touch", () => {
  const box = (kind: string, name: string, x: number, accuracy: Accuracy, width = 10): Item => ({ id: name, kind, name, flags: {}, form: "rect", x, y: 0, width, depth: 10, rotation: 0, accuracy });
  const clash = (a: Item, b: Item, errors = site) => checkLayout(none, [a, b], [], errors).findings[0];
  const lot = (accuracy: Accuracy): Lot => ({ corners: [{ x: 0, y: 0 }, { x: 90, y: 0 }, { x: 90, y: 90 }, { x: 0, y: 90 }], sides: ["South", "East", "North", "West"].map((name) => ({ name, downslope: false })), accuracy });

  it("may overlap when the gap is within the error, and are clear beyond it", () => {
    const at = (gap: number) => clash(box("house", "House", 0, PLANNED), box("outbuilding", "Barn", 10 + gap, survey(0.5)));
    expect(at(-0.01)).toMatchObject({ type: "clash", status: "fail", gap: null });
    expect(at(0)).toMatchObject({ type: "clash", status: "undecided" });
    expect(at(0.59)).toMatchObject({ type: "clash", status: "undecided" });
    expect(at(0.6)).toBeUndefined();
  });
  it("say so with the numbers and what would settle it", () => {
    const f = clash(box("house", "House", 0, PLANNED), box("outbuilding", "Barn", 10.3, survey(0.5)));
    if (!f) throw new Error("nothing found");
    expect(findingText(f, "m")).toBe("House is 0.30 m from Barn, but only good to 0.6 m, so it may overlap");
    expect(settleText(f, "m")).toBe("Measure where Barn is on site, or move House 0.3 m further away.");
    expect(errorText(f, "m")).toBe("Good to 0.6 m: House set out on site 0.1 m, Barn from the survey 0.5 m.");
  });
  it("are left alone when both are planned, or both already there", () => {
    expect(clash(box("house", "House", 0, PLANNED), box("outbuilding", "Garage", 10, PLANNED))).toBeUndefined();
    expect(clash(box("house", "House", 0, typed(1)), box("outbuilding", "Barn", 10.3, survey(1)))).toBeUndefined();
  });
  it("do not include everything on the lot when a position is unknown", () => {
    expect(clash(box("house", "House", 0, PLANNED), box("outbuilding", "Barn", 60, UNKNOWN))).toBeUndefined();
  });
  it("may cross the lot line", () => {
    const at = (x: number, accuracy = survey(0.05)) => checkLayout(lot(accuracy), [{ ...box("house", "House", x + 5, PLANNED), y: 45 } as Item], [], site);
    expect(at(-0.01)).toMatchObject({ clashes: 1, undecided: 0 });
    const near = at(0.1), f = near.findings[0];
    expect(near).toMatchObject({ clashes: 0, undecided: 1, worst: "undecided" });
    expect(summarise(near)).toBe("1 too close to call. No rules are being checked");
    expect(f && findingText(f, "m")).toBe("House is 0.10 m from West, but only good to 0.15 m, so it may cross it");
    expect(f && settleText(f, "m")).toBe("Have West staked by a surveyor, or move House 0.1 m further away.");
    expect(at(0.16).findings).toEqual([]);
  });
  it("still allow a pipe or driveway to end at a building", () => {
    const pipe = (x: number): Item => ({ id: "p", kind: "driveway", name: "Drive", flags: {}, form: "path", points: [{ x: -40, y: 0 }, { x, y: 0 }], width: 0.2, accuracy: photo(1) });
    expect(clash(box("house", "House", 0, PLANNED), pipe(-5.4))).toBeUndefined();
    const past: Item = { ...pipe(0), points: [{ x: -40, y: 5.5 }, { x: 40, y: 5.5 }] } as Item;
    expect(clash(box("house", "House", 0, PLANNED), past)?.status).toBe("undecided");
  });
});

describe("the words", () => {
  it("give the numbers and say what would settle it", () => {
    const f = check(14.8, PLANNED, photo(0.6), { photoFit: 0.3, setOut: 0.1 });
    expect(findingText(f, "m")).toBe("New well to Old well: 14.80 m against a minimum of 15 m, but only good to 1 m");
    expect(errorText(f, "m")).toBe("Good to 1 m: New well set out on site 0.1 m, Old well traced by eye 0.6 m, photo fit 0.3 m.");
    expect(settleText(f, "m")).toBe("Measure where Old well is on site, or move New well 1.2 m further away.");
  });
  it("move it far enough: the suggested distance always makes it clear", () => {
    fc.assert(fc.property(real(13, 17), real(0, 2), real(0, 1), (d, own, photoFit) => {
      const f = check(d, PLANNED, photo(own), { photoFit, setOut: 0.1 });
      if (f.status !== "undecided") return;
      const more = Number(/ ([\d.]+) m further/.exec(settleText(f, "m"))?.[1]);
      expect(check(d + more, PLANNED, photo(own), { photoFit, setOut: 0.1 }).status).toBe("ok");
      expect(more).toBeLessThan(15 - d + own + photoFit + 0.1 + 0.11);
    }), { numRuns: RUNS / 5 });
  });
  it("say how good an unknown position would have to be", () => {
    const f = check(18, PLANNED, UNKNOWN);
    expect(findingText(f, "m")).toContain("nobody has said how accurate that is");
    expect(settleText(f, "m")).toBe("Say how well Old well is placed, or measure where Old well is on site. It is clear if that is good to 2.9 m.");
    expect(check(18, PLANNED, typed(2.9)).status).toBe("ok");
    expect(settleText(check(14, PLANNED, UNKNOWN), "m")).not.toContain("clear if");
    expect(settleText(check(18, PLANNED, photo(1), { photoFit: null, setOut: 0.1 }), "m")).toContain("at least three points on the photo");
  });
  it("ask for a lot line to be staked", () => {
    const square: Lot = { corners: [{ x: 0, y: 0 }, { x: 90, y: 0 }, { x: 90, y: 90 }, { x: 0, y: 90 }], sides: ["Road line", "B", "C", "D"].map((name) => ({ name, downslope: false })), accuracy: survey(1) };
    const line: RulePack = { ...pack, rules: [{ ...pack.rules[0]!, measuredFrom: ["lot-line"], minDistance: 5 }] };
    const f = checkLayout(square, [well("drilled-well", "New well", 45, PLANNED, 5.2)], [line], site).findings[0];
    expect(f?.type === "rule" && settleText(f, "m")).toBe("Have Road line staked by a surveyor, or move New well 1 m further away.");
  });
  it("count undecided checks apart, and never call a layout clear when it is not", () => {
    const sum = (d: number, b: Accuracy, packs = [pack]) => summarise(checkLayout(none, [well("drilled-well", "New well", 0, PLANNED), well("dug-well", "Old well", d, b)], packs, site));
    expect(sum(15.2, survey(1))).toBe("1 too close to call");
    expect(sum(50, UNKNOWN)).toBe("1 too close to call");
    expect(sum(50, survey(1))).toBe("1 clear");
    expect(sum(5, survey(1))).toBe("1 too close");
    expect(sum(5, survey(1), [])).toBe("No rules are being checked");
    expect(summarise(checkLayout(none, [], [pack], site))).toBe("Nothing to check yet");
  });
});
