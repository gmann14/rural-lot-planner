/** The open project, undo, and saving to this browser. */
import { afterHandMove, type SiteErrors } from "../lib/accuracy";
import { accuracyOf, type Item } from "../lib/catalogue";
import { checkLayout, type CheckResult, type Lot } from "../lib/check";
import type { Pt } from "../lib/geometry";
import type { PhotoFit } from "../lib/photo";
import { currentLayout, lotTraverse, parseProject, projectFit, projectLot, siteErrors, type Project } from "../lib/project";
import type { Traverse } from "../lib/survey";

export type Tab = "layout" | "compare" | "lot" | "photo" | "rules" | "print";
export const LAYERS = ["Photo", "Buildings", "Septic", "Water", "Access", "Other"] as const;
export type Layer = (typeof LAYERS)[number];

export interface View {
  tab: Tab;
  selected: string | null;
  hidden: Set<Layer>;
  /** A line or area being drawn on the map. */
  drawing: { kind: string; existing: boolean; points: Pt[] } | null;
  /** What the next click on the photo marks: a corner number, or another place with known coordinates. */
  aligning: number | { name: string; ground: Pt } | null;
  message: { text: string; bad: boolean } | null;
  printPhoto: boolean;
}

export interface Derived {
  readonly traverse: Traverse;
  readonly lot: Lot;
  readonly items: readonly Item[];
  readonly fit: PhotoFit | null;
  readonly errors: SiteErrors;
  readonly check: CheckResult;
}

let project: Project;
let derived: Derived;
const past: Project[] = [];
const future: Project[] = [];
let gesture: string | null = null;
let listener: () => void = () => {};

export const view: View = {
  tab: "layout", selected: null, hidden: new Set(), drawing: null, aligning: null, message: null, printPhoto: false,
};

export const getProject = (): Project => project;
export const getDerived = (): Derived => derived;
export const canUndo = (): boolean => past.length > 0;
export const canRedo = (): boolean => future.length > 0;

function derive(p: Project): Derived {
  const traverse = lotTraverse(p);
  const lot = projectLot(p, traverse);
  const items = [...p.existing, ...(currentLayout(p)?.items ?? [])];
  const fit = projectFit(p, traverse.corners);
  const errors = siteErrors(p, fit);
  return { traverse, lot, items, fit, errors, check: checkLayout(lot, items, p.packs, errors) };
}

function set(p: Project): void {
  project = p;
  derived = derive(p);
  if (view.selected && !derived.items.some((i) => i.id === view.selected)) view.selected = null;
}

export function start(p: Project, onChange: () => void): void {
  set(p);
  listener = onChange;
}

/** Changes the project. Calls that share a gesture name, such as one drag, undo as a single step. */
export function change(fn: (p: Project) => Project, name: string | null = null): void {
  const next = fn(project);
  if (next === project) return;
  if (name === null || name !== gesture) {
    past.push(project);
    if (past.length > 200) past.shift();
  }
  gesture = name;
  future.length = 0;
  set(next);
  save();
  listener();
}
export const endGesture = (): void => {
  gesture = null;
};

export function undo(): void {
  const p = past.pop();
  if (!p) return;
  future.push(project);
  step(p);
}
export function redo(): void {
  const p = future.pop();
  if (!p) return;
  past.push(project);
  step(p);
}
function step(p: Project): void {
  gesture = null;
  view.drawing = null;
  view.aligning = null;
  set(p);
  save();
  listener();
}

/** Changes what is shown without touching the project. */
export function show(patch: Partial<View>): void {
  Object.assign(view, patch);
  listener();
}

export function say(text: string, bad = false): void {
  show({ message: { text, bad } });
}

export const isExisting = (id: string): boolean => project.existing.some((i) => i.id === id);

export function mapItems(p: Project, fn: (items: readonly Item[], existing: boolean) => readonly Item[]): Project {
  const cur = currentLayout(p);
  return { ...p, existing: fn(p.existing, true), layouts: p.layouts.map((l) => (l.id === cur?.id ? { ...l, items: fn(l.items, false) } : l)) };
}

export function changeItem(id: string, fn: (i: Item) => Item, name: string | null = null): void {
  change((p) => mapItems(p, (items) => (items.some((i) => i.id === id) ? items.map((i) => (i.id === id ? fn(i) : i)) : items)), name);
}

