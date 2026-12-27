// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Locator, Page } from "@playwright/test";
import bg from "../../messages/bg.json" with { type: "json" };
import { LOCAL } from "../env.ts";
import { expect, hydrated, open, test } from "../fixtures.ts";
import { hooks } from "../hooks.ts";
import { api, fault } from "../mocks.ts";
import { TYPO, WORDS, citation, issueQuery } from "../routes.ts";

/** What the search answers with, and where it leads (docs/SEARCH.md). The faults are in states.spec.ts. */

const results = (q: string, more: Record<string, string> = {}) => `/tarsene?${new URLSearchParams({ q, ...more })}`;
const field = (page: Page) => hooks.searchForm(page).locator("[name=q]");

test("search/day: the day a query names goes with the links", async ({ page, site }) => {
  const day = site.provision.then.day;
  await page.goto(results(`${site.act.short} към ${day.split("-").reverse().join(".")}`));
  await expect(hooks.notice(page)).toBeVisible();
  await expect(page.locator(`main a[href="/akt/${site.act.slug}?den=${day}"]`).first()).toBeVisible();
});

test("search/citation-day: an exact citation with a day opens the text of that day", async ({ page, site }) => {
  const day = site.provision.then.day;
  await page.goto(results(`${citation(site)} към ${day.split("-").reverse().join(".")}`));
  await expect(page).toHaveURL(new RegExp(`/akt/${site.provision.act}/${site.provision.slug}\\?den=${day}$`));
});

test("search/closest: an article that is not there is said to be missing", async ({ page, site }) => {
  await page.goto(results(`чл. 99999 ${site.provision.short}`));
  await expect(hooks.main(page)).toContainText(/Няма (такава разпоредба|чл\. 99999)/);
  await expect(page.locator(`main a[href^="/akt/${site.provision.act}"]`).first()).toBeVisible();
  await expect(page.locator(`main a[href*="chl-99999"]`)).toHaveCount(0);
});

test("search/issue: an issue of ДВ leads to what it changed in an act", async ({ page, site }) => {
  await page.goto(results(issueQuery(site)));
  await expect(page.locator(`main a[href="/akt/${site.act.slug}/izmenenia/${site.issue}"]`).first()).toBeVisible();
});

test("search/outside: an act we do not have is named as such", async ({ page, request }) => {
  // whichever is still missing: the corpus grows
  for (const q of ["ДФЕС", "ЗЖСК", "ППЗДвП", "ЕКПЧ"]) {
    const a = (await (await request.get(`/api/v1/search?${new URLSearchParams({ q })}`)).json()) as { outside?: { title: string }[] };
    if (!a.outside?.length) continue;
    await page.goto(results(q));
    await expect(hooks.notice(page)).toContainText(a.outside[0]!.title);
    return;
  }
  test.skip(true, "none of the acts asked for is missing any more");
});

test("search/layout: a query typed on the other keyboard is read, and that is said", async ({ page }) => {
  // „данък“ on a Latin phonetic layout
  await page.goto(results("danyk"));
  await expect(hooks.notice(page)).toBeVisible();
  await expect(hooks.results(page)).toContainText(/данъ/i);
});

test("search/typo: the suggestion is a search of its own", async ({ page }) => {
  await page.goto(results(TYPO));
  await expect(page.locator('main a[href^="/akt/"], main a[href^="/tarsene?q="]').first()).toBeVisible();
});

test("search/filters: a filter is in the address, says so, and comes off", async ({ page }) => {
  await page.goto(results(WORDS));
  await hydrated(page);
  const form = page.locator('main form[action="/tarsene"]').nth(1);
  await form.locator("[name=status]").selectOption("in-force");
  await expect(page).toHaveURL(/[?&]status=in-force/);
  await expect(page).toHaveURL(/[?&]q=/);
  await expect(field(page)).toHaveValue(WORDS);
  await page.locator(`main a[href="${results(WORDS)}"]`).first().click();
  await expect(page).not.toHaveURL(/status=/);
});

