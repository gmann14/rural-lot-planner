type Child = Node | string | null | false | undefined;
type Props = Record<string, unknown>;

function apply(el: Element, props: Props, children: Child[]): void {
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    else if (key === "value" && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) queueValue(el, String(value));
    else if (key === "checked" && el instanceof HTMLInputElement) el.checked = value === true;
    else el.setAttribute(key, value === true ? "" : String(value));
  }
  for (const c of children) if (c !== null && c !== false && c !== undefined) el.append(c);
  if (el instanceof HTMLSelectElement && "value" in props) el.value = String(props.value);
}

function queueValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, v: string): void {
  if (!(el instanceof HTMLSelectElement)) el.value = v; // a select gets its value once its options exist
}

/** Builds an element. Text always goes in as text, so names from a shared file cannot become markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  apply(el, props, children);
  return el;
}

export function s<K extends keyof SVGElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  apply(el, props, children);
  return el;
}

export function byId(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`The page has no #${id}`);
  return el;
}
