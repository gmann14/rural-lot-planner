import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { DEMO_RESULT, dragItem, expect, expectResult, openDemo, openTab, test } from "./helpers";

const finding = (page: Page, kind: string, text: string) => page.locator(`#to-look .finding.${kind}`, { hasText: text });

test("the demo opens showing all three results, each with its numbers and source", async ({ page }) => {
  await openDemo(page);
  await expect(page.locator(".tally li")).toHaveText(["2 too close", "1 too close to call", "21 clear"]);
  const short = finding(page, "fail", "Septic tank to Drilled well");
  await expect(short).toContainText("12.91 m ± 0.2 m, needs 15 m");
  await expect(short).toContainText("Legal minimum");
  await expect(short).toContainText("Section 4(1), Table 2");
  await expect(short).toContainText("June 2022");
  await expect(short.getByRole("link")).toHaveAttribute("href", /^https:\/\/novascotia\.ca\/.+\.pdf$/i);
  const open = finding(page, "undecided", "Septic bed to Stream");
  await expect(open).toContainText("29.70 m against a minimum of 30 m, but only good to 1.6 m");
  await expect(open).toContainText("Measure where Stream is on site, or move Septic bed 1.9 m further away");
  await expect(open).toContainText("Stream traced by eye 1 m, photo fit 0.41 m");
});

test("a better figure for the stream turns too close to call into an answer", async ({ page }) => {
  await openDemo(page);
  await page.locator("#item-stream").click();
  await page.getByLabel("How its position is known").selectOption("typed");
  await expect(page.locator("#blind summary")).toContainText("waiting for an accuracy");
  await expectResult(page, /^2 too close, \d+ too close to call/);
  await page.getByLabel("Good to (m)", { exact: true }).fill("0.1");
  await page.getByLabel("Good to (m)", { exact: true }).press("Enter");
  await expectResult(page, "3 too close, 21 clear");
  await expect(finding(page, "fail", "Septic bed to Stream")).toContainText("29.70 m ± 0.2 m, needs 30 m");
  // Dragging it ends the claim that it was measured.
  await page.locator("#map").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".message")).toContainText("its accuracy is now unknown");
  await expect(page.getByLabel("How its position is known")).toHaveValue("unknown");
});

