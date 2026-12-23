/**
 * How well each thing's position is known, and what that does to a distance between two of them.
 *
 * Errors are added together, not combined as a square root. That is simpler to explain and it errs
 * on the safe side. The one error that is not added is the photo's own placement: two things traced
 * on the same photo are both shifted by it, so it does not change the gap between them.
 */

export type PlacedBy = "survey" | "photo" | "typed" | "planned" | "unknown";

/** How a position was found, and the most it could be out by in metres. Null means nobody has said. */
export interface Accuracy {
  readonly placed: PlacedBy;
  readonly metres: number | null;
}

/** Errors that belong to the whole project and not to one thing. */
export interface SiteErrors {
  /** The worst miss of the photo fit. Null when there is no fit, or too few points to test it. */
  readonly photoFit: number | null;
  /** How far off a planned thing may be when it is set out on site. */
  readonly setOut: number;
}

export type ErrorFrom = "survey" | "photo-fit" | "traced" | "typed" | "planned" | "unknown";

export interface ErrorPart {
  readonly from: ErrorFrom;
  readonly metres: number | null;
  /** Which end of the distance it belongs to: the thing checked, or what it is measured from. */
  readonly end: "item" | "other";
}

export interface Uncertainty {
  /** Null when any part is unknown: an unknown error is never counted as zero. */
  readonly metres: number | null;
  readonly parts: readonly ErrorPart[];
  /** True when both ends were traced on the photo, so its placement error was left out. */
  readonly samePhoto: boolean;
}

export const UNKNOWN: Accuracy = { placed: "unknown", metres: null };
export const PLANNED: Accuracy = { placed: "planned", metres: null };

function ownPart(a: Accuracy, end: ErrorPart["end"], site: SiteErrors): ErrorPart {
  switch (a.placed) {
    case "planned": return { from: "planned", metres: site.setOut, end };
    case "photo": return { from: "traced", metres: a.metres, end };
    case "unknown": return { from: "unknown", metres: null, end };
    default: return { from: a.placed, metres: a.metres, end };
  }
}

export function uncertaintyBetween(item: Accuracy, other: Accuracy, site: SiteErrors): Uncertainty {
  const parts = [ownPart(item, "item", site), ownPart(other, "other", site)];
  const samePhoto = item.placed === "photo" && other.placed === "photo";
  if (!samePhoto && item.placed === "photo") parts.push({ from: "photo-fit", metres: site.photoFit, end: "item" });
  if (!samePhoto && other.placed === "photo") parts.push({ from: "photo-fit", metres: site.photoFit, end: "other" });
  let metres: number | null = 0;
  for (const p of parts) metres = metres === null || p.metres === null ? null : metres + p.metres;
  return { metres, parts, samePhoto };
}

/** The whole error of one position on its own, measured against the survey. */
export function accuracyParts(a: Accuracy, site: SiteErrors): Uncertainty {
  const parts = [ownPart(a, "item", site)];
  if (a.placed === "photo") parts.push({ from: "photo-fit", metres: site.photoFit, end: "item" });
  return { metres: parts.some((p) => p.metres === null) ? null : parts.reduce((t, p) => t + (p.metres ?? 0), 0), parts, samePhoto: false };
}

const PLACED: readonly PlacedBy[] = ["survey", "photo", "typed", "planned", "unknown"];

/** Reads an accuracy from a file. Anything missing or odd becomes unknown, never exact. */
export function parseAccuracy(v: unknown): Accuracy {
  if (typeof v !== "object" || v === null) return UNKNOWN;
  const { placed, metres } = v as { placed?: unknown; metres?: unknown };
  const by = PLACED.find((p) => p === placed);
  if (!by || by === "unknown") return UNKNOWN;
  if (by === "planned") return PLANNED;
  return { placed: by, metres: typeof metres === "number" && Number.isFinite(metres) && metres >= 0 && metres <= 1000 ? metres : null };
}

/** A measured position is no longer measured once it has been dragged. A traced one has just been traced again. */
export const afterHandMove = (a: Accuracy): Accuracy => (a.placed === "survey" || a.placed === "typed" ? UNKNOWN : a);
