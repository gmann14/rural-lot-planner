# Rural Lot Planner

Plan a house, well, septic system and driveway on a rural lot, starting from the survey. Every distance check shows the rule it came from.

![The planner with a septic bed selected. Red areas on the aerial photo show where the bed is not allowed, and the panel lists three failed checks with their sources.](docs/planner.jpg)

The lot, photo and layouts in the pictures are invented.

## What it does

- **Lot from the survey.** Type or paste the bearing and distance of each side. The page shows the closure error, the precision and the area, so a mistyped call is easy to spot.
- **Photo lined up to the lot.** Click the lot corners on a drone or aerial photo. Two points place it. Three or more also show how far each one misses.
- **Checks while you drag.** Buildings, wells, septic parts, streams, driveways and trees are checked against each other and the lot lines. Choose something and the map shades where it cannot go.
- **Layouts side by side.** Keep several named layouts of the same lot and compare them rule by rule.
- **A sheet to scale.** Print on Letter, A4, Tabloid or A3 at a round scale, with a scale bar and a second page listing the checks and sources.

It works on a phone and from the keyboard. There is no account and no server. Your lot and photo stay in your browser, and you can save them to a file.

<img src="docs/phone.jpg" alt="The planner on a phone, with the map above the controls" width="260"> <img src="docs/printed-sheet.png" alt="The printed plan at 1:1000 with bearings, distances, scale bar and north arrow" width="560">

## What it is not

It is a planning sketch. It is not a survey, a septic design or a permit approval.

- It covers only the rules you load. A clean result does not mean a layout is legal.
- It works on a flat plan. It knows nothing about slope, soil, groundwater or depth.
- Distances are only as good as the survey calls, the photo and where you put things.
- The photo fit only scales, turns and slides the picture. It cannot correct a photo taken at an angle or over steep ground.
- A curved lot line has to be entered as straight sides.

Use a surveyor, a qualified septic designer and your local permit office for the real thing.

## Run it

Needs Node 22.13 or newer.

```bash
npm install
npm run dev
```

`npm run build` writes a static site to `dist/`. It uses relative links, so it works from any folder on any static host.

## Rules are data

A rule pack is a JSON file. Each rule says what it applies to, what it is measured from, the distance, whether breaking it is a failure or a warning, and where the number came from:

```json
{
  "id": "drilled-well",
  "appliesTo": ["septic"],
  "measuredFrom": ["drilled-well"],
  "minDistance": 15,
  "level": "fail",
  "source": {
    "document": "Nova Scotia On-site Sewage Disposal Systems Standard",
    "section": "Section 4(1), Table 2: any part of the system to drilled well",
    "date": "June 2022",
    "url": "https://novascotia.ca/nse/wastewater/docs/On-Site-Sewage-standard-June-2022.pdf",
    "basis": "legal-minimum"
  }
}
```

`basis` is either `legal-minimum` or `working-figure`, a number somebody chose. The page labels the two differently, and refuses a legal minimum that has no document, section, date and link.

One real pack is included: [`src/packs/ns-onsite-sewage-2022.json`](src/packs/ns-onsite-sewage-2022.json), the horizontal clearances in Table 2 of the Nova Scotia standard dated June 2022. It also lists what it leaves out, such as vertical clearances. Rules change, so check the current document. The demo's other pack is made up, to show how working figures look.

You can add a rule or open another pack on the Rules tab. No code change is needed.

## How it is built

- `src/lib` is a TypeScript library for the geometry, survey, photo fit and rules. It has no page code in it, and is type-checked without browser types to keep it that way.
- `src/app` is the page: plain TypeScript and SVG, built with Vite. Besides its own code it ships only the Overpass font and the demo photo.
- `scripts/make-demo-photo.mjs` draws the demo aerial photo.

## How it is tested

```bash
npm test                                       # geometry, survey, photo, rules and files
npm run build
npx playwright install chromium                # first time only
npm run test:e2e                               # the built site in a browser, and the print test
```

- **Geometry against a second method.** Thousands of random shapes, including L-shaped and other concave lots, are checked against a different way of getting the same answer: overlaps against a polygon clipping library, distances against dense sampling.
- **Print against a ruler.** The sheet is printed to a PDF and turned into a picture. The test finds the boundary line in it and measures three lengths. Each must be within 0.1 mm of the stated scale, on Letter, A4 and A3.
- **The page itself.** Tests drag, type, use only the keyboard, and open every tab at three widths down to 320 pixels. Any request to another site fails the test.

## How AI was used

Claude Code (Claude Opus 5.6) wrote the code, tests, demo and this page. Graham Mann set the scope and the requirements, based on an earlier planner made for a private project.

The AI also read the numbers in the Nova Scotia pack from the published PDF. No surveyor, septic designer or official has checked them, or anything else here. That is one reason every warning links to its source.

## Licence

[MIT](LICENSE). The Overpass font is under the SIL Open Font License.
