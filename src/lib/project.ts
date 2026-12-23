/** The saved file: one lot, what is on it now, and any number of named layouts. */
import { parseAccuracy, UNKNOWN, type Accuracy, type SiteErrors } from "./accuracy";
import { kindOf, type Item } from "./catalogue";
import type { Lot } from "./check";
import type { Pt } from "./geometry";
import { fitPhoto, type PhotoFit } from "./photo";
import { isRecord, isText, parseRulePack, type Parsed, type RulePack } from "./rules";
import { PAPERS } from "./sheet";
import { runTraverse, type Call, type Traverse } from "./survey";
import type { Units } from "./units";

export const FORMAT = "rural-lot-planner";
export const VERSION = 1;

export interface LotCall extends Call {
  readonly name: string;
  readonly downslope: boolean;
}

/** A clicked point: either a lot corner (by number, from 0) or another place with known coordinates. */
export interface PhotoPoint {
  readonly corner: number | null;
  readonly name: string;
  readonly ground: Pt;
  readonly pixel: Pt;
}

export interface Photo {
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly points: readonly PhotoPoint[];
}

export interface Layout {
  readonly id: string;
  readonly name: string;
  readonly items: readonly Item[];
}

export interface Project {
  readonly format: typeof FORMAT;
  readonly version: typeof VERSION;
  readonly name: string;
  readonly units: Units;
  /** Paper for the printed sheet, by id. */
  readonly paper: string;
  /** The 500 in 1:500, or null for the best fit. */
  readonly scale: number | null;
  /**
   * Which north or map grid the plan's bearings are from, in the reader's own words, printed on the
   * sheet. Everything is drawn flat from the survey's own bearings and distances, so nothing is
   * converted between map projections.
   */
  readonly grid: string;
  /** How well the lot lines are known on the ground. */
  readonly lotAccuracy: Accuracy;
  /** Metres. How far off a planned thing may be when it is set out on site. */
  readonly setOut: number;
  readonly calls: readonly LotCall[];
  readonly photo: Photo | null;
  /** On the ground now, so part of every layout. */
  readonly existing: readonly Item[];
  readonly layouts: readonly Layout[];
  readonly current: string;
  readonly packs: readonly RulePack[];
}

/** What a tape and a string line will do from a known corner. Shown on the Lot tab, where it can be changed. */
const SET_OUT = 0.1;

export function emptyProject(packs: readonly RulePack[] = []): Project {
  return {
    format: FORMAT, version: VERSION, name: "My lot", units: "m", paper: "a4", scale: null, grid: "",
    lotAccuracy: UNKNOWN, setOut: SET_OUT, calls: [], photo: null, existing: [],
    layouts: [{ id: "layout-1", name: "Layout 1", items: [] }], current: "layout-1", packs,
  };
}

export const currentLayout = (p: Project): Layout | undefined => p.layouts.find((l) => l.id === p.current) ?? p.layouts[0];

export const lotTraverse = (p: Project): Traverse => runTraverse(p.calls);

export function projectLot(p: Project, t: Traverse = lotTraverse(p)): Lot {
  // The corners cannot be better than the calls that place them, whatever figure was typed.
  const a = p.lotAccuracy;
  const accuracy = a.metres === null ? a : { ...a, metres: Math.max(a.metres, t.closure.distance) };
  return { corners: t.corners, accuracy, sides: p.calls.map((c, i) => ({ name: c.name || `Side ${i + 1}`, downslope: c.downslope })) };
}

/** Ground position of a clicked point. Corners follow the survey calls if those are corrected later. */
export function photoPairs(photo: Photo, corners: readonly Pt[]): { pixel: Pt; ground: Pt; name: string }[] {
  return photo.points.flatMap((q) => {
    const ground = q.corner === null ? q.ground : corners[q.corner];
    return ground ? [{ pixel: q.pixel, ground, name: q.corner === null ? q.name : `Corner ${q.corner + 1}` }] : [];
  });
}

export function projectFit(p: Project, corners: readonly Pt[]): PhotoFit | null {
  return p.photo ? fitPhoto(photoPairs(p.photo, corners)) : null;
}

export function siteErrors(p: Project, fit: PhotoFit | null): SiteErrors {
  return { photoFit: fit?.checked ? fit.worst : null, setOut: p.setOut };
}

const LIMIT = 1e6;
const num = (v: unknown, min = -LIMIT, max = LIMIT): v is number => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const point = (v: unknown): Pt | null => (isRecord(v) && num(v.x) && num(v.y) ? { x: v.x, y: v.y } : null);

function points(v: unknown, least: number): Pt[] | null {
  if (!Array.isArray(v) || v.length < least || v.length > 5000) return null;
  const out = v.map(point);
  return out.every((p): p is Pt => p !== null) ? out : null;
}

