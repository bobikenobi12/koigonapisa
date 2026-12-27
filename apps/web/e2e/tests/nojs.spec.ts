// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Page } from "@playwright/test";
import { ACT, PROBLEM, hooks, linked } from "../hooks.ts";
import { COMMITTEE, WORDS, citation } from "../routes.ts";
import { expect, test } from "../fixtures.ts";

/** Without JavaScript (the project turns it off): links and forms only. */

interface ActItem {
  slug: string;
}
type Get = (path: string) => Promise<{ json: () => Promise<unknown> }>;
const actsOf = async (get: Get, query: string) => ((await (await get(`/api/v1/acts?${query}&limit=500`)).json()) as { acts: ActItem[] }).acts.map((a) => a.slug);

/** Every row of a list, page by page, by its own „next“ links. */
async function walk(page: Page, row: RegExp, limit = 12): Promise<string[]> {
  const all: string[] = [];
  for (let n = 1; n <= limit; n++) {
    for (const x of await linked(hooks.results(page), row)) if (!all.includes(x)) all.push(x);
    const next = page.locator(`main a[href*="str=${n + 1}"]`).first();
    if (!(await next.count())) break;
    await next.click();
    await expect(page).toHaveURL(new RegExp(`[?&]str=${n + 1}(&|$)`));
  }
  return all;
}

/** The whole list: without `vid` the page shows the curated acts, the API every act. */
const ALL = "vid=kurirani,avtomatichni";
const whole = (query: string) => (query.includes("vid=") ? query : `${query}&${ALL}`);

// The list's filters, against the same filters of /api/v1/acts.
const FILTERS: [string, string][] = [
  ["vid", "vid=kurirani"],
  ["problemi", "problemi=veroyatno"],
  ["problemi-two", "problemi=veroyatno,za-proverka&vid=kurirani"],
  ["tip", "tip=kodeks"],
  ["izvor", "izvor=dv&vid=kurirani"],
  ["godini", "ot=1990&do=2000"],
  ["defekt", "defekt=repealed"],
  ["ime", `q=${encodeURIComponent("данък")}`],
];
for (const [id, query] of FILTERS) {
  test(`nojs/acts-filter.${id}: the list and the API agree`, async ({ page, request }) => {
    const want = await actsOf((p) => request.get(p), query);
    expect(want.length).toBeGreaterThan(0);
    await page.goto(`/aktove?${whole(query)}`);
    expect((await walk(page, ACT)).sort()).toEqual([...want].sort());
  });
}

test("nojs/acts-filter.komisia: a committee's acts are the API's", async ({ page, request }) => {
  const { acts } = (await (await request.get("/api/v1/acts?limit=500")).json()) as { acts: { committee: string | null }[] };
  const id = acts.find((a) => a.committee)!.committee!;
  const want = await actsOf((p) => request.get(p), `komisia=${id}`);
  await page.goto(`/aktove?komisia=${id}&${ALL}`);
  expect((await walk(page, ACT)).sort()).toEqual([...want].sort());
});

test("nojs/acts-form: the filter form sends its choices", async ({ page, request }) => {
  await page.goto("/aktove");
  const form = hooks.filterForm(page, "/aktove");
  await form.locator('[name="q"]').fill("кодекс");
  // a choice inside a closed disclosure: open it first, as a reader would
  const box = page.locator('[name="problemi"][value="veroyatno"]');
  const panel = form.locator("details", { has: box }).locator("summary");
  await panel.click();
  await form.locator(box).check({ force: true });
  // an open panel may cover the button
  await panel.click();
  await form.locator('[type="submit"]').first().click();
  await expect(page).toHaveURL(/[?&]q=/);
  await expect(page).toHaveURL(/problemi=veroyatno/);
  const want = await actsOf((p) => request.get(p), `q=${encodeURIComponent("кодекс")}&problemi=veroyatno&vid=kurirani`);
  expect((await walk(page, ACT)).sort()).toEqual([...want].sort());
});

test("nojs/acts-pages: the pages hold every act once", async ({ page, site, request }) => {
  const want = await actsOf((p) => request.get(p), "");
  await page.goto(`/aktove?${ALL}`);
  const got = await walk(page, ACT);
  expect(got).toHaveLength(want.length);
  expect(want.length).toBeGreaterThanOrEqual(site.totals.acts);
});

