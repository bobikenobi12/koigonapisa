// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Page } from "@playwright/test";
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
  const table = page.locator("#tablitsa-v-teksta .k-lawt").first();
  const box = table.locator(".k-lawt__box");
  await expect(table.locator(".k-lawt__hint")).toBeVisible();
  expect(await box.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeGreaterThan(100);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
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

// real annexes and articles with tables, wide and narrow; the ones this data does not have are left out
const TABLES = ["/akt/ppzzki/pril-20", "/akt/ppzlod/pril-3", "/akt/zdvp/chl-21", "/akt/zkpo/chl-260ya17"];
test("ui/law-table-room: a table takes the room there is, and says it goes on exactly when it does", async ({ page }) => {
  let seen = 0;
  for (const path of TABLES) {
    for (const width of [320, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const res = await page.goto(path);
      if (res!.status() !== 200 || !(await page.locator("main .k-lawt").count())) break;
      seen++;
      await expect(page.locator('main [data-testid="provision-text"] .k-lawt[data-over]').first()).toBeVisible();
      const tables = await page.locator('main [data-testid="provision-text"] .k-lawt').evaluateAll((list) =>
        list.map((t) => {
          const box = t.querySelector(".k-lawt__box")!;
          return { over: box.scrollWidth > box.clientWidth + 1, hint: t.querySelector(".k-lawt__hint")!.getBoundingClientRect().height > 8, focus: box.hasAttribute("tabindex"), right: t.getBoundingClientRect().right };
        }),
      );
      for (const t of tables) {
        expect(t.hint, `${path} at ${width}: the line over the table`).toBe(t.over);
        if (t.over) expect(t.focus, `${path} at ${width}: reached with the keyboard`).toBe(true);
        expect(t.right, `${path} at ${width}`).toBeLessThanOrEqual(width);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${path} at ${width}`).toBeLessThanOrEqual(width);
    }
  }
  test.skip(!seen, "no such table in the data");
});

test("ui/law-table-reader: in the whole text of an act too", async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const res = await page.goto("/akt/ppzzki?chast=vsichki");
    const table = page.locator('[data-testid="act-text"] .k-lawt[data-cols="6"]').first();
    test.skip(res!.status() !== 200 || !(await table.count()), "no such table in the data");
    await table.scrollIntoViewIfNeeded();
    await expect(table).toHaveAttribute("data-over", /true|false/);
    const seen = await table.evaluate((t) => {
      const box = t.querySelector(".k-lawt__box")!;
      return { over: box.scrollWidth > box.clientWidth + 1, hint: t.querySelector(".k-lawt__hint")!.getBoundingClientRect().height > 8, width: t.getBoundingClientRect().width, words: t.parentElement!.getBoundingClientRect().width };
    });
    expect(seen.hint).toBe(seen.over);
    if (width === 1440) expect(seen.width, "wider than the measure of the words").toBeGreaterThan(seen.words);
    else expect(seen.over).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

const PAPER = { light: "rgb(250, 250, 248)", dark: "rgb(18, 20, 23)" };
const BAR = { light: "#fafaf8", dark: "#121417" };
type Theme = keyof typeof PAPER;

/** The theme of the open page. */
async function expectTheme(page: Page, theme: Theme) {
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  await expect(page.locator("body")).toHaveCSS("background-color", PAPER[theme]);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe(theme);
  await expect(page.locator('meta[name="theme-color"]')).toHaveCount(1);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", BAR[theme]);
}
/** Every theme the page has had since its <body> began: one, or there was a flash. */
const seen = (page: Page) => page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]);

test("ui/theme: light without a choice, whatever the system says; a choice is kept", async ({ page }) => {
  await page.addInitScript(() => {
    const themes = new Set<string>();
    (window as unknown as { seen: Set<string> }).seen = themes;
    const note = () => document.body && themes.add(document.documentElement.dataset.theme ?? "none");
    new MutationObserver(note).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-theme"] });
  });
  await page.emulateMedia({ colorScheme: "dark" });
  // React draws these two anew in the browser: the page outside the site's shell, and a missing thread
  const drawnAnew = ["/nyama.txt", "/forum/t/nyama"];
  for (const path of drawnAnew) {
    await page.goto(path);
    await expectTheme(page, "light");
  }
  await page.goto("/");
  await expectTheme(page, "light");
  expect(await seen(page)).toEqual(["light"]);
  await hydrated(page);
  await page.emulateMedia({ colorScheme: "light" });
  await page.emulateMedia({ colorScheme: "dark" });
  await expectTheme(page, "light");

  await page.getByRole("button", { name: "Тъмна тема" }).click();
  await expectTheme(page, "dark");
  await page.emulateMedia({ colorScheme: "light" });
  for (const path of drawnAnew) {
    await page.goto(path);
    await expectTheme(page, "dark");
  }
  await page.goto("/aktove");
  await expectTheme(page, "dark");
  expect(await seen(page)).toEqual(["dark"]);
  await hydrated(page);
  // a page opened by the router keeps it too
  await page.locator('a[href="/"]').first().click();
  await expect(page).toHaveURL(/\/$/);
  await expectTheme(page, "dark");

  await page.emulateMedia({ colorScheme: "dark" });
  await page.getByRole("button", { name: "Светла тема" }).click();
  await expectTheme(page, "light");
  await page.reload();
  await expectTheme(page, "light");
  expect(await seen(page)).toEqual(["light"]);
});