test("dragging changes the checks, and undo takes back the whole drag", async ({ page }) => {
  await openDemo(page);
  await dragItem(page, "bed", 40, -60);
  await expect(finding(page, "fail", "Septic bed to Stream")).toHaveCount(1);
  await dragItem(page, "bed", -170, 0);
  await expect(page.locator("#to-look .finding", { hasText: "Septic bed to Stream" })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await expect(finding(page, "undecided", "Septic bed to Stream")).toContainText("29.70");
});

test("hiding every layer changes the picture but not the checks", async ({ page }) => {
  await openDemo(page);
  const before = await page.locator("#to-look .findings").innerText();
  const count = await page.locator(".verdict").innerText();
  await expect(page.locator("#map [data-item]").first()).toBeAttached();
  for (const name of ["Photo", "Buildings", "Septic", "Water", "Access", "Trees"]) await page.getByRole("checkbox", { name, exact: true }).uncheck();
  await expect(page.locator("#map [data-item]")).toHaveCount(0);
  expect(await page.locator("#to-look .findings").innerText()).toBe(before);
  expect(await page.locator(".verdict").innerText()).toBe(count);
});

test("the keyboard alone can choose, move, turn and remove a building", async ({ page }) => {
  await openDemo(page);
  await page.locator("#item-house").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("East (m)")).toHaveValue("40");
  await page.locator("#map").focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Shift+ArrowUp");
  await page.keyboard.press("]");
  await expect(page.getByLabel("East (m)")).toHaveValue("40.5");
  await expect(page.getByLabel("North (m)")).toHaveValue("29");
  await expect(page.getByLabel("Turn (°)")).toHaveValue("1.4");
  await page.keyboard.press("Delete");
  await expect(page.locator("#item-house")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(page.locator("#item-house")).toHaveCount(1);
  await page.locator("#tab-layout").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#tab-compare")).toBeFocused();
  await expect(page.locator("#tab-compare")).toHaveAttribute("aria-selected", "true");
});

test("a value typed just before a button is pressed is kept, and the press still counts", async ({ page }) => {
  await openDemo(page);
  await page.locator("#item-house").click();
  await page.getByLabel("East (m)").fill("44");
  await page.getByRole("button", { name: "Turn 90°" }).click();
  await expect(page.getByLabel("East (m)")).toHaveValue("44");
  await expect(page.getByLabel("Turn (°)")).toHaveValue("92.4");
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  // Enter keeps the value too, as one step.
  await page.getByLabel("East (m)").fill("45");
  await page.getByLabel("East (m)").press("Enter");
  await expect(page.getByLabel("East (m)")).toHaveValue("45");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
});

test("a building that crosses the inside corner of the lot fails", async ({ page }) => {
  await openDemo(page);
  await page.locator("#item-house").click();
  // The notch corner of the demo lot, with every corner of the house still inside the lot.
  const corner = await page.evaluate(() => {
    const c = document.querySelectorAll("#map .corner")[3];
    return { x: Number(c?.getAttribute("cx")), y: Number(c?.getAttribute("cy")) };
  });
  const box = await page.locator('#map [data-item="house"] .body').first().boundingBox();
  const stage = await page.locator("#map").boundingBox();
  if (!box || !stage) throw new Error("no map");
  await dragItem(page, "house", stage.x + corner.x - (box.x + box.width / 2), stage.y + corner.y - (box.y + box.height / 2));
  await page.getByLabel("Turn (°)").fill("45");
  await page.getByLabel("Turn (°)").press("Enter");
  await expect(page.locator("#to-look .finding.fail", { hasText: "House crosses" }).first()).toBeVisible();
});

test("a lot can be entered from scratch by pasting its calls", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Print and files");
  await page.getByRole("button", { name: "Start an empty lot" }).click();
  await expect(page.getByRole("tab", { name: "Lot" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("textbox", { name: /One side per line/ }).fill("N 0-00 E 40\nN 90-00 E 60\nS 0-00 E 40.05\nS 90-00 W 60");
  await page.getByRole("button", { name: "Use these calls" }).click();
  await expect(page.locator(".facts")).toContainText("50 mm");
  await expect(page.locator(".facts")).toContainText("1 in 4,001");
  await openTab(page, "Layout");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator(".items button")).toHaveCount(1);
  // A new lot belongs to no region until one is chosen, and the page says so everywhere.
  await expectResult(page, "No rules are being checked");
  await expect(page.locator(".verdict")).toContainText("Drawing and measuring still work");
  await openTab(page, "Compare");
  await expect(page.locator(".compare")).toContainText("No rules are being checked");
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.locator("#print .sheet")).toContainText("No rules are being checked");
  await expect(page.locator("#print .check-list")).toContainText("No rules are being checked");
  await openTab(page, "Layout");
  await page.getByLabel("East (m)").fill("0");
  await page.getByLabel("East (m)").press("Enter");
  await expectResult(page, "1 clash. No rules are being checked");
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expectResult(page, DEMO_RESULT);
});

test("rules start when a region is chosen, and wait for the accuracy of the lot lines", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Print and files");
  await page.getByRole("button", { name: "Start an empty lot" }).click();
  await page.getByRole("textbox", { name: /One side per line/ }).fill("N 0-00 E 60\nN 90-00 E 80\nS 0-00 E 60\nS 90-00 W 80");
  await page.getByRole("button", { name: "Use these calls" }).click();
  await openTab(page, "Layout");
  await page.getByRole("combobox", { name: "What", exact: true }).selectOption("septic-bed");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Choose rules" }).click();
  await page.getByLabel("Region").selectOption({ label: "Nova Scotia, Canada: Nova Scotia septic clearances" });
  await page.getByRole("button", { name: "Check these rules" }).click();
  await expect(page.locator(".pack")).toContainText("Nova Scotia septic clearances");
  await openTab(page, "Layout");
  await expectResult(page, "1 too close to call");
  await page.getByRole("button", { name: "Say how accurate" }).click();
  await expect(page.getByLabel("How the lot lines are known")).toBeFocused();
  await page.getByLabel("How the lot lines are known").selectOption("survey");
  await page.getByLabel("Good to (m)", { exact: true }).fill("0.05");
  await page.getByLabel("Good to (m)", { exact: true }).press("Enter");
  await expectResult(page, "1 clear");
});

test("feet change the scales and the readings, and the rule keeps the document's own unit", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Lot");
  await page.getByRole("radio", { name: "Feet" }).check();
  await openTab(page, "Layout");
  await expect(finding(page, "fail", "Septic tank to Drilled well")).toContainText("needs 15 m (49.2 ft)");
  await openTab(page, "Print and files");
  await expect(page.getByLabel("Scale")).toContainText("1 in = 100 ft (1:1200)");
  await expect(page.locator(".preview")).toContainText(/\d+ ft/);
  await page.waitForTimeout(700);
  await page.reload();
  await page.locator("#tab-print").click();
  await expect(page.getByLabel("Scale")).toContainText("1 in =");
});

