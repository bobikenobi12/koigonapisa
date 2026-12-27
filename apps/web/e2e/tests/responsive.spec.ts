// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { ROUTES } from "../routes.ts";
import { expect, hydrated, test } from "../fixtures.ts";
import { hooks } from "../hooks.ts";

/** What sticks out to the right, for the report: not what a sideways scroller holds. */
const wide = (vw: number) => {
  const clipped = (e: Element) => {
    for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).overflowX !== "visible") return true;
    return false;
  };
  return Array.from(document.querySelectorAll("body *"))
    .filter((e) => e.getBoundingClientRect().right > vw + 1 && !clipped(e))
    .slice(0, 5)
    .map((e) => `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ""} „${(e.textContent ?? "").trim().slice(0, 40)}“ → ${Math.round(e.getBoundingClientRect().right)}`);
};

for (const r of ROUTES) {
  test(`responsive/${r.id}: fits a 390 px phone, with the footer at the bottom`, async ({ page, site }) => {
    test.skip(r.when?.(site) === false, "switched off here, or no example in the data");
    if (r.heavy) test.slow();
    await page.goto(r.path(site));
    await hydrated(page);
    // the screen's width, not innerWidth: a phone zooms out to fit a page that is too wide
    const width = page.viewportSize()!.width;
    const scroll = await page.evaluate(() => document.scrollingElement!.scrollWidth);
    const out = scroll > width ? await page.evaluate(wide, width) : [];
    expect(scroll, `scrolls sideways: ${out.join("; ")}`).toBeLessThanOrEqual(width);
    // the footer ends where the page ends, and a short page fills the screen
    const gap = await hooks.footer(page).evaluate((f) => {
      const end = f.getBoundingClientRect().bottom + window.scrollY;
      return Math.max(document.documentElement.scrollHeight, window.innerHeight) - end;
    });
    expect(gap, "space under the footer").toBeLessThanOrEqual(1);
  });
}

test("responsive/small-320: the home page fits a 320 px screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  await hydrated(page);
  expect(await page.evaluate(() => document.scrollingElement!.scrollWidth)).toBeLessThanOrEqual(320);
});
