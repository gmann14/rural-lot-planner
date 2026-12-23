/**
 * An invented lot, used for the live demo, the tests and the screenshots. No real place was used:
 * the corners were picked by hand to give a lot with a notch, and the photo is drawn by
 * scripts/make-demo-photo.mjs from the same numbers.
 */
import { PLANNED, type Accuracy } from "./accuracy";
import { kindOf, type Item } from "./catalogue";
import type { Pt } from "./geometry";
import { DEMO_PHOTO, FORMAT, VERSION, type LotCall, type Project } from "./project";
import type { RulePack } from "./rules";
import { parseBearing, runTraverse } from "./survey";

const call = (bearing: string, distance: number, name: string, downslope = false): LotCall => ({
  bearing: parseBearing(bearing) ?? 0, distance, name, downslope,
});

export const DEMO_CALLS: readonly LotCall[] = [
  call("N 6°09'50\" W", 132.26, "West line"),
  call("N 82°52'30\" E", 76.59, "North line"),
  call("S 6°53'20\" E", 54.19, "Notch side"),
  call("N 82°51'50\" E", 59.56, "Notch end"),
  call("S 7°27'00\" E", 89.46, "East line", true),
  call("S 87°34'10\" W", 139.13, "Road line"),
];

export const DEMO_STREAM: readonly Pt[] = [
  { x: 88, y: 230 }, { x: 95, y: 194 }, { x: 104, y: 160 }, { x: 101, y: 137 }, { x: 110, y: 116 }, { x: 118, y: 97 },
  { x: 116, y: 78 }, { x: 124, y: 58 }, { x: 121, y: 38 }, { x: 129, y: 16 }, { x: 127, y: -4 }, { x: 134, y: -30 }, { x: 131, y: -60 }, { x: 140, y: -95 },
];
export const DEMO_BARN = { x: 21, y: 101, width: 11, depth: 7.5, rotation: 6 };
export const DEMO_OAK = { x: 62, y: 52, r: 6.5 };
export const DEMO_ROAD: readonly [Pt, Pt] = [{ x: -140, y: -12 }, { x: 280, y: 5.8 }];

/** The pretend drone camera: a turned, slightly bowed photo, so that the line-up has real work to do. */
export const DEMO_CAMERA = { width: 1600, height: 1280, metresPerPixel: 0.18, turn: 14, centre: { x: 63, y: 62 }, bow: 0.0035 };

/** Where a ground point lands in the demo photo. */
export function demoPixel(g: Pt): Pt {
  const c = DEMO_CAMERA;
  const a = (c.turn * Math.PI) / 180;
  const dx = (g.x - c.centre.x) / c.metresPerPixel, dy = (g.y - c.centre.y) / c.metresPerPixel;
  const u = dx * Math.cos(a) - dy * Math.sin(a), v = -(dx * Math.sin(a) + dy * Math.cos(a));
  const r2 = (u * u + v * v) / (c.width / 2) ** 2;
  const k = 1 + c.bow * r2;
  return { x: c.width / 2 + u * k, y: c.height / 2 + v * k };
}

/** Hand-clicked points are never perfect. These are the pixels each demo click is off by. */
const CLICK_ERROR: readonly Pt[] = [{ x: 1, y: -1 }, { x: -2, y: 1 }, { x: 1, y: 2 }, { x: -1, y: -1 }, { x: 2, y: 0 }, { x: -1, y: 1 }];

const DEMO_RULES: RulePack = {
  id: "demo-working-figures",
  name: "Example working figures",
  place: "Invented demo lot",
  region: null,
  about: "Made-up figures that show how your own numbers sit beside a legal standard. They come from no by-law. Your own local rules will differ.",
  rules: [
    {
      id: "building-lot-line", appliesTo: ["structure"], measuredFrom: ["lot-line"], minDistance: 6, unit: "m", level: "warn",
      source: { document: "Invented for this demo", section: "Building setback", date: "", url: null, checkedOn: "", basis: "working-figure" },
    },
    {
      id: "building-stream", appliesTo: ["structure"], measuredFrom: ["surface-water"], minDistance: 20, unit: "m", level: "warn",
      source: { document: "Invented for this demo", section: "Building near a stream", date: "", url: null, checkedOn: "", basis: "working-figure" },
    },
  ],
  notChecked: [],
};

const withDefaults = (kind: string, flags: Record<string, boolean>): Record<string, boolean> => ({
  ...Object.fromEntries((kindOf(kind)?.flags ?? []).map((f) => [f.id, f.initial])), ...flags,
});
const rect = (id: string, kind: string, name: string, x: number, y: number, width: number, depth: number, rotation: number, flags: Record<string, boolean> = {}): Item => ({
  id, kind, name, flags: withDefaults(kind, flags), accuracy: PLANNED, form: "rect", x, y, width, depth, rotation,
});
const spot = (id: string, kind: string, name: string, x: number, y: number, width: number): Item => ({ id, kind, name, flags: {}, accuracy: PLANNED, form: "point", x, y, width });
const path = (id: string, kind: string, name: string, width: number, points: readonly (readonly [number, number])[], flags: Record<string, boolean> = {}): Item => ({
  id, kind, name, flags: withDefaults(kind, flags), accuracy: PLANNED, form: "path", width, points: points.map(([x, y]) => ({ x, y })),
});