/** A change made by dragging or nudging on the map, which ends any claim that the position was measured. */
export function moveByHand(id: string, fn: (i: Item) => Item, name: string): void {
  const item = derived.items.find((i) => i.id === id);
  if (!item) return;
  const was = accuracyOf(item), now = afterHandMove(was);
  if (was !== now) view.message = { text: `${item.name} was moved by hand, so its accuracy is now unknown. Undo puts it back.`, bad: false };
  changeItem(id, (i) => ({ ...fn(i), accuracy: now }), name);
}

let counter = 0;
export const newId = (kind: string): string => `${kind}-${Date.now().toString(36)}-${(counter++).toString(36)}`;

export function addItem(item: Item, existing: boolean): void {
  view.selected = item.id;
  view.drawing = null;
  change((p) => mapItems(p, (items, e) => (e === existing ? [...items, item] : items)));
}

export function removeItem(id: string): void {
  view.selected = null;
  change((p) => mapItems(p, (items) => items.filter((i) => i.id !== id)));
}

// ---- Saving. IndexedDB rather than localStorage, because a photo is too big for the latter.

const DB = "rural-lot-planner";
let timer: number | undefined;
let savedOk = true;
/** The text this tab last read or wrote, to tell when another tab has saved something newer. */
let lastText: string | null = null;
const tabs = "BroadcastChannel" in window ? new BroadcastChannel(DB) : null;
export const isSaved = (): boolean => savedOk;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("projects");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error("The browser refused to open its storage."));
  });
}

async function write(text = JSON.stringify(project), key = "current"): Promise<void> {
  if (key === "current") lastText = text;
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("projects", "readwrite");
      tx.objectStore("projects").put(text, key);
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("The browser did not save."));
    });
  } finally {
    db.close();
  }
  if (key === "current") tabs?.postMessage("saved");
}

async function read(): Promise<string | null> {
  const db = await open();
  try {
    const text = await new Promise<unknown>((resolve, reject) => {
      const r = db.transaction("projects").objectStore("projects").get("current");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error ?? new Error("The browser could not read its storage."));
    });
    return typeof text === "string" ? text : null;
  } finally {
    db.close();
  }
}

/**
 * Takes in what another tab saved. The browser keeps one project, so without this the tab that
 * saved last would silently throw away the other's work. What was here can be undone back to.
 */
async function catchUp(): Promise<void> {
  if (timer !== undefined) return; // A change here is about to be saved, and the other tab will take that in.
  try {
    const text = await read();
    if (text === null || text === lastText || timer !== undefined) return;
    const parsed = parseProject(JSON.parse(text));
    if (!parsed.ok) {
      console.warn("Another tab saved a project this one cannot read", parsed.errors);
      return;
    }
    lastText = text;
    if (gesture !== OTHER_TAB) past.push(project);
    gesture = OTHER_TAB;
    future.length = 0;
    view.drawing = null;
    view.aligning = null;
    set(parsed.value);
    say("This lot was changed in another tab, and this tab now shows the same. Undo brings back what was here.");
  } catch (e) {
    console.warn("Could not read what another tab saved", e);
  }
}
const OTHER_TAB = "another tab";

/** Keeps this tab in step with others that have the planner open. */
export function followOtherTabs(): void {
  tabs?.addEventListener("message", () => void catchUp());
  // A tab that saved while closing may not have been able to send its message.
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void catchUp(); });
}

function save(): void {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    timer = undefined;
    write().then(
      () => {
        if (!savedOk) {
          savedOk = true;
          listener();
        }
      },
      (e: unknown) => {
        console.warn("Could not save to this browser", e);
        if (savedOk) {
          savedOk = false;
          say("This browser is not keeping your work. Save a file before you close the page.", true);
        }
      },
    );
  }, 300);
}

/** Writes at once if a save is waiting: used when the page is being hidden or closed. */
export function flush(): void {
  if (timer === undefined) return;
  window.clearTimeout(timer);
  timer = undefined;
  write().catch((e: unknown) => console.warn("Could not save to this browser", e));
}

export async function load(): Promise<Project | null> {
  try {
    const text = await read();
    if (text === null) return null;
    lastText = text;
    const parsed = parseProject(JSON.parse(text));
    if (parsed.ok) return parsed.value;
    console.warn("The saved project could not be read", parsed.errors);
    // Kept aside so that the next save does not write over it.
    await write(text, "unreadable");
    view.message = { text: "The work saved in this browser could not be read, so this is the demo lot. A copy of the old work was kept in the browser's storage.", bad: true };
  } catch (e) {
    console.warn("Could not read from this browser", e);
  }
  return null;
}