test("nojs/acts-default: the curated acts by default, all of them one link away", async ({ page, site, request }) => {
  const curated = await actsOf((p) => request.get(p), "vid=kurirani");
  expect(curated).toHaveLength(site.totals.acts);
  await page.goto("/aktove");
  expect((await walk(page, ACT)).sort()).toEqual([...curated].sort());
  await page.locator(`main a[href="/aktove?${ALL}"]`).first().click();
  await expect(page).toHaveURL(/vid=kurirani,avtomatichni/);
  expect((await linked(hooks.results(page), ACT)).length).toBeGreaterThan(0);
});

test("nojs/acts-sort: the order is in the address", async ({ page, request }) => {
  const want = await actsOf((p) => request.get(p), "podredba=references&red=desc");
  await page.goto(`/aktove?podredba=references&red=desc&${ALL}`);
  await expect(page.locator('main th[aria-sort="descending"]')).toHaveCount(1);
  const got = await linked(hooks.results(page), ACT);
  expect(got.length).toBeGreaterThan(5);
  expect(got).toEqual(want.slice(0, got.length));
});

// The problems' filters, against the same filters of /api/v1/findings. „За проверка“ is left out: a range is one row.
for (const [id, query] of [
  ["problemi", "problemi=yurist,veroyatno&vid=kurirani,avtomatichni"],
  ["vid", "problemi=veroyatno&vid=kurirani"],
  ["defekt", "problemi=veroyatno&vid=kurirani,avtomatichni&defekt=misdirected,dangling"],
  ["godini", "problemi=veroyatno&vid=kurirani,avtomatichni&ot=2015&do=2020"],
] as const) {
  test(`nojs/problems-filter.${id}: the list and the API agree`, async ({ page, request }) => {
    const findings: { id: string }[] = [];
    // the API answers at most 500 at a time
    for (let total = 1; findings.length < total; ) {
      const part = (await (await request.get(`/api/v1/findings?${query}&limit=500&offset=${findings.length}`)).json()) as { total: number; findings: { id: string }[] };
      expect(part.findings.length).toBeGreaterThan(0);
      findings.push(...part.findings);
      total = part.total;
    }
    await page.goto(`/problemi?${query}`);
    expect((await walk(page, PROBLEM, 15)).sort()).toEqual(findings.map((f) => f.id).sort());
  });
}

test("nojs/problems-default: without a choice the list is the curated acts', the newest first", async ({ page, request }) => {
  const { findings } = (await (await request.get("/api/v1/findings?vid=kurirani&podredba=novi&limit=50")).json()) as { findings: { id: string }[] };
  await page.goto("/problemi");
  const got = await linked(hooks.results(page), PROBLEM);
  expect(got[0]).toBe(findings[0]!.id);
  await expect(hooks.results(page)).not.toContainText("автоматичен акт");
});

test("nojs/problems-form: the filter form sends its choices", async ({ page, site }) => {
  await page.goto("/problemi");
  const form = hooks.filterForm(page, "/problemi");
  await form.locator('[name="podredba"]').selectOption("stari");
  const box = page.locator(`[name="akt"][value="${site.act.slug}"]`);
  const panel = form.locator("details", { has: box }).locator("summary");
  await panel.click();
  await form.locator(box).check({ force: true });
  await panel.click();
  await form.locator('[type="submit"]').first().click();
  await expect(page).toHaveURL(new RegExp(`akt=${site.act.slug}`));
  await expect(page).toHaveURL(/podredba=stari/);
  for (const id of await linked(hooks.results(page), PROBLEM)) expect(id.startsWith(`${site.act.slug}-`), id).toBe(true);
});

test("nojs/committees: the list is every curated problem above „За проверка“", async ({ page, request }) => {
  const { acts } = (await (await request.get("/api/v1/acts?limit=500")).json()) as { acts: { committee: string | null }[] };
  const id = acts.find((a) => a.committee)!.committee!;
  await page.goto(`/komisii?komisia=${id}`);
  const got = await walk(page, PROBLEM);
  const { findings } = (await (await request.get(`/api/v1/findings?komisia=${id}&problemi=yurist,veroyatno&limit=500`)).json()) as { findings: { id: string }[] };
  expect(got.sort()).toEqual(findings.map((f) => f.id).sort());
});