/** Drawn over the photo by eye, and good to about this many metres before the photo's own error. */
const traced = (metres: number): Accuracy => ({ placed: "photo", metres });

export function demoProject(standard: RulePack): Project {
  const corners = runTraverse(DEMO_CALLS).corners;
  return {
    format: FORMAT, version: VERSION, name: "Demo lot (invented)", units: "m", paper: "a4", scale: null, grid: "",
    lotAccuracy: { placed: "survey", metres: 0.05 }, setOut: 0.1,
    calls: DEMO_CALLS,
    photo: {
      src: DEMO_PHOTO, width: DEMO_CAMERA.width, height: DEMO_CAMERA.height,
      points: corners.map((ground, i) => {
        const p = demoPixel(ground), e = CLICK_ERROR[i] ?? { x: 0, y: 0 };
        return { corner: i, name: "", ground, pixel: { x: Math.round(p.x) + e.x, y: Math.round(p.y) + e.y } };
      }),
    },
    existing: [
      { id: "stream", kind: "stream", name: "Stream", flags: {}, accuracy: traced(1), form: "path", width: 2.4, points: DEMO_STREAM },
      { ...rect("barn", "outbuilding", "Old barn", DEMO_BARN.x, DEMO_BARN.y, DEMO_BARN.width, DEMO_BARN.depth, DEMO_BARN.rotation), accuracy: traced(0.5) },
      { ...spot("oak", "tree", "Big oak", DEMO_OAK.x, DEMO_OAK.y, DEMO_OAK.r * 2), accuracy: traced(1) },
    ],
    layouts: [
      {
        id: "by-the-road", name: "House by the road",
        items: [
          rect("house", "house", "House", 40, 24, 14, 9, 2.4, { foundationDrain: true }),
          rect("garage", "outbuilding", "Garage", 21, 22, 7.5, 7, 2.4),
          path("drive", "driveway", "Driveway", 3.5, [[20.5, -5], [20.8, 18.5]]),
          spot("well", "drilled-well", "Drilled well", 60, 19, 0.15),
          rect("tank", "septic-tank", "Septic tank", 52, 31, 3, 1.6, 2.4),
          path("effluent", "effluent-pipe", "Effluent pipe", 0.1, [[53.4, 31.1], [70, 36.5]], { pumped: false }),
          rect("bed", "septic-bed", "Septic bed", 80, 38, 20, 7, 4),
          path("water", "water-line", "Water line", 0.1, [[60, 19], [47, 22]], { central: false }),
        ],
      },
      {
        id: "at-the-back", name: "House at the back",
        items: [
          rect("house", "house", "House", 41, 111, 14, 9, 7, { foundationDrain: true }),
          rect("garage", "outbuilding", "Garage", 47, 88, 7.5, 7, 7),
          path("drive", "driveway", "Driveway", 3.5, [[34, -5], [35, 40], [42, 66], [46.4, 84.5]]),
          spot("well", "drilled-well", "Drilled well", 59, 122, 0.15),
          rect("tank", "septic-tank", "Septic tank", 30, 91, 3, 1.6, 97),
          path("effluent", "effluent-pipe", "Effluent pipe", 0.1, [[30.2, 89.5], [23, 72.5]], { pumped: false }),
          rect("bed", "septic-bed", "Septic bed", 20, 69, 20, 7, 7),
          path("water", "water-line", "Water line", 0.1, [[59, 122], [48, 113]], { central: false }),
        ],
      },
      {
        id: "middle", name: "House in the middle",
        items: [
          rect("house", "house", "House", 46, 58, 14, 9, 7, { foundationDrain: true }),
          rect("garage", "outbuilding", "Garage", 67, 61, 7.5, 7, 7),
          path("drive", "driveway", "Driveway", 3.5, [[80, -2.5], [80, 42], [74, 57], [71, 60]]),
          spot("well", "dug-well", "Dug well", 40, 80.2, 1),
          rect("tank", "septic-tank", "Septic tank", 38, 48, 3, 1.6, 97),
          path("effluent", "effluent-pipe", "Effluent pipe", 0.1, [[38.2, 46.5], [34, 30.5]], { pumped: false }),
          rect("bed", "septic-bed", "Septic bed", 32, 27, 20, 7, 3),
          path("water", "water-line", "Water line", 0.1, [[40, 80.2], [44, 62]], { central: false }),
        ],
      },
    ],
    current: "by-the-road",
    packs: [standard, DEMO_RULES],
  };
}
