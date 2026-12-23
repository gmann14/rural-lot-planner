/** Checks every rule pack in rules/. A new pack needs no new test: it is picked up from its folder. */
import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { SHIPPED_PACKS } from "../../src/app/packs";
import { LOT_TAG_NAMES, TAG_NAMES } from "../../src/lib/catalogue";
import { parseRulePack, regionFolder } from "../../src/lib/rules";
import { emptyProject } from "../../src/lib/project";
import schema from "../../rules/schema.json";

const files = import.meta.glob<unknown>("../../rules/**/*.json", { eager: true, import: "default" });
const packs = Object.entries(files).map(([path, raw]) => [path.replace("../../rules/", ""), raw] as const).filter(([path]) => path !== "schema.json");
const validate = new Ajv2020({ allErrors: true, strict: true, allowUnionTypes: true }).compile(schema);

describe.each(packs)("rules/%s", (path, raw) => {
  const r = parseRulePack(raw);
  it("follows the schema", () => {
    validate(raw);
    expect(validate.errors ?? []).toEqual([]);
  });
  it("can be read by the page, and sits in the folder for its region under its own id", () => {
    if (!r.ok) throw new Error(r.errors.join("\n"));
    const region = r.value.region;
    expect(region && regionFolder(region)).toBe(path.slice(0, path.lastIndexOf("/")));
    expect(r.value.id).toBe(path.replace(/\.json$/, "").replaceAll("/", "-"));
    if (region) expect(new Intl.DisplayNames("en", { type: "region", fallback: "none" }).of(region.country), "country code").toBeTruthy();
  });
  it("was not checked on a day that has yet to come", () => {
    if (!r.ok) throw new Error(r.errors.join("\n"));
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    for (const rule of r.value.rules) expect(rule.source.checkedOn <= tomorrow, rule.id).toBe(true);
  });
});

describe("the set of packs", () => {
  it("is what the page offers, each id once", () => {
    expect(SHIPPED_PACKS.length).toBe(packs.length);
    expect(new Set(SHIPPED_PACKS.map((p) => p.id)).size).toBe(packs.length);
    expect(packs.map(([p]) => p)).toContain("ca/ns/onsite-sewage-2022.json");
  });
  it("is not loaded into a new lot", () => expect(emptyProject().packs).toEqual([]));
  it("leaves the rest of the code free of any one place", () => {
    const code = import.meta.glob<string>("../../src/**/*.{ts,css}", { eager: true, query: "?raw", import: "default" });
    const text = { ...code, index: readFileSync("index.html", "utf8") };
    expect(Object.keys(text).length).toBeGreaterThan(15);
    // The demo needs one real pack to show, and packs.ts names its folder. Nothing else may.
    for (const [path, source] of Object.entries(text)) expect(source.match(/nova scotia|canad|en-CA|novascotia/gi) ?? [], path).toEqual([]);
  });
});

type Loose = Record<string, unknown>;
interface LoosePack { rules: (Loose & { source: Loose })[]; region: Loose }

describe("the schema", () => {
  const good = packs[0]?.[1];
  const change = (fn: (p: LoosePack, rule: LoosePack["rules"][number]) => void): unknown => {
    const p = structuredClone(good) as LoosePack, rule = p.rules[0];
    if (!rule) throw new Error("The first pack has no rules.");
    fn(p, rule);
    return p;
  };
  it("knows the same things as the page", () => {
    expect([...schema.$defs.thing.enum].sort()).toEqual(Object.keys(TAG_NAMES).sort());
    expect(schema.$defs.rule.properties.measuredFrom.items.anyOf[1]?.enum).toEqual(Object.keys(LOT_TAG_NAMES));
  });
  it.each<[string, Parameters<typeof change>[0]]>([
    ["no source", (_, r) => { Reflect.deleteProperty(r, "source"); }],
    ["no section", (_, r) => { r.source.section = ""; }],
    ["no link", (_, r) => { r.source.url = null; }],
    ["a script link", (_, r) => { r.source.url = "javascript:alert(1)"; }],
    ["no last-checked day", (_, r) => { delete r.source.checkedOn; }],
    ["an unknown basis", (_, r) => { r.source.basis = "hearsay"; }],
    ["an unknown thing", (_, r) => { r.appliesTo = ["castle"]; }],
    ["a distance of zero", (_, r) => { r.minDistance = 0; }],
    ["an unknown unit", (_, r) => { r.unit = "yd"; }],
    ["a bad country", (p) => { p.region.country = "Canada"; }],
  ])("refuses %s, and so does the page", (_, fn) => {
    const bad = change(fn);
    expect(validate(bad)).toBe(false);
    expect(parseRulePack(bad).ok).toBe(false);
  });
});
