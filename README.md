# Rural Lot Planner

**[Try the demo](https://gmann14.github.io/rural-lot-planner/)** in your browser. Nothing to install, and nothing you enter leaves your computer.

Plan a house, well, septic system and driveway on a rural lot, starting from the survey. It tells you what is clear, what is too close, and what is **too close to call** because of how well you know where things are.

![The planner with a septic bed selected. The summary reads 2 too close, 1 too close to call, 21 clear. On the aerial photo, red marks where the bed cannot go, and a violet strip beside the stream marks where the answer depends on how accurately the stream was traced.](docs/planner.jpg)

The lot, photo and layouts in the pictures are invented.

## How sure are we?

A stream traced by eye on an aerial photo might be out by a metre or more. If the rule is 30 m and the drawing says 29.7 m, a plain pass or fail would be a guess. This planner says so instead:

> Septic bed to Stream: 29.70 m against a minimum of 30 m, but only good to 1.6 m.
> Measure where Stream is on site, or move Septic bed 1.9 m further away.

- Every position has an accuracy and where it came from: the survey, the photo fit, tracing by eye, or a figure you typed. If nobody has said, it is **unknown**, and it is never treated as exact.
- Each distance check has three results. **Clear** and **too close** hold even at the far end of the error. Anything between is **too close to call**, with what would settle it.
- The three are counted apart, on the page and on the printed sheet, so an undecided check never looks like a pass.
- The two positions' errors are added together. That is simple, and it errs on the safe side. Two things traced on the same photo share the photo's own placement error, so it is left out between them and counted against anything else.

Overlaps work the same way. Something planned that only just misses a building, a stream or the lot line is too close to call if the gap is smaller than its error. Things that do overlap as drawn are always reported. If a position is unknown, overlaps with it are checked only as drawn.

## What else it does

- **Lot from the survey.** Type or paste the bearing and distance of each side. The page shows the closure error, the precision and the area, so a mistyped call is easy to spot.
- **Photo lined up to the lot.** Click the lot corners on a drone or aerial photo. Two points place it. Three or more also show how far each one misses, and the worst miss goes into the accuracy.
- **Checks while you drag.** Buildings, wells, septic parts, streams, driveways and trees are checked against each other and the lot lines. Choose something and the map shades where it cannot go.
- **Rules with sources.** Every distance shows the document, section and date it came from, with a link.
- **Layouts side by side.** Keep several named layouts of the same lot and compare them rule by rule.
- **A sheet to scale.** Print on A4, A3, Letter or Tabloid at a round scale, metric or in feet per inch, with a scale bar. The next pages list the checks, their sources and how well each position is known.

It works on a phone and from the keyboard. There is no account and no server. Your lot and photo stay in your browser, and you can save them to a file. If the planner is open in two tabs, they stay in step.

<img src="docs/phone.jpg" alt="The planner on a phone, with the map above the three counts" width="260"> <img src="docs/printed-sheet.png" alt="The printed plan at 1:1000 with bearings, distances, scale bar and north arrow" width="560">

## Where it works

Anywhere. Units, paper and print scale are settings. The lot is drawn flat from the survey's own bearings and distances, so there is no map projection to choose. You can note the plan's north or map grid, and it is printed on the sheet.

Rules are the part that depends on place. So far there is **one region: Nova Scotia, Canada** (septic clearances). Everywhere else, drawing, measuring and printing still work, and the page says plainly that no rules are being checked until you add some. [Adding a region](CONTRIBUTING.md) takes one JSON file and no code.

## What it is not

It is a planning sketch. It is not a survey, a septic design or a permit approval.

- It covers only the rules you load. A clean result does not mean a layout is legal.
- It works on a flat plan. It knows nothing about slope, soil, groundwater or depth.
- The accuracy is only as honest as the figures you give it. It covers where things are, not the sizes you type.
- It treats the photo as out by the same amount everywhere, using the worst miss at the points you marked. A photo can be worse than that far from those points.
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

A rule pack is a JSON file in a folder for its region: country, then province or state, then municipality. Each rule says what it applies to, what it is measured from, the distance in the document's own unit, and where the number came from:

```json
{
  "id": "drilled-well",
  "appliesTo": ["septic"],
  "measuredFrom": ["drilled-well"],
  "minDistance": 15,
  "unit": "m",
  "level": "fail",
  "source": {
    "document": "Nova Scotia On-site Sewage Disposal Systems Standard",
    "section": "Section 4(1), Table 2: any part of the system to drilled well",
    "date": "June 2022",
    "url": "https://novascotia.ca/nse/wastewater/docs/On-Site-Sewage-standard-June-2022.pdf",
    "checkedOn": "2026-12-23",
    "basis": "legal-minimum"
  }
}
```

`basis` is either `legal-minimum` or `working-figure`, a number somebody chose. The page labels the two differently, and refuses a legal minimum that has no document, section, date, link and day it was last checked.

The included pack is [`rules/ca/ns/onsite-sewage-2022.json`](rules/ca/ns/onsite-sewage-2022.json), the horizontal clearances in Table 2 of the Nova Scotia standard dated June 2022. It also lists what it leaves out, such as vertical clearances. Rules change, so check the current document. The demo's other pack is made up, to show how working figures look.

You can also add a rule or open a pack on the Rules tab, without touching the code. The format is in [CONTRIBUTING.md](CONTRIBUTING.md) and [`rules/schema.json`](rules/schema.json).

## Similar tools

Two free tools do much of this. Neither page says its code is open. This is from their own pages, read on 2026-12-23:

- [Site Plan Studio](https://build-your-house.com/site-plan-studio) covers US states. It takes deed calls and shows how far they miss closing, checks well and septic separations where a state publishes them, prints the citation for each, and prints to scale. Its setback lines are for rectangular lots only.
- [ZoneMapper](https://zonemapper.app) takes deed calls with a closure check, or a survey image scaled from two points. It draws a setback for each side and the area left to build on, and exports a PDF.

If you are in the US, try those too.

## How it is built

- `rules` holds the rule packs, one folder per region.
- `src/lib` is a TypeScript library for the geometry, survey, photo fit, accuracy and rules. It has no page code in it, and is type-checked without browser types to keep it that way.
- `src/app` is the page: plain TypeScript and SVG, built with Vite. Besides its own code it ships only the Overpass font and the demo photo.
- `scripts/make-demo-photo.mjs` draws the demo aerial photo.

## How it is tested

```bash
npm test                                       # geometry, survey, photo, accuracy, rules and files
npm run build
npx playwright install                         # first time only
npm run test:e2e                               # the built site in a browser, and the print test
```

- **Geometry against a second method.** Thousands of random shapes, including L-shaped and other concave lots, are checked against a different way of getting the same answer: overlaps against a polygon clipping library, distances against dense sampling.
- **The three results against real movement.** Thousands of pairs are pushed about by every error at once, with one shared push for whatever came from the photo. Clear has to stay clear and too close has to stay too close.
- **Every rule pack.** Each file in `rules` is checked against the schema, its folder and its dates.
- **Print against a ruler.** The sheet is printed to a PDF and turned into a picture. The test finds the boundary line in it and measures three lengths. Each must be within 0.1 mm of the stated scale, on Letter, A4 and A3, in metres and in feet.
- **The page itself.** In Chromium, WebKit (Safari's engine) and Firefox, tests drag, type, use only the keyboard, and open every tab at three widths down to 320 pixels. Any request to another site fails the test.

## How AI was used

Claude Code (Claude Opus 5.6) wrote the code, tests, demo and this page. Graham Mann set the scope and the requirements, based on an earlier planner made for a private project.

The AI also read the numbers in the Nova Scotia pack from the published PDF, and read them against it a second time. No surveyor, septic designer or official has checked them, or anything else here. That is one reason every warning links to its source.

## Licence

[MIT](LICENSE). The Overpass font is under the SIL Open Font License.
