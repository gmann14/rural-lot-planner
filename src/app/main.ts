import "@fontsource-variable/overpass/wght.css";
import "./style.css";
import { demoProject } from "../lib/demo";
import { summarise } from "../lib/words";
import { byId, h } from "./dom";
import { createMap } from "./map";
import { demoPack } from "./packs";
import { onFit, renderPanel, renderTop, TABS } from "./panels";
import { preparePrint } from "./print";
import { flush, followOtherTabs, getDerived, load, redo, show, start, undo, view } from "./store";

const project = (await load()) ?? demoProject(demoPack());
let map: ReturnType<typeof createMap> | null = null;
let queued = false;
let pressing = false;
let lastSelected: string | null = null;

/**
 * Rebuilds the controls on the next frame and puts the keyboard focus back where it was.
 * It waits while a button is held down: leaving a field saves it, and rebuilding at that moment
 * would swap the button out from under the click.
 */
function refresh(): void {
  map?.render();
  if (queued) return;
  queued = true;
  requestAnimationFrame(draw);
}

function draw(): void {
  if (pressing) {
    requestAnimationFrame(draw);
    return;
  }
  queued = false;
  const was = document.activeElement;
  const id = was instanceof HTMLElement ? was.id : "";
  const dirty = was instanceof HTMLInputElement || was instanceof HTMLTextAreaElement ? was.value : null;
  const panel = byId("panel");
  const scroll = panel.scrollTop, across = [...panel.querySelectorAll(".scroll")].map((e) => e.scrollLeft);
  const same = panel.dataset.tab === view.tab;
  // A half-filled form keeps what was typed in it, for instance when its first try was refused.
  const typed = new Map(same ? [...panel.querySelectorAll<HTMLInputElement | HTMLSelectElement>("form input, form select, textarea")].map((e) => [e.id, e.value]) : []);

  byId("top").replaceChildren(...renderTop());
  byId("tabs").replaceChildren(...TABS.map(([tab, name]) => h("button", {
    id: `tab-${tab}`, type: "button", role: "tab", "aria-selected": tab === view.tab ? "true" : "false", "aria-controls": "panel", tabindex: tab === view.tab ? "0" : "-1",
    onclick: () => openTab(tab),
  }, name)));
  panel.replaceChildren(...renderPanel().filter((n) => n !== null));
  panel.dataset.tab = view.tab;
  for (const e of panel.querySelectorAll<HTMLInputElement | HTMLSelectElement>("form input, form select, textarea")) e.value = typed.get(e.id) ?? e.value;
  panel.setAttribute("aria-labelledby", `tab-${view.tab}`);
  panel.scrollTop = same ? scroll : 0;
  if (same) [...panel.querySelectorAll(".scroll")].forEach((e, i) => (e.scrollLeft = across[i] ?? 0));

  const now = id ? document.getElementById(id) : null;
  if (now && now !== document.activeElement) {
    now.focus({ preventScroll: true });
    // Typing that has not been saved yet survives a rebuild caused by something else.
    if (dirty !== null && was !== now && was instanceof HTMLInputElement && was.dataset.typing === "1" && now instanceof HTMLInputElement) now.value = dirty;
  }
  if (view.selected && view.selected !== lastSelected) panel.querySelector(".editor")?.scrollIntoView({ block: "nearest" });
  lastSelected = view.selected;
  const words = summarise(getDerived().check);
  const live = byId("live");
  if (live.textContent !== words) live.textContent = words;
  byId("tabs").querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function openTab(tab: (typeof TABS)[number][0]): void {
  const photoSwitch = (tab === "photo") !== (view.tab === "photo");
  show({ tab, aligning: null, drawing: null });
  if (photoSwitch) map?.fit();
}

start(project, refresh);
map = createMap(byId("stage"));
onFit(() => map?.fit());
map.fit();
refresh();

const side = byId("side");
side.addEventListener("pointerdown", () => { pressing = true; });
for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, () => window.setTimeout(() => { pressing = false; }, 0));
side.addEventListener("input", (e) => { if (e.target instanceof HTMLInputElement) e.target.dataset.typing = "1"; });
// Enter keeps a value at once. The browser then sends its own change event when the field is rebuilt,
// which would make one edit take two undos, so that second event stops here.
side.addEventListener("change", (e) => {
  if (e.target instanceof HTMLInputElement && e.target.dataset.kept !== undefined && e.target.dataset.kept === e.target.value) e.stopPropagation();
}, true);
side.addEventListener("change", (e) => { if (e.target instanceof HTMLInputElement) delete e.target.dataset.typing; });
side.addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement && e.key === "Enter" && !e.target.form && e.target.dataset.typing === "1") {
    e.preventDefault();
    e.target.dispatchEvent(new Event("change", { bubbles: true }));
    e.target.dataset.kept = e.target.value;
  }
  if (!(e.target instanceof HTMLElement) || e.target.getAttribute("role") !== "tab") return;
  const i = TABS.findIndex(([t]) => t === view.tab);
  const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
  const next = to === undefined ? undefined : TABS[(to + TABS.length) % TABS.length];
  if (!next) return;
  e.preventDefault();
  openTab(next[0]);
  requestAnimationFrame(() => document.getElementById(`tab-${next[0]}`)?.focus());
});
window.addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
  if (e.target instanceof HTMLInputElement && e.target.dataset.typing === "1") return; // let the field undo its own typing
  if (e.target instanceof HTMLTextAreaElement) return;
  e.preventDefault();
  if (e.shiftKey) redo();
  else undo();
});
followOtherTabs();
window.addEventListener("beforeprint", preparePrint);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
window.addEventListener("pagehide", flush);
