// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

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

test("home/map: the table under the map says the same as the API", async ({ page, site }) => {
  await open(page, "/");
  const map = page.locator("main section#karta");
  await map.locator("summary").click();
  const foot = digits(await map.locator("table tfoot, table tr:last-child").last().innerText());
  expect(foot).toContain(String(site.totals.references));
  await expect(map.locator("table tbody tr")).toHaveCount(site.totals.acts);
});