test("a bad line in the pasted calls is named and nothing changes", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Lot");
  await page.getByText("Paste a list of calls").click();
  await page.getByRole("textbox", { name: /One side per line/ }).fill("N 0-00 E 40\nnorth a bit\nS 45 W 60");
  await page.getByRole("button", { name: "Use these calls" }).click();
  await expect(page.locator(".message.bad")).toContainText("Line 2");
  await expect(page.locator(".calls tbody tr")).toHaveCount(6);
});

test("a photo is lined up by clicking corners, and the fit shows its error", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Photo");
  await expect(page.locator(".facts")).toContainText("0.32 m");
  await page.locator("#photo-open-file").setInputFiles("public/demo-aerial.jpg");
  await expect(page.locator("#mark-0")).toHaveText("Click it now");
  await expect(page.locator(".facts")).toHaveCount(0);
  // The corners as they appear in the demo picture, in its own pixels.
  const corners = [[544, 1058], [288, 370], [688, 217]] as const;
  const click = async ([x, y]: readonly [number, number]): Promise<void> => {
    const at = await page.locator("#map image").evaluate((el, p) => {
      const m = (el as SVGImageElement).getScreenCTM();
      const q = m ? new DOMPoint(p[0], p[1]).matrixTransform(m) : { x: 0, y: 0 };
      return { x: q.x, y: q.y };
    }, [x, y] as const);
    await page.mouse.click(at.x, at.y);
  };
  await click(corners[0]);
  await click(corners[1]);
  await expect(page.locator(".facts")).toContainText("needs a third point");
  await click(corners[2]);
  await expect(page.locator(".facts")).toContainText(/Worst miss\s*0\.\d\d m/);
  await expect(page.locator(".facts")).toContainText("18.0 cm per pixel");
});

test("a saved file opens again with the same result, and a wrong file changes nothing", async ({ page }) => {
  await openDemo(page);
  await dragItem(page, "bed", -120, -60);
  await expect(page.locator("#to-look")).toContainText("Big oak");
  const before = await page.locator("#to-look .findings").innerText();
  await openTab(page, "Print and files");
  const [saved] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Save a file" }).click()]);
  const path = await saved.path();
  expect(saved.suggestedFilename()).toBe("demo-lot-invented.lot.json");
  await page.getByRole("button", { name: "Start an empty lot" }).click();
  await openTab(page, "Print and files");
  await page.locator("#file-open-file").setInputFiles({ name: "notes.json", mimeType: "application/json", buffer: Buffer.from('{"hello":1}') });
  await expect(page.locator(".message.bad")).toContainText("notes.json was not opened");
  await page.locator("#file-open-file").setInputFiles({ name: "lot.json", mimeType: "application/json", buffer: await readFile(path) });
  await expect(page.locator(".message")).toContainText("Opened lot.json");
  await openTab(page, "Layout");
  expect(await page.locator("#to-look .findings").innerText()).toBe(before);
});

test("work is still there after a reload", async ({ page }) => {
  await openDemo(page);
  await page.locator("#item-house").click();
  await page.getByLabel("East (m)").fill("43.21");
  await page.getByLabel("East (m)").press("Tab");
  await page.waitForTimeout(700);
  await page.reload();
  await page.locator("#item-house").click();
  await expect(page.getByLabel("East (m)")).toHaveValue("43.21");
});

test("a rule of your own needs a source before it can be called a legal minimum", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Rules");
  await page.getByText("Add a rule of your own").click();
  await page.getByLabel("Applies to").selectOption("structure");
  await page.getByLabel("Measured from").selectOption("lot-line");
  await page.getByLabel("Minimum (m)").fill("25");
  await page.getByLabel("What kind of number").selectOption("legal-minimum");
  await page.getByRole("button", { name: "Add the rule" }).click();
  await expect(page.locator(".message.bad")).toContainText("was not added");
  await expect(page.getByLabel("Minimum (m)")).toHaveValue("25");
  await page.getByLabel("What kind of number").selectOption("working-figure");
  await page.getByLabel("Where it comes from").fill("My own choice");
  await page.getByRole("button", { name: "Add the rule" }).click();
  await openTab(page, "Layout");
  await expect(page.locator("#to-look .finding.fail", { hasText: "My own choice" }).first()).toContainText("Working figure");
});

test("a stream can be drawn on the map and is checked at once", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("combobox", { name: "What", exact: true }).selectOption("stream");
  await page.getByRole("button", { name: "Draw it" }).click();
  const bed = await page.locator('#map [data-item="bed"] .body').first().boundingBox();
  if (!bed) throw new Error("no bed");
  await page.mouse.click(bed.x, bed.y - 40);
  await page.mouse.click(bed.x + bed.width, bed.y - 40);
  await page.locator("#map").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#to-look .finding.fail", { hasText: "Septic bed to Stream 2" })).toHaveCount(1);
});

