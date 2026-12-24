/** Takes the README pictures of the demo lot from the built site. Run `npm run build` first. */
import { createCanvas } from "@napi-rs/canvas";
import { chromium } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { preview } from "vite";

const server = await preview({ preview: { port: 4180, strictPort: true }, logLevel: "error" });
const browser = await chromium.launch();

async function open(options) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  await page.goto("http://localhost:4180/");
  await page.waitForSelector(".verdict");
  await page.evaluate(() => document.fonts.ready);
  return page;
}

async function desktop() {
  const page = await open({ viewport: { width: 1360, height: 850 }, deviceScaleFactor: 1.5 });
  await page.click("#item-bed");
  await page.mouse.move(5, 5);
  await page.evaluate(() => { document.activeElement?.blur(); document.getElementById("panel")?.scrollTo(0, 0); });
  await page.waitForTimeout(300);
  await page.screenshot({ path: "docs/planner.jpg", type: "jpeg", quality: 82 });
  await page.click("#tab-print");
  const pdf = await getDocument({ data: new Uint8Array(await page.pdf({ preferCSSPageSize: true, printBackground: true })), verbosity: 0 }).promise;
  const sheet = await pdf.getPage(1);
  const viewport = sheet.getViewport({ scale: 2 });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  await sheet.render({ canvas, canvasContext: canvas.getContext("2d"), viewport }).promise;
  await writeFile("docs/printed-sheet.png", canvas.toBuffer("image/png"));
}

async function phone() {
  const page = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: "docs/phone.jpg", type: "jpeg", quality: 82 });
}

/** The picture shown when somebody shares a link to the page. */
async function linkPreview() {
  const page = await open({ viewport: { width: 1200, height: 630 } });
  await page.waitForTimeout(300);
  await page.screenshot({ path: "public/preview.jpg", type: "jpeg", quality: 82 });
}

await Promise.all([desktop(), phone(), linkPreview()]);
await browser.close();
await server.close();