test("search/filters-keep: the search field and the pages keep the filters", async ({ page }) => {
  await page.goto(results(WORDS, { kind: "zakon" }));
  await expect(page.locator('main a[href*="kind=zakon"][href*="page=2"]').first()).toBeAttached();
  await hydrated(page);
  await field(page).fill("глоба");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/kind=zakon/);
  await expect(field(page)).toHaveValue("глоба");
});

test("search/last-page: a page past the last shows the last and says so", async ({ page }) => {
  await page.goto(results(WORDS, { page: "999" }));
  await expect(hooks.notice(page)).toContainText("999");
  await expect(hooks.results(page).locator('a[href^="/akt/"]').first()).toBeVisible();
});

test("search/none: nothing found offers a way on", async ({ page }) => {
  await page.goto(results("ксилофонщъх"));
  await expect(hooks.empty(hooks.main(page))).toContainText("ксилофонщъх");
  await expect(page.locator('main a[href^="/tarsene?q="]').first()).toBeVisible();
});

test("search/none-filtered: filters that leave nothing can be taken off", async ({ page }) => {
  await page.goto(results("ксилофонщъх", { kind: "zakon" }));
  await hooks.empty(hooks.main(page)).locator(`a[href="${results("ксилофонщъх")}"]`).click();
  await expect(page).not.toHaveURL(/kind=/);
});

test("search/operators: quotes and operators stay as typed", async ({ page }) => {
  for (const q of ["„добри нрави“", "наем ИЛИ аренда", "кражба НЕ взлом"]) {
    await page.goto(results(q));
    await expect(field(page)).toHaveValue(q);
    await expect(hooks.results(page).locator('a[href^="/akt/"]').first()).toBeVisible();
  }
});

