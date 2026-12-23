import pack from "../packs/ns-onsite-sewage-2022.json";
import { parseRulePack, type RulePack } from "../lib/rules";

/** Rule packs that ship with the page. They go through the same checks as a pack from a file. */
export const STANDARD_PACKS: readonly RulePack[] = [pack].map((raw) => {
  const r = parseRulePack(raw);
  if (!r.ok) throw new Error(r.errors.join("\n"));
  return r.value;
});