test("comparing layouts shows each result, and choosing one opens it", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Compare");
  const row = page.locator(".compare tbody tr").first();
  await expect(row.locator("td").nth(0)).toHaveText("2 too close1 too close to call21 clear");
  await expect(row.locator("td").nth(1)).toHaveText("24 clear");
  await expect(row.locator("td").nth(2)).toHaveText("1 clash1 too close to call23 clear");
  await page.getByRole("button", { name: "House at the back" }).click();
  await expectResult(page, "24 clear");
});

for (const [width, height] of [[1280, 800], [390, 844], [320, 640]] as const) {
  test(`every tab fits at ${width} pixels wide and every control has a name`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openDemo(page);
    await page.locator("#item-drive").click();
    for (const tab of ["Layout", "Compare", "Lot", "Photo", "Rules", "Print and files"]) {
      await openTab(page, tab);
      await expect(page.locator("#panel")).toHaveAttribute("data-tab", /.+/);
      const r = await page.evaluate(() => {
        for (const d of document.querySelectorAll("details")) d.open = true;
        const panel = document.getElementById("panel");
        const nameless = [...document.querySelectorAll("button, input, select, textarea")]
          .filter((e) => e.getAttribute("aria-hidden") !== "true")
          .filter((e) => !(e.getAttribute("aria-label") || e.textContent?.trim() || ("labels" in e && (e.labels as NodeListOf<HTMLLabelElement> | null)?.length)))
          .map((e) => e.outerHTML.slice(0, 120));
        const ids = [...document.querySelectorAll("[id]")].map((e) => e.id);
        const least = innerWidth < 768 ? 42 : 36;
        const small = [...document.querySelectorAll<HTMLElement>("#panel select")].filter((e) => e.offsetParent && e.offsetHeight < least).map((e) => `${e.id} ${e.offsetHeight}`);
        return { page: document.documentElement.scrollWidth - innerWidth, panel: panel ? panel.scrollWidth - panel.clientWidth : -1, nameless, small, repeated: ids.filter((id, i) => ids.indexOf(id) !== i) };
      });
      expect(r, tab).toEqual({ page: 0, panel: 0, nameless: [], small: [], repeated: [] });
    }
  });
}

test("two tabs stay in step, so neither loses the other's work", async ({ page, context }) => {
  await openDemo(page);
  const other = await context.newPage();
  await openDemo(other);
  await other.locator("#item-house").click();
  await other.locator("#sel-name").fill("Cabin");
  await other.locator("#sel-name").press("Enter");
  await expect(page.locator("#item-house")).toContainText("Cabin");
  await expect(page.locator(".message")).toContainText("changed in another tab");
  // A change made here next keeps the change made there.
  await page.locator("#item-garage").click();
  await page.locator("#sel-name").fill("Workshop");
  await page.locator("#sel-name").press("Enter");
  await expect(other.locator("#item-garage")).toContainText("Workshop");
  await expect(other.locator("#item-house")).toContainText("Cabin");
  await expect(page.locator("#item-house")).toContainText("Cabin");
  // Undo goes back past the other tab's change too.
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("#item-house")).toContainText("House");
  await expect(other.locator("#item-house")).toContainText("House");
});

test("a building within a hair of the lot line may cross it, even with no rules", async ({ page }) => {
  await openDemo(page);
  await openTab(page, "Print and files");
  await page.getByRole("button", { name: "Start an empty lot" }).click();
  await page.getByRole("textbox", { name: /One side per line/ }).fill("N 0-00 E 60\nN 90-00 E 80\nS 0-00 E 60\nS 90-00 W 80");
  await page.getByRole("button", { name: "Use these calls" }).click();
  await page.getByLabel("How the lot lines are known").selectOption("survey");
  await page.getByLabel("Good to (m)", { exact: true }).fill("0.05");
  await page.getByLabel("Good to (m)", { exact: true }).press("Enter");
  await openTab(page, "Layout");
  await page.getByRole("combobox", { name: "What", exact: true }).selectOption("house");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const half = Number(await page.getByLabel("Length (m)").inputValue()) / 2;
  await page.getByLabel("Turn (°)").fill("0");
  await page.getByLabel("Turn (°)").press("Enter");
  await page.getByLabel("East (m)").fill(String(half + 0.1));
  await page.getByLabel("East (m)").press("Enter");
  await expectResult(page, "1 too close to call. No rules are being checked");
  await expect(page.locator(".verdict")).toContainText("1 too close to call");
  await expect(page.locator("#to-look")).toContainText("so it may cross it");
});
