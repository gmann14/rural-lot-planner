/** Bigger actions shared by the map and the panels. */
import { afterHandMove, PLANNED, UNKNOWN, type Accuracy } from "../lib/accuracy";
import { accuracyOf, kindOf, type Item } from "../lib/catalogue";
import { interiorPoint, type Pt } from "../lib/geometry";
import { parseProject, type Project } from "../lib/project";
import { addItem, change, getDerived, getProject, newId, say, show, view } from "./store";

function defaults(kindId: string): { id: string; kind: string; name: string; flags: Record<string, boolean> } | null {
  const kind = kindOf(kindId);
  if (!kind) return null;
  const names = new Set(getDerived().items.map((i) => i.name));
  let name = kind.name;
  for (let n = 2; names.has(name); n++) name = `${kind.name} ${n}`;
  return { id: newId(kind.id), kind: kind.id, name, flags: Object.fromEntries((kind.flags ?? []).map((f) => [f.id, f.initial])) };
}

/**
 * What can be said about something the moment it is added. A planned thing goes where it is drawn.
 * Something already there was probably traced on the photo if one is showing, but only the person who
 * traced it can say how well, so the figure stays unknown until they do.
 */
function firstAccuracy(existing: boolean): Accuracy {
  if (!existing) return PLANNED;
  return getDerived().fit && !view.hidden.has("Photo") ? { placed: "photo", metres: null } : UNKNOWN;
}

/** Adds a building or a well in the middle of the lot, or starts drawing a line or an area. */
export function addKind(kindId: string, existing: boolean): void {
  const kind = kindOf(kindId);
  const base = defaults(kindId);
  if (!kind || !base) return;
  if (kind.form === "path" || kind.form === "area") {
    show({ drawing: { kind: kind.id, existing, points: [] }, selected: null });
    return;
  }
  const c = interiorPoint(getDerived().traverse.corners) ?? { x: 0, y: 0 };
  const x = Math.round(c.x), y = Math.round(c.y), accuracy = firstAccuracy(existing);
  addItem(kind.form === "rect"
    ? { ...base, accuracy, form: "rect", x, y, width: kind.width, depth: kind.depth ?? kind.width, rotation: 0 }
    : { ...base, accuracy, form: "point", x, y, width: kind.width }, existing);
}

export function finishDrawing(): void {
  const d = view.drawing;
  const kind = d && kindOf(d.kind);
  const base = d && defaults(d.kind);
  if (!d || !kind || !base) return;
  const points = d.points.filter((p, i) => i === 0 || Math.hypot(p.x - (d.points[i - 1]?.x ?? 0), p.y - (d.points[i - 1]?.y ?? 0)) > 0.005);
  if (points.length < (kind.form === "area" ? 3 : 2)) return;
  const accuracy = firstAccuracy(d.existing);
  addItem(kind.form === "area" ? { ...base, accuracy, form: "area", points } : { ...base, accuracy, form: "path", points, width: kind.width }, d.existing);
}

export function duplicateItem(item: Item, existing: boolean): void {
  const move = (p: Pt): Pt => ({ x: p.x + 3, y: p.y - 3 });
  const base = { id: newId(item.kind), name: `${item.name} copy`, accuracy: afterHandMove(accuracyOf(item)) };
  addItem(item.form === "path" || item.form === "area" ? { ...item, ...base, points: item.points.map(move) } : { ...item, ...base, ...move(item) }, existing);
}

export function download(name: string, text: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const fileName = (p: Project): string => `${p.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "lot"}.lot.json`;

export async function openProjectFile(file: File): Promise<boolean> {
  let raw: unknown;
  try {
    raw = JSON.parse(await file.text());
  } catch {
    say(`${file.name} is not a planner file. Choose one that was saved from this page.`, true);
    return false;
  }
  const r = parseProject(raw);
  if (!r.ok) {
    say(`${file.name} was not opened. ${r.errors.slice(0, 3).join(" ")}`, true);
    return false;
  }
  change(() => r.value);
  say(`Opened ${file.name}. Undo brings back what you had.`);
  return true;
}

const MAX_SIDE = 2400;

/** Loads a photo and shrinks it if it is very large, so that it can be kept in the browser. */
export async function openPhoto(file: File): Promise<boolean> {
  try {
    const bitmap = await createImageBitmap(file);
    const f = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * f));
    canvas.height = Math.max(1, Math.round(bitmap.height * f));
    const g = canvas.getContext("2d");
    if (!g) throw new Error("no canvas");
    g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const src = canvas.toDataURL("image/jpeg", 0.85);
    change((p) => ({ ...p, photo: { src, width: canvas.width, height: canvas.height, points: [] } }));
    show({ aligning: getProject().calls.length ? 0 : null, message: null });
    return true;
  } catch (e) {
    console.warn("Could not read the photo", e);
    say(`${file.name} could not be read as a picture. Try a JPEG or PNG.`, true);
    return false;
  }
}
