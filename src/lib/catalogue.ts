/** The kinds of things that can be placed. Rules refer to these by tag, never by name. */
import { UNKNOWN, type Accuracy } from "./accuracy";
import { rectangle, type Pt, type Shape } from "./geometry";

export type Form = "rect" | "point" | "path" | "area";
export type Group = "Buildings" | "Septic" | "Water" | "Access" | "Other";

export interface Flag {
  readonly id: string;
  readonly label: string;
  readonly initial: boolean;
  readonly tagOn?: string;
  readonly tagOff?: string;
}

export interface Kind {
  readonly id: string;
  readonly name: string;
  readonly group: Group;
  readonly form: Form;
  readonly tags: readonly string[];
  /** Metres. Width and depth for a rect, diameter for a point, line width for a path. */
  readonly width: number;
  readonly depth?: number;
  readonly flags?: readonly Flag[];
  /** Things that may lie on or beyond the lot line: roads, streams, a neighbour's well. */
  readonly mayLeaveLot?: boolean;
  /** For trees: the size field is the crown, and the trunk is what gets measured. */
  readonly trunk?: number;
}

const foundationDrain = (initial: boolean): Flag => ({
  id: "foundationDrain",
  label: "Has a foundation drain",
  initial,
  tagOn: "foundation-drain",
});

export const KINDS: readonly Kind[] = [
  { id: "house", name: "House", group: "Buildings", form: "rect", tags: ["structure"], width: 12, depth: 9, flags: [foundationDrain(true)] },
  { id: "outbuilding", name: "Garage or shed", group: "Buildings", form: "rect", tags: ["structure"], width: 7, depth: 7, flags: [foundationDrain(false)] },
  { id: "septic-bed", name: "Septic bed", group: "Septic", form: "rect", tags: ["septic", "septic-open"], width: 18, depth: 7 },
  { id: "septic-tank", name: "Septic tank", group: "Septic", form: "rect", tags: ["septic", "septic-watertight", "septic-tank"], width: 3, depth: 1.6 },
  {
    id: "effluent-pipe", name: "Effluent pipe", group: "Septic", form: "path", tags: ["septic", "septic-watertight", "buried-pipe"], width: 0.1,
    flags: [{ id: "pumped", label: "Pumped (pressure-fed)", initial: false, tagOn: "effluent-pressure", tagOff: "effluent-gravity" }],
  },
  { id: "drilled-well", name: "Drilled well", group: "Water", form: "point", tags: ["well", "drilled-well"], width: 0.15, mayLeaveLot: true },
  { id: "dug-well", name: "Dug well", group: "Water", form: "point", tags: ["well", "dug-well"], width: 1, mayLeaveLot: true },
  { id: "cistern", name: "Cistern", group: "Water", form: "rect", tags: ["cistern"], width: 3, depth: 2 },
  {
    id: "water-line", name: "Water line", group: "Water", form: "path", tags: ["water-line", "buried-pipe"], width: 0.1, mayLeaveLot: true,
    flags: [{ id: "central", label: "Fed from a central (town) supply", initial: false, tagOn: "water-line-central", tagOff: "water-line-private" }],
  },
  { id: "stream", name: "Stream", group: "Water", form: "path", tags: ["surface-water"], width: 2, mayLeaveLot: true },
  { id: "wetland", name: "Wetland, pond or shore", group: "Water", form: "area", tags: ["surface-water"], width: 0, mayLeaveLot: true },
  {
    id: "ditch", name: "Ditch", group: "Water", form: "path", tags: ["ditch"], width: 1, mayLeaveLot: true,
    flags: [{ id: "downslope", label: "Downslope of the septic bed", initial: true, tagOn: "ditch-downslope" }],
  },
  { id: "drain-outlet", name: "Foundation drain outlet", group: "Water", form: "path", tags: ["foundation-drain", "buried-pipe"], width: 0.1 },
  { id: "driveway", name: "Driveway", group: "Access", form: "path", tags: ["driven"], width: 3.5, mayLeaveLot: true },
  { id: "parking", name: "Parking", group: "Access", form: "rect", tags: ["driven"], width: 6, depth: 6 },
  { id: "power-line", name: "Overhead power line", group: "Access", form: "path", tags: ["power-line"], width: 0.1, mayLeaveLot: true },
  { id: "tree", name: "Tree to keep", group: "Other", form: "point", tags: ["tree"], width: 8, trunk: 0.5, mayLeaveLot: true },
];

