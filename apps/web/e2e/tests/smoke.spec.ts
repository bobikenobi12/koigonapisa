// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { ROUTES } from "../routes.ts";
import { expect, hydrated, test } from "../fixtures.ts";
import { hooks } from "../hooks.ts";

/** Every page answers, has the parts every page has, and complains about nothing. */
for (const r of ROUTES) {
  test(`smoke/${r.id}: answers with the parts every page has`, async ({ page, site, trouble }) => {
    test.skip(r.when?.(site) === false, "switched off here, or no example in the data");
    if (r.heavy) test.slow();
    const res = await page.goto(r.path(site));
    expect(res?.status(), "status").toBe(r.status ?? 200);

    await expect(page.locator("html")).toHaveAttribute("lang", "bg");
    await expect(page).toHaveTitle(/\S.{4,}/);
    await expect(page.getByRole("main")).toHaveCount(1);
    await expect(page.locator("header").first()).toBeVisible();
    await expect(hooks.footer(page)).toBeAttached();
    await expect(page.locator("h1"), "exactly one h1").toHaveCount(1);
    await expect(page.locator("h1")).toHaveText(/\S/);

    const canonical = page.locator('head link[rel="canonical"]');
    if (r.canonical === "noindex") {
      await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
    } else {
      await expect(canonical).toHaveCount(1);
      const url = new URL((await canonical.getAttribute("href"))!);
      expect(decodeURIComponent(url.pathname + url.search), "canonical").toBe(decodeURIComponent(r.canonical(site)));
      await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /\S.{20,}/);
    }

    await hydrated(page);
    // late errors: a chunk that does not load, a hydration mismatch, a fetch after load
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
    // production React reports a mismatch as #418, #423 or #425; a development one in words
    const hydration = trouble.console.filter((m) => /hydrat|Minified React error #4(18|21|22|23|25)/i.test(m));
    expect(hydration, "hydration").toEqual([]);
    expect(trouble.console, "console errors").toEqual([]);
    expect(trouble.requests, "failed requests").toEqual([]);
  });
}
