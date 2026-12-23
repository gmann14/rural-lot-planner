/** Distance rules as data. A rule pack is a JSON file; nothing here knows about any one regulation. */
import { LOT_TAG_NAMES, TAG_NAMES } from "./catalogue";

export type Level = "fail" | "warn";

export interface Source {
  readonly document: string;
  readonly section: string;
  /** When the document was issued, as printed on it. */
  readonly date: string;
  readonly url: string | null;
  /** Whether the number is a legal minimum or only a figure someone chose to work to. */
  readonly basis: "legal-minimum" | "working-figure";
}

export interface Rule {
  readonly id: string;
  /** Tags of the thing being placed. */
  readonly appliesTo: readonly string[];
  /** Tags of the thing the distance is measured from, or a lot line. */
  readonly measuredFrom: readonly string[];
  readonly minDistance: number;
  readonly level: Level;
  readonly source: Source;
  readonly note?: string;
}

export interface RulePack {
  readonly id: string;
  readonly name: string;
  readonly place: string;
  /** When someone last read the numbers against the document. */
  readonly checkedOn: string;
  readonly about: string;
  readonly rules: readonly Rule[];
  /** Requirements in the same document that this pack cannot test. */
  readonly notChecked: readonly string[];
}

export type Parsed<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly errors: string[] };

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const isText = (v: unknown, max = 2000): v is string => typeof v === "string" && v.length <= max;

/** Only web links are allowed, so a shared file cannot carry a script link. */
export function safeUrl(v: unknown): string | null {
  return typeof v === "string" && /^https?:\/\/[^\s"'<>]+$/i.test(v) ? v : null;
}

export function parseRulePack(input: unknown): Parsed<RulePack> {
  const errors: string[] = [];
  if (!isRecord(input)) return { ok: false, errors: ["This is not a rule pack."] };
  for (const key of ["id", "name"] as const) if (!isText(input[key], 200) || !input[key]) errors.push(`The pack has no ${key}.`);
  const rules: Rule[] = [];
  const list = Array.isArray(input.rules) ? input.rules : null;
  if (!list) errors.push("The pack has no list of rules.");
  else if (list.length > 500) errors.push("The pack has more than 500 rules.");
  else {
    const seen = new Set<string>();
    list.forEach((raw: unknown, i) => {
      const r = parseRule(raw);
      if (typeof r === "string") errors.push(`Rule ${i + 1}: ${r}`);
      else if (seen.has(r.id)) errors.push(`Rule ${i + 1}: the id "${r.id}" is used twice.`);
      else {
        seen.add(r.id);
        rules.push(r);
      }
    });
  }
  if (errors.length) return { ok: false, errors };
  const text = (k: string): string => (isText(input[k]) ? input[k] : "");
  return {
    ok: true,
    value: {
      id: text("id"),
      name: text("name"),
      place: text("place"),
      checkedOn: text("checkedOn"),
      about: text("about"),
      rules,
      notChecked: Array.isArray(input.notChecked) ? input.notChecked.filter((s): s is string => isText(s)) : [],
    },
  };
}

function parseRule(raw: unknown): Rule | string {
  if (!isRecord(raw)) return "not a rule.";
  if (!isText(raw.id, 200) || !raw.id) return "it has no id.";
  const tags = (v: unknown, known: (t: string) => boolean): string[] | null =>
    Array.isArray(v) && v.length > 0 && v.every((t): t is string => typeof t === "string" && known(t)) ? v : null;
  const appliesTo = tags(raw.appliesTo, (t) => Object.hasOwn(TAG_NAMES, t));
  if (!appliesTo) return "\"appliesTo\" must list known things.";
  const measuredFrom = tags(raw.measuredFrom, (t) => Object.hasOwn(TAG_NAMES, t) || Object.hasOwn(LOT_TAG_NAMES, t));
  if (!measuredFrom) return "\"measuredFrom\" must list known things or a lot line.";
  const min = raw.minDistance;
  if (typeof min !== "number" || !Number.isFinite(min) || min <= 0 || min > 10000) return "\"minDistance\" must be a number of metres above zero.";
  if (raw.level !== "fail" && raw.level !== "warn") return "\"level\" must be fail or warn.";
  const s = raw.source;
  if (!isRecord(s) || !isText(s.document) || !s.document.trim()) return "it does not name its source document.";
  if (s.basis !== "legal-minimum" && s.basis !== "working-figure") return "the source must say legal-minimum or working-figure.";
  const url = safeUrl(s.url);
  if (s.url !== null && s.url !== undefined && s.url !== "" && !url) return "the source link must start with http:// or https://.";
  if (s.basis === "legal-minimum" && (!url || !isText(s.section) || !s.section.trim() || !isText(s.date) || !s.date.trim())) {
    return "a legal minimum needs a section, a date and a link.";
  }
  return {
    id: raw.id,
    appliesTo,
    measuredFrom,
    minDistance: min,
    level: raw.level,
    source: { document: s.document, section: isText(s.section) ? s.section : "", date: isText(s.date) ? s.date : "", url, basis: s.basis },
    ...(isText(raw.note) && raw.note ? { note: raw.note } : {}),
  };
}

export const tagName = (tag: string): string => TAG_NAMES[tag] ?? LOT_TAG_NAMES[tag] ?? tag;
export const ruleTitle = (r: Rule): string => `${r.appliesTo.map(tagName).join(" or ")} to ${r.measuredFrom.map((t) => tagName(t).toLowerCase()).join(" or ")}`;
