// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { ROUTES } from "../routes.ts";
import { expect, hydrated, open, test } from "../fixtures.ts";
import { hooks } from "../hooks.ts";

/** Serious and critical WCAG 2.1 AA violations, one line each. */
async function violations(page: Page, include?: string): Promise<string[]> {
  let axe = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]);
  if (include) axe = axe.include(include);
  const { violations: found } = await axe.analyze();
  return found
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id} (${v.impact}, ${v.nodes.length}): ${v.nodes.slice(0, 3).map((n) => `${n.target.join(" ")} – ${n.failureSummary?.split("\n")[1]?.trim() ?? ""}`).join(" | ")}`);
}

for (const r of ROUTES) {
  test(`a11y/${r.id}: no serious WCAG 2.1 AA violation`, async ({ page, site }) => {
    test.skip(r.when?.(site) === false, "switched off here, or no example in the data");
    test.setTimeout(r.heavy ? 180_000 : 90_000);
    await page.goto(r.path(site));
    await hydrated(page);
    expect(await violations(page)).toEqual([]);
  });
}

test("a11y/search-dialog: no serious violation in the open search dialog", async ({ page }) => {
  await open(page, "/");
  await hooks.searchOpen(page).click();
  await expect(hooks.dialog(page)).toBeVisible();
  await hooks.dialog(page).getByRole("combobox").fill("данък");
  await expect(hooks.dialog(page).getByRole("option").nth(1)).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test("a11y/account-dialog: no serious violation in the open profile dialog", async ({ page }) => {
  await open(page, "/");
  await hooks.accountOpen(page).click();
  await expect(hooks.dialog(page)).toBeVisible();
  expect(await violations(page)).toEqual([]);
});

test("a11y/search-suggestions: no serious violation with the suggestions open", async ({ page }) => {
  await open(page, "/");
  await hooks.searchForm(page).locator("[name=q]").fill("данък");
  await expect(page.getByRole("option").first()).toBeVisible();
  expect(await violations(page)).toEqual([]);
});
