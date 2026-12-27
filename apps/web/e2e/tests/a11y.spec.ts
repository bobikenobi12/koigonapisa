// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { darkViolations, violations } from "../axe.ts";
import { eachSurface, expect, hydrated, test } from "../fixtures.ts";
import { ROUTES } from "../routes.ts";
import { SURFACES } from "../surfaces.ts";

/** Every page and every state of surfaces.ts through axe, in both themes. */
for (const r of ROUTES) {
  test(`a11y/${r.id}: nothing for axe to say`, async ({ page, site }) => {
    test.skip(r.when?.(site) === false, "switched off here, or no example in the data");
    test.setTimeout(r.heavy ? 180_000 : 90_000);
    await page.goto(r.path(site));
    await hydrated(page);
    expect([...(await violations(page)), ...(await darkViolations(page))]).toEqual([]);
  });
}

eachSurface(
  (s) => `a11y/state-${s.id}: nothing for axe to say`,
  async ({ page, site }, s) => {
    test.skip(Boolean(s.phone) && !test.info().project.use.isMobile, "only on a phone");
    await s.reach(page, site);
    // a link half under the bar at the top is not a small one: read the page from its beginning
    await page.evaluate(() => document.querySelector("dialog[open]") ?? scrollTo(0, 0));
    expect([...(await violations(page)), ...(await darkViolations(page))]).toEqual([]);
  },
  // axe is a script itself: the same markup is read above with JavaScript on
  SURFACES.filter((s) => !s.nojs),
);