test("nojs/committees-pick: every committee is a link to its own list", async ({ page, request }) => {
  const { committees } = (await (await request.get("/api/v1/digest?committees")).json()) as { committees: Record<string, unknown> };
  await page.goto("/komisii");
  const row = /^\/komisii\?komisia=([0-9]+)$/;
  expect((await linked(hooks.results(page), row)).sort()).toEqual(Object.keys(committees).sort());
  await page.locator(`main a[href="/komisii?komisia=${COMMITTEE}"]`).first().click();
  await expect(page.getByTestId("results").locator('a[href^="/nahodka/"]').first()).toBeVisible();
});

test("nojs/committees-digest: the file to download holds every problem of the list", async ({ page, request }) => {
  await page.goto(`/komisii?komisia=${COMMITTEE}`);
  const got = await walk(page, PROBLEM);
  const { entries } = (await (await request.get(`/api/v1/digest?committee=${COMMITTEE}&format=json`)).json()) as { entries: { kind: string }[] };
  expect(entries.filter((e) => e.kind === "finding")).toHaveLength(got.length);
  await expect(page.locator(`main a[download][href^="/api/v1/digest?committee=${COMMITTEE}"]`)).toBeVisible();
});

test("nojs/coverage-held: the laws we do not show are rows with a reason", async ({ page, request }) => {
  const { heldBack } = (await (await request.get("/api/v1/index.json")).json()) as { heldBack?: { short: string }[] };
  test.skip(!heldBack?.length, "nothing held back");
  await page.goto("/pokritie?vid=zadarzhani");
  await expect(page.getByTestId("results").locator("tr")).toHaveCount(Math.min(50, heldBack!.length));
  await expect(page.getByTestId("results")).toContainText(heldBack!.map((h) => h.short).sort((a, b) => a.localeCompare(b, "bg"))[0]!);
});

test("nojs/coverage-pages: the pages of coverage are links", async ({ page }) => {
  await page.goto("/pokritie");
  const first = await linked(hooks.results(page), ACT);
  await page.locator('main a[href*="str=2"]').first().click();
  await expect(page).toHaveURL(/[?&]str=2/);
  expect(await linked(hooks.results(page), ACT)).not.toEqual(first);
});

