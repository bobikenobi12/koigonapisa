// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MISSING, NOT_LISTED, REDIRECTS, ROUTES } from "../routes.ts";
import { expect, test } from "../fixtures.ts";
import { hooks } from "../hooks.ts";

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../app/[locale]");

test("routes/complete: every page of the app is in the manifest", () => {
  const pages = readdirSync(APP, { recursive: true, encoding: "utf8" })
    .filter((f) => path.basename(f) === "page.tsx")
    // route groups („(marketing)“) are not part of the address
    .map((f) => path.dirname(f).split(path.sep).filter((s) => s !== "." && !/^\(.*\)$/.test(s)).join("/"));
  const listed = new Set([...ROUTES.map((r) => r.page), ...Object.keys(NOT_LISTED)]);
  expect(pages.filter((p) => !listed.has(p)), "pages without a route in e2e/routes.ts").toEqual([]);
  expect([...listed].filter((p) => !pages.includes(p)), "routes whose page is gone").toEqual([]);
});

for (const r of REDIRECTS) {
  test(`redirect/${r.id}: the old address leads to the page that took over`, async ({ request, site, baseURL }) => {
    test.skip(r.when?.(site) === false, "switched off here, or no example in the data");
    const res = await request.get(r.from(site), { maxRedirects: 0 });
    expect(res.status()).toBe(r.status ?? 308);
    const to = new URL(res.headers().location!, baseURL);
    expect(to.pathname + to.search + to.hash).toBe(r.to(site));
  });
}

for (const r of MISSING) {
  test(`missing/${r.id}: a real 404 with a way on`, async ({ page, site }) => {
    test.skip(r.when?.(site) === false, "switched off here");
    const res = await page.goto(r.path(site));
    // A loading.tsx above the page would stream a 200 before notFound() is reached: keep it a 404.
    expect(res?.status()).toBe(404);
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute("content", /noindex/);
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(hooks.searchForm(page), "a search field").toBeVisible();
    await expect(page.locator('main a[href="/"], main a[href="/aktove"]').first(), "a link on").toBeVisible();
  });
}