export function parseItem(raw: unknown): Item | null {
  if (!isRecord(raw) || !isText(raw.id, 200) || !raw.id || !isText(raw.kind, 100)) return null;
  const kind = kindOf(raw.kind);
  if (!kind || raw.form !== kind.form) return null;
  const flags: Record<string, boolean> = {};
  for (const f of kind.flags ?? []) {
    const v = isRecord(raw.flags) ? raw.flags[f.id] : undefined;
    flags[f.id] = typeof v === "boolean" ? v : f.initial;
  }
  const base = { id: raw.id, kind: kind.id, name: isText(raw.name, 200) && raw.name.trim() ? raw.name : kind.name, flags, accuracy: parseAccuracy(raw.accuracy) };
  switch (kind.form) {
    case "rect":
      if (!num(raw.x) || !num(raw.y) || !num(raw.width, 0.01, 10000) || !num(raw.depth, 0.01, 10000)) return null;
      return { ...base, form: "rect", x: raw.x, y: raw.y, width: raw.width, depth: raw.depth, rotation: num(raw.rotation) ? raw.rotation : 0 };
    case "point":
      if (!num(raw.x) || !num(raw.y) || !num(raw.width, 0.01, 10000)) return null;
      return { ...base, form: "point", x: raw.x, y: raw.y, width: raw.width };
    case "path": {
      const ps = points(raw.points, 2);
      return ps && num(raw.width, 0.01, 10000) ? { ...base, form: "path", points: ps, width: raw.width } : null;
    }
    case "area": {
      const ps = points(raw.points, 3);
      return ps ? { ...base, form: "area", points: ps } : null;
    }
  }
}

/** Reads a saved file. It may have come from anyone, so every part is checked before it is used. */
export function parseProject(input: unknown): Parsed<Project> {
  if (!isRecord(input) || input.format !== FORMAT) return { ok: false, errors: ["This file was not saved by this planner."] };
  if (input.version !== VERSION) return { ok: false, errors: [`This file is version ${String(input.version).slice(0, 20)}. This planner reads version ${VERSION}.`] };
  const errors: string[] = [];
  const seen = new Set<string>();

  const readItems = (v: unknown, where: string): Item[] => {
    if (!Array.isArray(v)) {
      errors.push(`${where} has no list of items.`);
      return [];
    }
    return v.slice(0, 2000).flatMap((raw: unknown, i) => {
      const item = parseItem(raw);
      if (!item) errors.push(`${where}, item ${i + 1} cannot be read.`);
      else if (seen.has(`${where}\n${item.id}`)) errors.push(`${where} uses the id "${item.id}" twice.`);
      else {
        seen.add(`${where}\n${item.id}`);
        return [item];
      }
      return [];
    });
  };

  const calls = (Array.isArray(input.calls) ? input.calls : []).slice(0, 500).flatMap((c: unknown, i): LotCall[] => {
    if (isRecord(c) && num(c.bearing, 0, 360) && num(c.distance, 0.001, 100000)) {
      return [{ bearing: c.bearing % 360, distance: c.distance, name: isText(c.name, 200) ? c.name : "", downslope: c.downslope === true }];
    }
    errors.push(`Survey call ${i + 1} cannot be read.`);
    return [];
  });

  const existing = readItems(input.existing, "The list of what is there now");
  const layoutIds = new Set<string>();
  const layouts = (Array.isArray(input.layouts) ? input.layouts : []).slice(0, 200).flatMap((l: unknown, i): Layout[] => {
    if (!isRecord(l) || !isText(l.id, 200) || !l.id || layoutIds.has(l.id)) {
      errors.push(`Layout ${i + 1} cannot be read.`);
      return [];
    }
    layoutIds.add(l.id);
    const name = isText(l.name, 200) && l.name.trim() ? l.name : `Layout ${i + 1}`;
    return [{ id: l.id, name, items: readItems(l.items, `Layout "${name}"`) }];
  });
  if (!layouts.length) errors.push("The file has no layouts.");

  const packs = (Array.isArray(input.packs) ? input.packs : []).slice(0, 50).flatMap((raw: unknown): RulePack[] => {
    const r = parseRulePack(raw);
    if (r.ok) return [r.value];
    errors.push(...r.errors);
    return [];
  });

  let photo: Photo | null = null;
  if (input.photo !== null && input.photo !== undefined) {
    photo = parsePhoto(input.photo);
    if (!photo) errors.push("The photo in this file cannot be read.");
  }
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      format: FORMAT, version: VERSION,
      name: isText(input.name, 200) && input.name.trim() ? input.name : "My lot",
      units: input.units === "ft" ? "ft" : "m",
      paper: PAPERS.find((q) => q.id === input.paper)?.id ?? "a4",
      scale: num(input.scale, 1, 1e6) ? input.scale : null,
      grid: isText(input.grid, 200) ? input.grid : "",
      lotAccuracy: parseAccuracy(input.lotAccuracy),
      setOut: num(input.setOut, 0, 100) ? input.setOut : SET_OUT,
      calls, photo, existing, layouts, packs,
      current: isText(input.current, 200) && layoutIds.has(input.current) ? input.current : (layouts[0]?.id ?? ""),
    },
  };
}

function parsePhoto(v: unknown): Photo | null {
  if (!isRecord(v) || !isText(v.src, 60_000_000) || !num(v.width, 1, 50000) || !num(v.height, 1, 50000)) return null;
  // A picture stored in the file, or the demo picture that ships with the page. Never a web address:
  // opening someone else's file must not make the browser call out to their server.
  if (!/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(v.src) && v.src !== DEMO_PHOTO) return null;
  if (!Array.isArray(v.points) || v.points.length > 500) return null;
  const pts = v.points.map((q: unknown): PhotoPoint | null => {
    if (!isRecord(q)) return null;
    const ground = point(q.ground), pixel = point(q.pixel);
    const corner = q.corner === null ? null : num(q.corner, 0, 500) && Number.isInteger(q.corner) ? q.corner : undefined;
    return ground && pixel && corner !== undefined ? { corner, name: isText(q.name, 200) ? q.name : "", ground, pixel } : null;
  });
  if (!pts.every((q): q is PhotoPoint => q !== null)) return null;
  return { src: v.src, width: v.width, height: v.height, points: pts };
}

export const DEMO_PHOTO = "demo-aerial.jpg";
