// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ElementHandle, Locator, Page } from "@playwright/test";
import { LOCAL } from "../env.ts";
import { expect, open, test } from "../fixtures.ts";
import { hooks } from "../hooks.ts";
import { RETRY_AFTER, count, fault, pageData } from "../mocks.ts";
import { COMMITTEE, WORDS } from "../routes.ts";
import { WIDGETS, fillVerdict, type Widget } from "../widgets.ts";

const ready = (w: Widget, site: Parameters<Widget["act"]>[1]) => {
  test.skip(Boolean(w.local) && !LOCAL, "sends a real form: only on the runner's own site");
  test.skip(w.when?.(site) === false, "switched off here");
};

/** A pending mark somewhere near, or a button that cannot be pressed again. */
async function waiting(scope: Page | Locator, button?: ElementHandle<Node> | null): Promise<boolean> {
  if (await hooks.pending(scope).isVisible()) return true;
  if (!button) return false;
  return (button as ElementHandle<HTMLButtonElement>).evaluate((b) => b.disabled || b.getAttribute("aria-disabled") === "true" || b.getAttribute("aria-busy") === "true");
}

for (const w of WIDGETS) {
  test(`states/${w.id}.500: says that ${w.what} failed`, async ({ page, site }) => {
    ready(w, site);
    await w.start(page, site);
    const f = await fault(page, w.match, "500");
    await w.act(page, site);
    await expect.poll(f.hits).toBeGreaterThan(0);
    await expect(hooks.error(w.scope(page))).toBeVisible();
  });

  if (!w.serverAction)
    test(`states/${w.id}.429: says when to try ${w.what} again`, async ({ page, site }) => {
      ready(w, site);
      await w.start(page, site);
      await fault(page, w.match, "429");
      await w.act(page, site);
      // the seconds of Retry-After, in the message
      await expect(hooks.error(w.scope(page))).toContainText(String(RETRY_AFTER));
    });

  test(`states/${w.id}.offline: says that ${w.what} needs a connection`, async ({ page, site }) => {
    ready(w, site);
    await w.start(page, site);
    const f = await fault(page, w.match, "offline");
    await w.act(page, site);
    await expect.poll(f.hits).toBeGreaterThan(0);
    await expect(hooks.error(w.scope(page))).toBeVisible();
  });

  test(`states/${w.id}.slow: shows that ${w.what} is on its way`, async ({ page, site }) => {
    ready(w, site);
    await w.start(page, site);
    await fault(page, w.match, "slow", w.answer);
    // the element itself: its label may change to „Изчакайте“
    const button = await w.button?.(page).elementHandle();
    await w.act(page, site);
    await expect.poll(() => waiting(w.scope(page), button), { timeout: 1500, intervals: [50], message: "a pending mark or a disabled button" }).toBe(true);
    if (w.done) await expect(w.done(page)).toBeVisible();
    await expect(hooks.pending(w.scope(page))).toBeHidden();
  });

  if (w.done)
    test(`states/${w.id}.recover: ${w.what} works once the network does`, async ({ page, site }) => {
      ready(w, site);
      await w.start(page, site);
      const f = await fault(page, w.match, "500");
      await w.act(page, site);
      await expect.poll(f.hits).toBeGreaterThan(0);
      await f.heal();
      if (w.answer !== undefined) {
        await page.route("**/*", (route, req) => (w.match(req) ? route.fulfill({ json: w.answer }) : route.fallback()));
      }
      // „Опитайте отново“ where there is one, else the same thing again
      if (await hooks.retry(w.scope(page)).isVisible()) await hooks.retry(w.scope(page)).click();
      else await w.act(page, site);
      await expect(w.done!(page)).toBeVisible();
      await expect(hooks.error(w.scope(page))).toBeHidden();
    });

  if (w.button)
    test(`states/${w.id}.double: a double click on ${w.what} asks once`, async ({ page, site }) => {
      ready(w, site);
      await w.start(page, site);
      const hits = await count(page, w.match, w.answer);
      if (w.id === "check") {
        // typing asks too: let that answer come first
        await hooks.checkForm(page).locator("[name=q]").fill(site.provision.label);
        await expect.poll(hits).toBe(1);
        await page.waitForTimeout(1200);
        await w.button!(page).dblclick();
        await page.waitForTimeout(1500);
        expect(hits(), "one for typing, at most one for the button").toBeLessThanOrEqual(2);
        return;
      }
      await w.button!(page).dblclick();
      await expect.poll(hits).toBeGreaterThan(0);
      await page.waitForTimeout(1500);
      expect(hits()).toBe(1);
    });
}