const BY_ID = new Map(KINDS.map((k) => [k.id, k]));
export const kindOf = (id: string): Kind | undefined => BY_ID.get(id);

interface ItemBase {
  readonly id: string;
  readonly kind: string;
  readonly name: string;
  readonly flags: Readonly<Record<string, boolean>>;
  /** Missing means unknown. */
  readonly accuracy?: Accuracy;
}
export interface RectItem extends ItemBase { readonly form: "rect"; readonly x: number; readonly y: number; readonly width: number; readonly depth: number; readonly rotation: number }
export interface PointItem extends ItemBase { readonly form: "point"; readonly x: number; readonly y: number; readonly width: number }
export interface PathItem extends ItemBase { readonly form: "path"; readonly points: readonly Pt[]; readonly width: number }
export interface AreaItem extends ItemBase { readonly form: "area"; readonly points: readonly Pt[] }
export type Item = RectItem | PointItem | PathItem | AreaItem;

export const accuracyOf = (item: Item): Accuracy => item.accuracy ?? UNKNOWN;

export function itemShape(item: Item): Shape {
  switch (item.form) {
    case "rect":
      return { core: "polygon", points: rectangle(item, item.width, item.depth, item.rotation), radius: 0 };
    case "point":
      return { core: "point", points: [{ x: item.x, y: item.y }], radius: (kindOf(item.kind)?.trunk ?? item.width) / 2 };
    case "path":
      return { core: "line", points: item.points, radius: item.width / 2 };
    case "area":
      return { core: "polygon", points: item.points, radius: 0 };
  }
}

/** The tree's crown, or null for anything else. */
export function crownShape(item: Item): Shape | null {
  if (item.form !== "point" || kindOf(item.kind)?.trunk === undefined) return null;
  return { core: "point", points: [{ x: item.x, y: item.y }], radius: item.width / 2 };
}

export function itemTags(item: Item): Set<string> {
  const kind = kindOf(item.kind);
  const tags = new Set(kind?.tags ?? []);
  for (const f of kind?.flags ?? []) {
    const tag = (item.flags[f.id] ?? f.initial) ? f.tagOn : f.tagOff;
    if (tag) tags.add(tag);
  }
  return tags;
}

/** Everything a rule can refer to, with the words to show for it. */
export const TAG_NAMES: Readonly<Record<string, string>> = {
  structure: "Any building",
  septic: "Any septic part",
  "septic-open": "Septic bed",
  "septic-watertight": "Septic tank or effluent pipe",
  "septic-tank": "Septic tank",
  "effluent-pressure": "Pumped effluent pipe",
  "effluent-gravity": "Gravity effluent pipe",
  well: "Any well",
  "drilled-well": "Drilled well",
  "dug-well": "Dug well",
  cistern: "Cistern",
  "water-line": "Any water line",
  "water-line-private": "Private water line",
  "water-line-central": "Water line from a central supply",
  "surface-water": "Stream, wetland, pond or shore",
  "ditch-downslope": "Downslope ditch",
  "foundation-drain": "Foundation drain",
  driven: "Driveway or parking",
  "power-line": "Overhead power line",
  tree: "Tree trunk",
};

export const LOT_LINE = "lot-line";
export const LOT_LINE_DOWNSLOPE = "lot-line-downslope";
export const LOT_TAG_NAMES: Readonly<Record<string, string>> = {
  [LOT_LINE]: "Any lot line",
  [LOT_LINE_DOWNSLOPE]: "Downslope lot line",
};
