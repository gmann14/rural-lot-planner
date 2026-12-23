import { test as base, expect, type Page } from "@playwright/test";

/** Every test fails on a page error, a console warning, or a request to any other site. */
export const test = base.extend<{ watched: void }>({
  watched: [async ({ page }, use) => {
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(String(e)));
    page.on("console", (m) => { if (["error", "warning"].includes(m.type())) problems.push(m.text()); });
    page.on("request", (r) => {
      const u = new URL(r.url());
      if (["http:", "https:", "ws:", "wss:"].includes(u.protocol) && u.host !== "localhost:4173") problems.push(`asked for ${r.url()}`);
    });
    await use();
    expect(problems).toEqual([]);
  }, { auto: true }],
});
export { expect };

/** The first layout of the demo shows all three results as soon as the page opens. */
export const DEMO_RESULT = "2 too close, 1 too close to call, 21 clear";
/** The summary as a screen reader hears it. The coloured counts are built from the same numbers. */
export const expectResult = (page: Page, text: string | RegExp): Promise<void> => expect(page.locator("#live")).toHaveText(text);

export async function openDemo(page: Page): Promise<void> {
  await page.goto("/");
  await expectResult(page, DEMO_RESULT);
}

export const openTab = (page: Page, name: string): Promise<void> => page.getByRole("tab", { name }).click();

/** Drags the middle of something on the map by a number of pixels. */
export async function dragItem(page: Page, id: string, dx: number, dy: number): Promise<void> {
  const box = await page.locator(`#map [data-item="${id}"] .body`).first().boundingBox();
  if (!box) throw new Error(`${id} is not on the map`);
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
}
