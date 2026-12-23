import { parseRulePack, regionFolder, type RulePack } from "../lib/rules";

/**
 * Rule packs that ship with the page: every JSON file in a region folder under rules/. Adding a
 * file there is all it takes. They go through the same checks as a pack opened from a file.
 */
const files = import.meta.glob<unknown>("../../rules/*/**/*.json", { eager: true, import: "default" });

export const SHIPPED_PACKS: readonly RulePack[] = Object.entries(files).map(([path, raw]) => {
  const r = parseRulePack(raw);
  if (!r.ok) throw new Error(`${path}: ${r.errors.join(" ")}`);
  return r.value;
}).sort((a, b) => a.place.localeCompare(b.place, "en") || a.name.localeCompare(b.name, "en"));

/** The demo lot is invented, but the rules it is checked against are real. */
export function demoPack(): RulePack {
  const p = SHIPPED_PACKS.find((q) => q.region && regionFolder(q.region) === "ca/ns") ?? SHIPPED_PACKS[0];
  if (!p) throw new Error("No rule pack was built in.");
  return p;
}
