// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, hydrated, test } from "../fixtures.ts";
import { hooks } from "../hooks.ts";

/** What the design system's own parts promise (docs/DESIGN.md), on the pages that use them. */

test("ui/day: a day is written as дд.мм.гггг, and one that is not a day is said and not sent", async ({ page, site }) => {
  await page.goto("/proveri");
  await hydrated(page);
  const field = page.locator('main [name="den"]');
  await field.fill("31.02.2020");
  await page.locator('main [name="q"]').fill("чл. 5 ГПК");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await page.keyboard.press("Enter");
  await expect(field).toBeFocused();
  await expect(page).not.toHaveURL(/den=/);
  await field.fill(site.asOf);
  await field.press("Tab");
  await expect(field).toHaveValue(site.asOf.split("-").reverse().join("."));
  await expect(field).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.locator('main input[type="date"]:not([aria-hidden])')).toHaveCount(0);
});

test("ui/textarea: a text over the limit stays whole and says so", async ({ page }) => {
  await page.goto("/dizain");
  await hydrated(page);
  const area = page.locator("#d-note");
  await area.fill("а".repeat(170));
  await expect(area).toHaveValue("а".repeat(170));
  await expect(area).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("main")).toContainText("по-дълъг с 10 знака");
});

test("ui/hash: a malformed address after # breaks nothing", async ({ page, trouble }) => {
  await page.goto("/metodologia#%");
  await hydrated(page);
  await page.goto("/rechnik#50%");
  await hydrated(page);
  expect(trouble.console).toEqual([]);
});

test("ui/list-head: a list opens with its filters, and its name stands beside the count", async ({ page }) => {
  for (const path of ["/aktove", "/problemi", "/komisii", "/pokritie"]) {
    await page.goto(path);
    const h1 = page.locator("h1");
    expect(Number.parseFloat(await h1.evaluate((e) => getComputedStyle(e).fontSize)), path).toBeLessThan(26);
    await expect(page.getByTestId("list-head").locator("[aria-live]"), path).toHaveText(/\d/);
  }
});

test("ui/print: paper is light in the dark theme and a table keeps its columns", async ({ page }) => {
  await page.emulateMedia({ media: "print", colorScheme: "dark" });
  await page.setViewportSize({ width: 680, height: 960 });
  await page.goto("/aktove");
  await page.evaluate(() => (document.documentElement.dataset.theme = "dark"));
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(255, 255, 255)");
  expect(await page.locator("main table tbody tr").first().evaluate((e) => getComputedStyle(e).display)).toBe("table-row");
});

test("ui/sort-phone: a stacked table can be sorted", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/aktove");
  await hydrated(page);
  await page.getByText(/^Подредени по/).click();
  await page.locator('.k-table-sort a[href*="podredba="]').first().click();
  await expect(page).toHaveURL(/podredba=/);
});

test("ui/support-link: the footer names the support page on every page, also on those the build wrote", async ({ page, site }) => {
  test.skip(!site.features.support, "switched off here");
  test.slow();
  for (const path of ["/", "/rechnik", "/danni", "/za-proekta", "/metodologia", "/aktove", "/proveri", "/tarsene"]) {
    // a page of the build is written again on a visit after its first minute
    await expect
      .poll(async () => (await page.goto(path), hooks.footer(page).locator('a[href="/podkrepa"]').count()), { timeout: 90_000, intervals: [500, 2000, 5000], message: path })
      .toBe(1);
  }
});

test("ui/law-table: a table in the law's text scrolls in its own box on a phone, says so, and is whole on paper", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/dizain");
  const table = page.locator("#tablitsa .k-lawt").first();
  const box = table.locator(".k-lawt__box");
  await expect(table.locator(".k-lawt__hint")).toBeVisible();
  expect(await box.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeGreaterThan(100);
  expect(await page.locator("#tablitsa").evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  await box.evaluate((e) => e.scrollTo(e.scrollWidth, 0));
  // the row's name stays in sight
  expect(await box.evaluate((e) => Math.round(e.querySelector("tbody th")!.getBoundingClientRect().left - e.getBoundingClientRect().left))).toBe(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(table.locator(".k-lawt__hint")).toBeHidden();
  await page.setViewportSize({ width: 680, height: 960 });
  await page.emulateMedia({ media: "print" });
  await expect(table.locator(".k-lawt__hint")).toBeHidden();
  expect(await box.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
});