test("states/search-submit.double: a double click on the search button opens the results once", async ({ page }) => {
  await open(page, "/");
  const hits = await count(page, pageData("/tarsene"));
  await hooks.searchForm(page).locator("[name=q]").fill(WORDS);
  await hooks.searchForm(page).locator('button[type="submit"]').dblclick();
  await expect(page).toHaveURL(/\/tarsene\?q=/);
  await page.waitForTimeout(1000);
  expect(hits()).toBe(1);
});

test("states/search-home.degrades: Enter still opens the results when suggestions fail", async ({ page }) => {
  await open(page, "/");
  await fault(page, (r) => new URL(r.url()).pathname === "/api/v1/search", "offline");
  await hooks.searchForm(page).locator("[name=q]").fill(WORDS);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/tarsene\?q=/);
  await expect(page.locator('main a[href^="/akt/"]').first()).toBeVisible();
});

test("states/check.latest: a slow old answer never replaces a newer one", async ({ page, site }) => {
  await open(page, "/proveri");
  const field = hooks.checkForm(page).locator("[name=q]");
  const old = `чл. 99999 ${site.provision.short}`;
  await fault(page, (r) => new URL(r.url()).pathname === "/api/v1/check" && new URL(r.url()).searchParams.get("q") === old, "slow");
  await field.fill(old);
  await page.waitForTimeout(600);
  const now = `${site.provision.label} ${site.provision.short}`;
  await field.fill(now);
  const link = page.locator(`main a[href^="/akt/${site.provision.act}/${site.provision.slug}"]`).first();
  await expect(link).toBeVisible();
  await page.waitForTimeout(3500);
  await expect(link).toBeVisible();
  await expect(field).toHaveValue(now);
});

test("states/navigation.slow: a link to a slow page shows at once that it was pressed", async ({ page, site }) => {
  await open(page, "/aktove");
  const path = `/komisii`;
  await fault(page, pageData(path), "slow");
  await page.locator(`header a[href="${path}"]:visible`).first().click();
  await expect.poll(() => waiting(page), { timeout: 1000, intervals: [50] }).toBe(true);
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  await expect(hooks.pending(page)).toBeHidden();
  expect(site.asOf).toBeTruthy();
});

test("states/filters.slow: a filter on a slow connection shows that the list is being redone", async ({ page }) => {
  await open(page, "/aktove");
  await fault(page, pageData("/aktove"), "slow");
  await hooks.filterForm(page, "/aktove").locator("[name=q]").fill("закон");
  await page.keyboard.press("Enter");
  await expect.poll(() => waiting(page), { timeout: 1000, intervals: [50] }).toBe(true);
  await expect(page).toHaveURL(/q=/);
  await expect(hooks.pending(page)).toBeHidden();
});

test("states/lawyer.invalid: a missing answer is named, takes the focus and sends nothing", async ({ page, site }) => {
  await fillVerdict(page, site);
  await page.locator('main [name="consent"]').uncheck({ force: true });
  const hits = await count(page, (r) => r.method() === "POST" && Boolean(r.headers()["next-action"]));
  await page.locator('main form:has([name="verdict"]) button[type="submit"]').first().click();
  await expect(hooks.error(page)).toBeVisible();
  await expect(page.locator('main [name="consent"]')).toBeFocused();
  await expect(page.locator('main [name="consent"]')).toHaveAttribute("aria-invalid", "true");
  expect(hits()).toBe(0);
});

