/** Survey calls: reading bearings, running the traverse, and reporting how well it closes. */
import { add, area, isSimple, type Pt } from "./geometry";

export interface Call {
  /** Clockwise degrees from north, 0 to 360. */
  readonly bearing: number;
  /** Metres. */
  readonly distance: number;
}

const NUM = String.raw`(\d+(?:\.\d+)?)`;
const DMS = new RegExp(`^${NUM}(?:[°d:\\s-]+${NUM}(?:['m:\\s-]+${NUM})?)?[°"'s\\s]*$`, "i");

/** Reads "123.5", "123°30'15\"" or "123-30-15". Returns null for anything it cannot read. */
export function parseAngle(text: string): number | null {
  const clean = text.trim().replace(/[′’‘]/g, "'").replace(/[″”“]/g, '"').replace(/º|˚/g, "°");
  const m = DMS.exec(clean);
  if (!m?.[1]) return null;
  const deg = Number(m[1]);
  const min = m[2] === undefined ? 0 : Number(m[2]);
  const sec = m[3] === undefined ? 0 : Number(m[3]);
  if (min >= 60 || sec >= 60) return null;
  if (m[2] !== undefined && !Number.isInteger(deg)) return null;
  if (m[3] !== undefined && !Number.isInteger(min)) return null;
  return deg + min / 60 + sec / 3600;
}

/**
 * Reads a bearing either as a full circle from north ("123°30'15\"") or as a quadrant bearing
 * ("S 56-29-45 E"). Returns clockwise degrees from north, or null.
 */
export function parseBearing(text: string): number | null {
  const m = /^\s*([NS])\s*(.*?)\s*([EW])\s*$/i.exec(text);
  if (!m) {
    const a = parseAngle(text);
    return a === null || a > 360 ? null : a % 360;
  }
  const a = parseAngle(m[2] ?? "");
  if (a === null || a > 90) return null;
  const north = m[1]?.toUpperCase() === "N";
  const east = m[3]?.toUpperCase() === "E";
  const az = north ? (east ? a : 360 - a) : east ? 180 - a : 180 + a;
  return az % 360;
}

export function formatDms(degrees: number): string {
  const total = Math.round(degrees * 3600);
  const d = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  return `${d}°${String(m).padStart(2, "0")}'${String(s).padStart(2, "0")}"`;
}

export function formatBearing(bearing: number, style: "quadrant" | "circle" = "quadrant"): string {
  // Round to a whole second first, so 89.99999° does not print as 90° in the wrong quadrant.
  const sec = ((Math.round(bearing * 3600) % 1296000) + 1296000) % 1296000;
  const az = sec / 3600;
  if (style === "circle") return formatDms(az);
  if (az <= 90) return `N ${formatDms(az)} E`;
  if (az <= 180) return `S ${formatDms(180 - az)} E`;
  if (az <= 270) return `S ${formatDms(az - 180)} W`;
  return `N ${formatDms(360 - az)} W`;
}

export interface PastedCalls {
  readonly calls: Call[];
  readonly errors: { readonly line: number; readonly text: string }[];
}

/** Reads one call per line: a bearing, then a distance as the last number on the line. */
export function parseCalls(text: string, metresPerUnit = 1): PastedCalls {
  const calls: Call[] = [];
  const errors: { line: number; text: string }[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const m = /^(.*?)[\s,;]+(\d+(?:\.\d+)?)\s*(?:m|ft|feet|metres|meters|')?\.?$/i.exec(line);
    const bearing = m?.[1] === undefined ? null : parseBearing(m[1].replace(/[,;]+$/, ""));
    const distance = Number(m?.[2]);
    if (bearing === null || !(distance > 0)) errors.push({ line: i + 1, text: line });
    else calls.push({ bearing, distance: distance * metresPerUnit });
  });
  return { calls, errors };
}

export interface Traverse {
  /** Lot corners, with the closure error shared out along the sides. */
  readonly corners: Pt[];
  /** How far the last call lands from the first corner, as given. */
  readonly closure: { readonly east: number; readonly north: number; readonly distance: number };
  readonly length: number;
  /** Length walked per metre of error. Infinity for a perfect close. */
  readonly precision: number;
  readonly area: number;
  readonly problem: string | null;
}

/** Below this precision the calls probably hold a typing mistake. */
export const POOR_PRECISION = 1000;

/**
 * Runs the calls from `start`. A real plan is rounded, so the last call lands a few millimetres off
 * the first corner. That error is reported, then shared along the sides in proportion to their
 * length (the compass rule), so that no single side carries all of it.
 */
export function runTraverse(calls: readonly Call[], start: Pt = { x: 0, y: 0 }): Traverse {
  const raw: Pt[] = [start];
  const along: number[] = [0];
  let p = start;
  let length = 0;
  for (const c of calls) {
    const a = (c.bearing * Math.PI) / 180;
    p = add(p, { x: c.distance * Math.sin(a), y: c.distance * Math.cos(a) });
    length += c.distance;
    raw.push(p);
    along.push(length);
  }
  const east = p.x - start.x, north = p.y - start.y;
  const distance = Math.hypot(east, north);
  const corners = raw.slice(0, -1).map((q, i) => {
    const share = length > 0 ? (along[i] ?? 0) / length : 0;
    return { x: q.x - east * share, y: q.y - north * share };
  });
  const precision = distance < 1e-9 ? Infinity : length / distance;
  let problem: string | null = null;
  if (calls.length < 3) problem = "A lot needs at least three calls.";
  else if (!isSimple(corners)) problem = "These calls make an outline that crosses itself. Check for a bearing that points the wrong way.";
  else if (precision < POOR_PRECISION) {
    problem = "The calls do not close well. One of them is probably mistyped: check each bearing and distance against the plan.";
  }
  return { corners, closure: { east, north, distance }, length, precision, area: area(corners), problem };
}

/** The bearing and length of each side of a set of corners. */
export function callsFromCorners(corners: readonly Pt[]): Call[] {
  return corners.map((a, i) => {
    const b = corners[(i + 1) % corners.length] ?? a;
    const deg = (Math.atan2(b.x - a.x, b.y - a.y) * 180) / Math.PI;
    return { bearing: (deg + 360) % 360, distance: Math.hypot(b.x - a.x, b.y - a.y) };
  });
}