for (const [id, path, row] of [
  ["review", "/pregled", /^\/pregled\?target=([^&]+)/],
  ["lawyers", "/za-yuristi", /^\/za-yuristi\/proverka\/([^/?#]+)/],
] as const) {
  test(`nojs/${id}-pages: the queue's pages are links`, async ({ page }) => {
    await page.goto(path);
    const first = await linked(hooks.results(page), row);
    expect(first.length).toBeGreaterThan(5);
    await page.locator('main a[href*="str=2"]').first().click();
    await expect(page).toHaveURL(/[?&]str=2/);
    const second = await linked(hooks.results(page), row);
    expect(second.length).toBeGreaterThan(0);
    // the „start here“ link may repeat the first one
    expect(second.filter((x) => first.includes(x)).length).toBeLessThanOrEqual(1);
  });
}

test("nojs/search: the home search opens the results, page by page", async ({ page }) => {
  await page.goto("/");
  const form = hooks.searchForm(page);
  await form.locator("[name=q]").fill(WORDS);
  await form.locator('[type="submit"]').click();
  await expect(page).toHaveURL(/\/tarsene\?q=/);
  await expect(hooks.searchForm(page).locator("[name=q]")).toHaveValue(WORDS);
  await expect(page.locator('main a[href^="/akt/"]').first()).toBeVisible();
  await page.locator('main a[href^="/tarsene"][href*="page=2"], main a[href^="/tarsene"][href*="str=2"]').first().click();
  await expect(page).toHaveURL(/(page|str)=2/);
  await expect(page.locator('main a[href^="/akt/"]').first()).toBeVisible();
});

test("nojs/not-found: the page that does not exist still searches", async ({ page }) => {
  expect((await page.goto("/nyama-takava-stranitsa"))?.status()).toBe(404);
  await hooks.searchForm(page).locator("[name=q]").fill(WORDS);
  await hooks.searchForm(page).locator('[type="submit"]').click();
  await expect(page).toHaveURL(/\/tarsene\?q=/);
  await expect(page.locator('main a[href^="/akt/"]').first()).toBeVisible();
});

test("nojs/search-citation: a citation in the search opens the provision", async ({ page, site }) => {
  await page.goto("/tarsene");
  await hooks.searchForm(page).locator("[name=q]").fill(citation(site));
  await hooks.searchForm(page).locator('[type="submit"]').click();
  await expect(page).toHaveURL(new RegExp(`/akt/${site.provision.act}/${site.provision.slug}$`));
});

test("nojs/search-filters: the filters of the results have a button", async ({ page }) => {
  await page.goto(`/tarsene?${new URLSearchParams({ q: WORDS })}`);
  const form = page.locator('main form[action="/tarsene"]').nth(1);
  await form.locator("[name=status]").selectOption("in-force");
  await form.locator('[type="submit"]').click();
  await expect(page).toHaveURL(/status=in-force/);
  await expect(hooks.searchForm(page).locator("[name=q]")).toHaveValue(WORDS);
  await expect(page.locator('main a[href^="/akt/"]').first()).toBeVisible();
});

test("nojs/check: the citation check answers on the server", async ({ page, site }) => {
  await page.goto("/proveri");
  const form = hooks.checkForm(page);
  await form.locator("[name=q]").fill(citation(site));
  await form.locator("[name=den]").fill(site.provision.then.day);
  await form.locator('[type="submit"]').click();
  await expect(page).toHaveURL(/\/proveri\?q=/);
  await expect(hooks.checkForm(page).locator("[name=den]")).toHaveValue(site.provision.then.day);
  await expect(page.locator(`main a[href^="/akt/${site.provision.act}/${site.provision.slug}?den=${site.provision.then.day}"]`).first()).toBeVisible();
});

test("nojs/changes-between: two days compared by a plain form", async ({ page, site }) => {
  await page.goto(`/akt/${site.act.slug}/izmenenia`);
  const form = page.locator(`main form[action="/akt/${site.act.slug}/izmenenia/mezhdu"]`).first();
  await form.locator("[name=ot]").fill(site.actDay);
  await form.locator("[name=do]").fill(site.asOf);
  await form.locator('[type="submit"]').click();
  await expect(page).toHaveURL(new RegExp(`/izmenenia/mezhdu\\?ot=${site.actDay}&do=${site.asOf}`));
  await expect(page.locator(`main a[href^="/akt/${site.provision.act}/${site.provision.slug}"]`).first()).toBeAttached();
});

test("nojs/text-day: the full text of a chosen day by a plain form", async ({ page, site }) => {
  await page.goto(`/akt/${site.act.slug}/tekst`);
  const form = page.locator(`main form[action="/akt/${site.act.slug}/tekst"]`).first();
  await form.locator("[name=den]").fill(site.actDay);
  await form.locator('[type="submit"]').first().click();
  await expect(page).toHaveURL(new RegExp(`den=${site.actDay}`));
});

test("nojs/act-day: an act's day can be chosen without JavaScript", async ({ page, site }) => {
  await page.goto(`/akt/${site.act.slug}`);
  const form = page.locator("main form:has([name=den])").first();
  await form.locator("[name=den]").fill(site.actDay);
  await form.locator('[type="submit"]').first().click();
  await expect(page).toHaveURL(new RegExp(`/akt/${site.act.slug}\\?den=${site.actDay}`));
});

test("nojs/places: every place of the site is a link in the bar, the menu or the footer", async ({ page }) => {
  await page.goto("/");
  for (const href of ["/aktove", "/problemi", "/komisii", "/pokritie", "/proveri", "/za-yuristi", "/metodologia", "/danni", "/za-proekta", "/popravki", "/pregled"]) {
    await expect(page.locator(`a[href="${href}"]`).first(), href).toBeAttached();
  }
});

test("nojs/search-link: the search button leads to the search page", async ({ page }) => {
  await page.goto("/aktove");
  await page.locator('header a[href="/tarsene"]:visible').first().click();
  await expect(page).toHaveURL(/\/tarsene$/);
  await expect(hooks.searchForm(page)).toBeVisible();
});

for (const [id, path] of [["decree", "/proveri/np"], ["account", "/aktove"]] as const) {
  test(`nojs/${id}-note: what needs JavaScript says so`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByTestId("nojs-note").filter({ hasText: /\S/ }).first()).toBeVisible();
  });
}