test("states/donate.invalid: a wrong e-mail is named and sends nothing", async ({ page, site }) => {
  test.skip(!site.features.support, "switched off here");
  await open(page, "/podkrepa");
  const field = page.locator('main [name="email"]');
  test.skip(!(await field.count()), "no card form here");
  const hits = await count(page, (r) => new URL(r.url()).pathname === "/api/donate/intent", {});
  await field.fill("не е имейл");
  await page.locator('main form:has([name="email"]) button[type="submit"]').first().click();
  await expect(hooks.error(hooks.main(page))).toBeVisible();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  expect(hits()).toBe(0);
});

// --- addresses that ask for something the site does not have ------------------------------------

const LAST: [string, string, RegExp][] = [
  ["acts", "/aktove?vid=kurirani,avtomatichni&str=9999", /^\/akt\//],
  ["problems", "/problemi?str=9999", /^\/nahodka\//],
  ["committees", `/komisii?komisia=${COMMITTEE}&str=9999`, /^\/nahodka\//],
  ["coverage", "/pokritie?str=9999", /^\/akt\//],
  ["review", "/pregled?str=9999", /^\/pregled\?target=/],
  ["lawyers", "/za-yuristi?str=9999", /^\/za-yuristi\/proverka\//],
  ["search", `/tarsene?q=${encodeURIComponent(WORDS)}&page=9999`, /^\/akt\//],
];
for (const [id, path, row] of LAST) {
  test(`states/beyond-last.${id}: a page past the last shows rows or says there are none`, async ({ page }) => {
    const res = await page.goto(path);
    expect([200, 404]).toContain(res?.status());
    const rows = await hooks.main(page).locator("a[href]").evaluateAll((as, re) => as.filter((a) => new RegExp(re).test(a.getAttribute("href") ?? "")).length, row.source);
    if (!rows) await expect(hooks.empty(page).or(hooks.notice(page)).first()).toBeVisible();
  });
}

test("states/filters.unknown: an unknown filter value is as if it were not there", async ({ page }) => {
  const res = await page.goto("/aktove?tip=nyama&problemi=nyama&ot=dve&str=minus");
  expect(res?.status()).toBe(200);
  await expect(page.locator('main a[href^="/akt/"]').first()).toBeVisible();
  await expect(hooks.notice(page)).toBeVisible();
});

for (const [id, path] of [["acts", "/aktove?vid=kurirani,avtomatichni&str=9999"], ["committees", `/komisii?komisia=${COMMITTEE}&str=9999`], ["coverage", "/pokritie?str=9999"], ["no-committee", "/komisii?komisia=9999"]] as const) {
  test(`states/address.${id}: the page says that it shows something other than asked`, async ({ page }) => {
    expect((await page.goto(path))?.status()).toBe(200);
    await expect(hooks.notice(page)).toBeVisible();
    await expect(page.getByTestId("results").locator("a").first()).toBeVisible();
  });
}

test("states/coverage.missing: an act we do not check is said to be so, with a way to tell us", async ({ page }) => {
  await page.goto("/pokritie?q=нямаматакъв");
  await expect(hooks.empty(page)).toBeVisible();
  await expect(hooks.empty(page).locator('a[href^="mailto:"]')).toBeVisible();
  await expect(hooks.empty(page).locator('a[href="/pokritie"]')).toBeVisible();
});

test("states/filters.chips: the fields follow the address when a filter is taken out or Back is pressed", async ({ page }) => {
  await open(page, "/aktove?q=данък&ot=1990");
  const form = hooks.filterForm(page, "/aktove");
  await page.locator('main li a[href="/aktove?ot=1990"]').click();
  await expect(page).toHaveURL(/\/aktove\?ot=1990$/);
  await expect(form.locator("[name=q]")).toHaveValue("");
  await expect(form.locator("[name=ot]")).toHaveValue("1990");
  await page.goBack();
  await expect(form.locator("[name=q]")).toHaveValue("данък");
});

test("states/problems.unknown: an unknown filter value of the problems is as if it were not there", async ({ page }) => {
  const res = await page.goto("/problemi?akt=nyama&defekt=nyama&problemi=nyama&vid=nyama&ot=dve&podredba=nyama&str=minus");
  expect(res?.status()).toBe(200);
  await expect(hooks.results(page).locator('a[href^="/nahodka/"]').first()).toBeVisible();
});

test("states/problems.empty: no problem matches, said with a way back", async ({ page }) => {
  await page.goto("/problemi?ot=1880&do=1881");
  await expect(hooks.empty(page)).toBeVisible();
  await expect(hooks.empty(page).locator('a[href="/problemi"]')).toBeVisible();
  await expect(page.locator('main a[href^="/nahodka/"]')).toHaveCount(0);
});

test("states/problem.day: a problem asked about on another day says how it was then", async ({ page, site }) => {
  await open(page, `/nahodka/${site.probable[0]!.id}?den=1995-01-01`);
  await expect(hooks.notice(page)).toContainText("01.01.1995");
  await open(page, `/nahodka/${site.probable[0]!.id}`);
  await expect(hooks.notice(page)).toBeHidden();
});

test("states/problem.gone: a problem no longer listed leads to its act", async ({ page, site }) => {
  // in the browser too: the site's general 404 does not take its place
  await page.goto(`/nahodka/${site.act.slug}-chl-99999--r1`);
  await expect(page.locator(`main a[href="/problemi?akt=${site.act.slug}"]`)).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.locator(`main a[href="/problemi?akt=${site.act.slug}"]`)).toBeVisible();
});

test("states/filters.empty: no match says so and offers the way back", async ({ page }) => {
  await page.goto("/aktove?q=нямаматакъв");
  await expect(page.locator('main a[href="/aktove"]').first()).toBeVisible();
  await expect(page.locator('main a[href^="/akt/"]')).toHaveCount(0);
});

test("states/search.empty: no result offers other searches", async ({ page }) => {
  await page.goto("/tarsene?q=ксилофонщъх");
  await expect(page.locator('main a[href^="/tarsene?q="]').first()).toBeVisible();
});

test("states/search.typo: a misspelt word offers the right one", async ({ page }) => {
  await page.goto(`/tarsene?q=${encodeURIComponent("наказателно постановлние")}`);
  await expect(page.locator('main a[href^="/tarsene?q="], main a[href^="/akt/"]').first()).toBeVisible();
});

test("states/search.long: a very long query is cut, not refused", async ({ page }) => {
  const res = await page.goto(`/tarsene?q=${encodeURIComponent("данък ".repeat(200))}`);
  expect(res?.status()).toBe(200);
});

test("states/check.unparsed: a text without a citation gets a helpful answer", async ({ page }) => {
  await page.goto("/proveri?q=няма+препратка+тук");
  await expect(page.locator('main [role="status"], main [role="alert"]').filter({ hasText: /\S/ }).first()).toBeVisible();
});

const DAYS: [string, string][] = [
  ["malformed", "vchera"],
  ["impossible", "2026-02-31"],
  ["before", "1850-01-01"],
  ["future", "2100-01-01"],
];
for (const [id, day] of DAYS) {
  for (const [what, path] of [["act", (d: { act: { slug: string } }) => `/akt/${d.act.slug}`], ["provision", (d: { provision: { act: string; slug: string } }) => `/akt/${d.provision.act}/${d.provision.slug}`]] as const) {
    test(`states/day-${id}.${what}: a day we cannot show is said, not silently replaced`, async ({ page, site }) => {
      const res = await page.goto(`${path(site)}?den=${day}`);
      expect(res?.status()).toBe(200);
      await expect(hooks.notice(page).or(hooks.empty(page)).first()).toBeVisible();
    });
  }
}
