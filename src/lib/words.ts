/** The sentences for a check, shared by the page and the printed sheet. */
import type { ErrorPart, Uncertainty } from "./accuracy";
import type { CheckResult, Finding } from "./check";
import type { Link } from "./geometry";
import { minMetres, type Rule } from "./rules";
import { formatError, formatMeasured, formatMinimum, fromUnits, toUnits, type Units } from "./units";

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Every result is counted apart, so that undecided checks can never read as a pass. */
export function tally(c: CheckResult): { readonly status: "fail" | "undecided" | "ok"; readonly n: number; readonly text: string }[] {
  return [
    { status: "fail" as const, n: c.tooClose, text: "too close" },
    { status: "undecided" as const, n: c.undecided, text: "too close to call" },
    { status: "ok" as const, n: c.clear, text: "clear" },
  ];
}

export function summarise(c: CheckResult): string {
  const clashes = c.clashes ? count(c.clashes, "clash", "clashes") : "";
  if (!c.rules) {
    const found = [clashes, c.undecided ? `${c.undecided} too close to call` : ""].filter(Boolean).join(", ");
    return `${found ? `${found}. ` : ""}No rules are being checked`;
  }
  const parts = [clashes, ...tally(c).filter((t) => t.n > 0).map((t) => `${t.n} ${t.text}`)].filter(Boolean);
  return parts.length ? parts.join(", ") : "Nothing to check yet";
}

/** The distance behind a finding and how good it is. Null for things that overlap as drawn. */
export function reading(f: Finding): { readonly link: Link; readonly error: Uncertainty; readonly min: number } | null {
  return f.type === "rule" ? { link: f.link, error: f.error, min: minMetres(f.rule) } : f.gap && { ...f.gap, min: 0 };
}

export function resultWord(f: Finding): string {
  if (f.status === "undecided") return "Too close to call";
  if (f.type !== "rule") return f.status === "fail" ? "Clash" : "Clash, as a warning";
  return { fail: "Too close", warn: "Too close, as a warning", ok: "Clear" }[f.status];
}

/** A distance with its error, such as "14.80 m ± 1.1 m". */
export function measuredText({ link, error }: { readonly link: Link; readonly error: Uncertainty }, u: Units): string {
  const m = formatMeasured(link.distance, u);
  if (error.metres === null) return `${m}, accuracy unknown`;
  return error.metres > 0 ? `${m} ± ${formatError(error.metres, u)}` : m;
}

/** The same for a label on the drawing, where there is little room. */
export function shortReading(f: Finding, u: Units): string {
  const r = reading(f);
  if (!r) return "";
  const m = formatMeasured(r.link.distance, u);
  return f.status === "undecided" ? `${m.replace(/ \w+$/, "")} ± ${r.error.metres === null ? "?" : formatError(r.error.metres, u)}` : m;
}

/** True when a check cannot be called only because nobody has given an accuracy. */
export const lacksAccuracy = (f: Finding): boolean => f.type === "rule" && f.error.metres === null;

/** The gap left by the survey calls, in the small unit that suits it. */
export const closureText = (metres: number, u: Units): string => (u === "ft" ? `${toUnits(metres, u).toFixed(2)} ft` : `${(metres * 1000).toFixed(metres < 0.01 ? 1 : 0)} mm`);

export function findingText(f: Finding, u: Units): string {
  if (f.type !== "rule") {
    const why = f.why ? `. ${f.why}` : "";
    if (!f.gap) return `${f.itemName} ${f.verb} ${f.otherName}${why}`;
    return `${f.itemName} is ${formatMeasured(f.gap.link.distance, u)} from ${f.otherName}, but only good to ${formatError(f.gap.error.metres, u)}, so it may ${f.type === "lot" ? "cross it" : "overlap"}${why}`;
  }
  const names = `${f.itemName} to ${f.otherName}`, min = formatMinimum(f.rule, u);
  if (f.status !== "undecided") return `${names}: ${measuredText(f, u)}, ${f.status === "ok" ? "minimum" : "needs"} ${min}`;
  const how = f.error.metres === null ? "but nobody has said how accurate that is" : `but only good to ${formatError(f.error.metres, u)}`;
  return `${names}: ${formatMeasured(f.link.distance, u)} against a minimum of ${min}, ${how}`;
}

const nameOf = (f: Finding, p: ErrorPart): string => (p.end === "item" ? f.itemName : f.otherName);

function partText(f: Finding, p: ErrorPart, u: Units): string {
  const size = formatError(p.metres, u), name = nameOf(f, p);
  switch (p.from) {
    case "survey": return `${name} from the survey ${size}`;
    case "photo-fit": return `photo fit ${size}`;
    case "traced": return `${name} traced by eye ${size}`;
    case "typed": return `${name} by a typed figure ${size}`;
    case "planned": return `${name} set out on site ${size}`;
    case "unknown": return `${name} unknown`;
  }
}

/** Where the error comes from, piece by piece. */
export function errorText(f: Finding, u: Units): string {
  const error = reading(f)?.error;
  if (!error) return "";
  const parts = error.parts.filter((p) => p.metres !== 0).map((p) => partText(f, p, u));
  const total = error.metres === null ? "Accuracy unknown" : `Good to ${formatError(error.metres, u)}`;
  const shared = error.samePhoto ? ". Both were traced on the same photo, so the photo fit does not count" : "";
  return `${total}${parts.length ? `: ${parts.join(", ")}` : ""}${shared}.`;
}

/** What would turn "too close to call" into an answer. */
export function settleText(f: Finding, u: Units): string {
  const r = reading(f);
  if (f.status !== "undecided" || !r) return "";
  const { error, link, min } = r;
  const step = (metres: number, round: (n: number) => number): string => `${Number((round(toUnits(metres, u) * 10) / 10).toFixed(1))} ${u}`;
  const spare = link.distance - min;
  const lotLine = (p: ErrorPart): boolean => p.end === "other" && f.otherId === null;
  const missing = error.parts.find((p) => p.metres === null);
  if (missing) {
    const first = missing.from === "photo-fit"
      ? "Mark at least three points on the photo so that its fit can be tested"
      : `Say how well ${nameOf(f, missing)} is placed`;
    const measure = lotLine(missing) ? "or have it staked by a surveyor" : `or measure where ${nameOf(f, missing)} is on site`;
    const known = error.parts.reduce((t, p) => t + (p.metres ?? 0), 0);
    const room = Math.floor(toUnits(spare - known, u) * 10 + 1e-6);
    return `${first}, ${measure}.${room >= 1 ? ` It is clear if that is good to ${step(fromUnits(room / 10, u), Math.round)}.` : ""}`;
  }
  const worst = error.parts.filter((p) => p.from !== "planned").reduce<ErrorPart | null>((a, b) => (a && (a.metres ?? 0) >= (b.metres ?? 0) ? a : b), null);
  const how = !worst ? "Measure the gap when it is staked out on site"
    : lotLine(worst) ? `Have ${f.otherName} staked by a surveyor`
      : `Measure where ${nameOf(f, worst)} is on site`;
  const mover = error.parts.find((p) => p.from === "planned");
  return `${how}${mover ? `, or move ${nameOf(f, mover)} ${step((error.metres ?? 0) - spare, (n) => Math.ceil(n - 1e-6))} further away` : ""}.`;
}

export function sourceText(r: Rule): string {
  return [r.source.document, r.source.section, r.source.date].filter(Boolean).join(", ");
}
