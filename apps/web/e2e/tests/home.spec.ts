// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Page } from "@playwright/test";
import type { Finding } from "@murtvi/schema";
import { expect, open, test } from "../fixtures.ts";
import { digits, hooks, linked, PROBLEM } from "../hooks.ts";

/** The home page's own job: say what the site does, start the reader, show one problem whole. */

const LABEL = { proven: "Потвърдено от юрист", probable: "Вероятно", signal: "За проверка" } as const;

test("home/start: the search and the three questions are on a phone's first screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/");
  await expect(hooks.searchForm(page).locator("[name=q]")).toBeInViewport({ ratio: 1 });
  for (const href of ["/proveri/np", "/proveri", "/aktove"]) await expect(page.locator(`main nav a[href="${href}"]`), href).toBeInViewport({ ratio: 1 });
});

test("home/lead: one problem with its tier, both texts and what is not proved", async ({ page, request }) => {
  await open(page, "/");
  const part = page.locator("main section#problem");
  const [id] = await linked(part, PROBLEM);
  const { finding } = (await (await request.get(`/api/v1/findings/${id}.json`)).json()) as { finding: Finding };
  expect(finding.tier).not.toBe("signal");
  await expect(part.getByText(LABEL[finding.tier], { exact: true })).toBeVisible();
  await expect(part.locator("mark")).toBeVisible();
  await expect(hooks.trust(page)).toBeVisible();
  await part.getByRole("link").first().click();
  await expect(page).toHaveURL(new RegExp(`/nahodka/${id}$`));
});

test("home/more: other problems, never „За проверка“, each from another curated act", async ({ page, request, site }) => {
  await page.goto("/");
  const ids = await linked(page.locator("main section#problem, main section#more"), PROBLEM);
  expect(ids.length).toBeGreaterThan(1);
  const acts: string[] = [];
  for (const id of ids) {
    const { finding } = (await (await request.get(`/api/v1/findings/${id}.json`)).json()) as { finding: Finding };
    expect(finding.tier, id).not.toBe("signal");
    expect(finding.act, id).not.toBe(site.automatic);
    acts.push(finding.act);
  }
  expect(new Set(acts).size).toBe(ids.length);
});

test("home/links: every figure and „всички“ lead to a page that is there", async ({ page, request }) => {
  await page.goto("/");
  const hrefs = await page.locator('main a[href]:not([href^="/nahodka/"]):not([href^="/akt/"])').evaluateAll((as) => [...new Set(as.map((a) => a.getAttribute("href")!))]);
  for (const h of hrefs) {
    if (h.startsWith("#") || h.startsWith("/#")) await expect(page.locator(h.slice(h.indexOf("#"))), h).toBeAttached();
    else expect((await request.get(h)).status(), h).toBe(200);
  }
});

/** The sums under the map, opened: references and problems. */
async function mapSums(page: Page) {
  const map = page.locator("main section#karta");
  await map.locator("summary").click();
  const cells = await map.locator("table tfoot td, table tfoot th").allInnerTexts();
  return { rows: map.locator("table tbody tr"), refs: Number(/\d+$/.exec(digits(cells.at(-2)!))![0]), problems: Number(/\d+$/.exec(digits(cells.at(-1)!))![0]) };
}

test("home/map: every curated act and every problem of the headline is on the map", async ({ page, site }) => {
  await open(page, "/");
  const sums = await mapSums(page);
  await expect(sums.rows).toHaveCount(site.totals.acts);
  expect(sums.problems).toBe(site.totals.proven + site.totals.probable + (site.totals.signalRanges ?? site.totals.signal));
});

test("home/map-keyboard: the map is one stop of the Tab key, and its table leads on", async ({ page }) => {
  await open(page, "/");
  const map = page.locator("main section#karta");
  const stops = () => map.locator("a[href], button, summary, [tabindex]").evaluateAll((els) => els.filter((e) => (e as HTMLElement).tabIndex >= 0 && e.checkVisibility()).map((e) => e.tagName));
  expect(await stops()).toEqual(["SUMMARY"]);
  await map.locator("summary").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.getAttribute("href"))).toMatch(/^\/akt\//);
});

test("home/map-references: the map draws the references the page says were checked", async ({ page, site }) => {
  await open(page, "/");
  expect((await mapSums(page)).refs).toBe(site.totals.references);
});
