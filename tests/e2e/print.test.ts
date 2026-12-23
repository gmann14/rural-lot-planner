import { readFile } from "node:fs/promises";
import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { demoProject } from "../../src/lib/demo";
import type { Pt } from "../../src/lib/geometry";
import { lotTraverse } from "../../src/lib/project";
import { parseRulePack } from "../../src/lib/rules";
import { expect, openDemo, openTab, test } from "./helpers";

/**
 * Prints the sheet to a PDF, turns that into a picture, finds the pink boundary in the picture and
 * measures it. Nothing here uses the code that lays out the sheet.
 */
const DPI = 400;
const PER_MM = DPI / 25.4;

async function readPdf(data: Uint8Array): Promise<{ text: string; pages: number; width: number; height: number; pink: Pt[] }> {
  const pdf = await getDocument({ data, verbosity: 0 }).promise;
  const page = await pdf.getPage(1);
  const paper = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: DPI / 72 });
  const w = Math.ceil(viewport.width), h = Math.ceil(viewport.height);
  const canvas = createCanvas(w, h);
  const context = canvas.getContext("2d");
  await page.render({ canvas: canvas as unknown as HTMLCanvasElement, canvasContext: context as unknown as CanvasRenderingContext2D, viewport }).promise;
  const px = context.getImageData(0, 0, w, h).data;
  const pink: Pt[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    // The boundary colour, #d80f74.
    if (Math.abs((px[i] ?? 0) - 216) < 24 && Math.abs((px[i + 1] ?? 0) - 15) < 60 && Math.abs((px[i + 2] ?? 0) - 116) < 40) pink.push({ x: (x + 0.5) / PER_MM, y: (y + 0.5) / PER_MM });
  }
  const text = (await page.getTextContent()).items.map((t) => ("str" in t ? t.str : "")).join(" ");
  const out = { text, pages: pdf.numPages, width: (paper.width / 72) * 25.4, height: (paper.height / 72) * 25.4, pink };
  return out;
}

interface Line { at: Pt; dir: Pt }

/** The middle of the printed line along one outer side, fitted to its pixels. */
function printedSide(pink: readonly Pt[], a: Pt, b: Pt, others: readonly Pt[]): Line {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const dir = { x: (b.x - a.x) / len, y: -(b.y - a.y) / len }; // paper y runs down
  let n = { x: -dir.y, y: dir.x };
  const inside = others.reduce((t, p) => t + (p.x - a.x) * n.x - (p.y - a.y) * n.y, 0);
  if (inside > 0) n = { x: -n.x, y: -n.y };
  const out = Math.max(...pink.map((p) => p.x * n.x + p.y * n.y));
  const strip = pink.filter((p) => p.x * n.x + p.y * n.y > out - 0.7);
  const along = strip.map((p) => p.x * dir.x + p.y * dir.y).sort((x, y) => x - y);
  const lo = along[Math.floor(along.length * 0.1)] ?? 0, hi = along[Math.floor(along.length * 0.9)] ?? 0;
  const mid = strip.filter((p) => { const t = p.x * dir.x + p.y * dir.y; return t > lo && t < hi; });
  const cx = mid.reduce((t, p) => t + p.x, 0) / mid.length, cy = mid.reduce((t, p) => t + p.y, 0) / mid.length;
  let xx = 0, xy = 0, yy = 0;
  for (const p of mid) { xx += (p.x - cx) ** 2; xy += (p.x - cx) * (p.y - cy); yy += (p.y - cy) ** 2; }
  const turn = 0.5 * Math.atan2(2 * xy, xx - yy);
  return { at: { x: cx, y: cy }, dir: { x: Math.cos(turn), y: Math.sin(turn) } };
}

function meet(p: Line, q: Line): Pt {
  const d = p.dir.x * q.dir.y - p.dir.y * q.dir.x;
  const t = ((q.at.x - p.at.x) * q.dir.y - (q.at.y - p.at.y) * q.dir.x) / d;
  return { x: p.at.x + t * p.dir.x, y: p.at.y + t * p.dir.y };
}

const gap = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);

for (const [name, paper, width, height, scale, units] of [["Letter", "letter", 279.4, 215.9, null, "m"], ["A4", "a4", 297, 210, 1250, "m"], ["A3", "a3", 420, 297, 750, "m"], ["Letter in feet", "letter", 279.4, 215.9, 1200, "ft"]] as const) {
  test(`the boundary printed on ${name} measures true to the stated scale`, async ({ page }) => {
    const parsed = parseRulePack(JSON.parse(await readFile("rules/ca/ns/onsite-sewage-2022.json", "utf8")));
    if (!parsed.ok) throw new Error("bad pack");
    const c = lotTraverse(demoProject(parsed.value)).corners;
    const [c1, c2, c3, , c5, c6] = c;
    if (!c1 || !c2 || !c3 || !c5 || !c6) throw new Error("the demo lot has six corners");

    await openDemo(page);
    if (units === "ft") {
      await openTab(page, "Lot");
      await page.getByRole("radio", { name: "Feet" }).check();
    }
    await openTab(page, "Print and files");
    await page.getByLabel("Paper").selectOption(paper);
    if (scale) await page.getByLabel("Scale").selectOption(String(scale));
    await page.getByRole("checkbox", { name: "Print the photo underneath" }).check();
    const pdf = await readPdf(new Uint8Array(await page.pdf({ preferCSSPageSize: true, printBackground: true })));

    expect(pdf.width).toBeCloseTo(width, 0);
    expect(pdf.height).toBeCloseTo(height, 0);
    const stated = Number(/Scale (?:1 in = \d+ ft \()?1:(\d+)/.exec(pdf.text)?.[1]);
    expect(stated).toBe(scale ?? 1000);
    expect(pdf.text).toContain("Not a survey");
    expect(pdf.pages).toBeGreaterThan(1);

    const west = printedSide(pdf.pink, c1, c2, c), north = printedSide(pdf.pink, c2, c3, c), east = printedSide(pdf.pink, c5, c6, c), road = printedSide(pdf.pink, c6, c1, c);
    const p1 = meet(road, west), p2 = meet(west, north), p6 = meet(east, road);
    for (const [printed, ground] of [[gap(p1, p2), gap(c1, c2)], [gap(p1, p6), gap(c1, c6)], [gap(p2, p6), gap(c2, c6)]] as const) {
      const expected = (ground * 1000) / stated;
      // Within a tenth of a millimetre on paper: about a hair's width.
      expect(Math.abs(printed - expected), `printed ${printed.toFixed(3)} mm, expected ${expected.toFixed(3)} mm`).toBeLessThan(0.1);
    }
  });
}

test("the second page lists the checks with their sources", async ({ page }) => {
  await openDemo(page);
  const pdf = await getDocument({ data: new Uint8Array(await page.pdf({ preferCSSPageSize: true })), verbosity: 0 }).promise;
  const text = (await Promise.all([2, 3, 4].filter((n) => n <= pdf.numPages).map(async (n) => (await (await pdf.getPage(n)).getTextContent()).items))).flat().map((t) => ("str" in t ? t.str : "")).join(" ").replace(/\s+/g, " ");
  expect(text).toContain("Checks for House by the road");
  expect(text).toContain("2 too close, 1 too close to call, 21 clear");
  expect(text).toContain("How well each position is known");
  expect(text).toMatch(/Stream Traced on the photo 1\.5 m/);
  expect(text).toContain("Last checked 2026-12-23");
  expect(text).toContain("Legal minimum: Nova Scotia On-site Sewage Disposal Systems Standard");
});