const paste = (el: Locator, text: string) =>
  el.evaluate((node, t) => {
    const data = new DataTransfer();
    data.setData("text/plain", t);
    node.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
const DECREE = "Наказателно постановление № 23-4332-001234\nИван Петров, ЕГН 8001014509\nна основание чл. 183, ал. 1 от ЗДвП";

for (const [where, path] of [["results", "/tarsene"], ["home", "/"], ["palette", "/aktove"]] as const)
  test(`search/paste-${where}: a pasted decree is sent nowhere and moves to its own tool`, async ({ page }) => {
    const sent: string[] = [];
    page.on("request", (r) => sent.push(decodeURIComponent(r.url()) + (r.postData() ?? "")));
    await open(page, path);
    if (where === "palette") await page.keyboard.press("Control+k");
    const scope = where === "palette" ? hooks.dialog(page) : hooks.main(page);
    const input = where === "palette" ? scope.locator("input").first() : field(page);
    await input.focus();
    await paste(input, DECREE);
    const link = scope.locator('a[href="/proveri/np"]', { hasText: bg.nav.palette.tooLongLink });
    await expect(link).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await link.click();
    await expect(page).toHaveURL(/\/proveri\/np$/);
    await expect(hooks.main(page).locator('textarea[name="text"]')).toHaveValue(DECREE);
    expect(sent.filter((s) => /8001014509|Иван/.test(s))).toEqual([]);
    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toMatch(/8001014509|Иван/);
  });

test("search/typed-document: an ЕГН typed asks nothing, the words alone do", async ({ page }) => {
  await open(page, "/tarsene");
  const sent: string[] = [];
  page.on("request", (r) => sent.push(decodeURIComponent(r.url())));
  await field(page).fill("ЕГН 8001014509");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(600);
  await expect(page).toHaveURL(/\/tarsene$/);
  expect(sent.filter((u) => u.includes("800"))).toEqual([]);
  await field(page).fill("наказателно постановление");
  await expect(page.getByRole("option").first()).toBeVisible();
});

test("search/recent: past searches are offered on an empty field and can be cleared", async ({ page }) => {
  await open(page, "/tarsene");
  await field(page).fill(WORDS);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?q=/);
  await open(page, "/aktove");
  await page.keyboard.press("Control+k");
  const dialog = hooks.dialog(page);
  await expect(dialog.getByRole("option", { name: WORDS })).toBeVisible();
  await dialog.getByRole("button", { name: bg.nav.palette.clearRecent }).click();
  await expect(dialog.getByRole("option", { name: WORDS })).toHaveCount(0);
  await expect(dialog.getByRole("combobox")).toBeFocused();
});

test("search/new-tab: a suggestion opens in a new tab with Ctrl", async ({ page, site, context }) => {
  await open(page, "/");
  await field(page).fill(citation(site));
  const option = page.getByRole("option").first();
  await expect(option).toBeVisible();
  const [tab] = await Promise.all([context.waitForEvent("page"), option.click({ modifiers: ["ControlOrMeta"] })]);
  await expect(tab).toHaveURL(/\/akt\//);
  await expect(page).toHaveURL(/\/$/);
});

test("search/dialog-problem: a problem opens by its id", async ({ page, site }) => {
  const id = site.probable[0]!.id;
  await open(page, "/aktove");
  await hooks.searchOpen(page).click();
  const dialog = hooks.dialog(page);
  await dialog.getByRole("combobox").fill(id);
  await expect(dialog.locator(`[role=option][href="/nahodka/${id}"]`)).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/nahodka/${id}`));
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test("search/dialog-place: a page of the site opens by its name", async ({ page }) => {
  await open(page, "/");
  await hooks.searchOpen(page).click();
  const dialog = hooks.dialog(page);
  await dialog.getByRole("combobox").fill("методология");
  await expect(dialog.locator('[role=option][href="/metodologia"]')).toBeVisible();
  await dialog.locator('[role=option][href="/metodologia"]').click();
  await expect(page).toHaveURL(/\/metodologia$/);
});

test("search/dialog-wait: the dialog stays, busy, until the slow page is here", async ({ page, site }) => {
  await open(page, "/aktove");
  await hooks.searchOpen(page).click();
  const dialog = hooks.dialog(page);
  await dialog.getByRole("combobox").fill(citation(site));
  await expect(dialog.getByRole("option").first()).toBeVisible();
  await fault(page, (r) => new URL(r.url()).pathname.startsWith("/akt/"), "slow");
  await dialog.getByRole("option").first().click();
  await expect(hooks.pending(dialog)).toBeVisible();
  await expect(page).toHaveURL(/\/akt\//, { timeout: 20_000 });
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});

test("search/again: „Опитайте отново“ asks again, the words stay", async ({ page }) => {
  await open(page, "/");
  const again = await fault(page, api("/api/v1/search"), "500");
  await field(page).fill(WORDS);
  await expect(hooks.error(hooks.main(page))).toBeVisible();
  await again.heal();
  await hooks.retry(hooks.main(page)).click();
  await expect(page.getByRole("option").first()).toBeVisible();
  await expect(field(page)).toHaveValue(WORDS);
});

test("search/broken: a page that broke keeps the words and recovers", async ({ page, context, baseURL }) => {
  test.skip(!LOCAL, "only the runner's own server fails on request");
  await context.addCookies([{ name: "e2e-fault", value: "1", url: baseURL! }]);
  await page.goto(results(WORDS));
  await expect(hooks.error(hooks.main(page))).toBeVisible();
  await expect(field(page)).toHaveValue(WORDS);
  await context.clearCookies({ name: "e2e-fault" });
  await hooks.retry(hooks.main(page)).click();
  await expect(hooks.results(page).locator('a[href^="/akt/"]').first()).toBeVisible();
  await expect(hooks.error(hooks.main(page))).toBeHidden();
});

test("search/part: an article whose text is in its paragraphs shows one of them", async ({ page, request }) => {
  const a = (await (await request.get(`/api/v1/search?${new URLSearchParams({ q: "заплата", group: "article" })}`)).json()) as { hits: { label: string; short: string; snippet: string; part?: string }[] };
  const h = a.hits.find((x) => x.part);
  test.skip(!h, "no such article among the first");
  await page.goto(results("заплата"));
  await expect(page.getByTestId("results").locator("li", { hasText: `${h!.label} ${h!.short}` }).first()).toContainText(h!.part!);
});
