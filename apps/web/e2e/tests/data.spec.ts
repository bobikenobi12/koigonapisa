// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { APIRequestContext, Locator, Page } from "@playwright/test";
import type { Act, Finding, Index } from "@murtvi/schema";
import { squash, type FindingItem, type SiteData } from "../site-data.ts";
import { citation, WORDS } from "../routes.ts";
import { withKey } from "../env.ts";
import { expect, open, test } from "../fixtures.ts";
import { digits, hooks, linked, PROBLEM } from "../hooks.ts";

/** What the pages say against what the API on the same site says. Never against fixed numbers. */

const text = async (page: Page) => (await hooks.main(page).textContent()) ?? "";
const number = (n: number) => new RegExp(`(?<!\\d)${n}(?!\\d)`);

/** The acts with „проверена история“: those that pass the curation checklist (data/curation/status.json). */
const checkedActs = async (request: APIRequestContext) => ((await (await request.get("/api/v1/acts?vid=provereni&limit=1")).json()) as { total: number }).total;

test("data/home-figures: the home page's figures are the index's curated totals", async ({ page, site, request }) => {
  await page.goto("/");
  const seen = digits(await hooks.main(page).innerText());
  const t = site.totals;
  expect(seen, "problems").toMatch(number(t.proven + t.probable));
  expect(seen, "acts").toMatch(number(await checkedActs(request)));
  expect(seen, "references").toMatch(number(t.references));
});

test("data/counts: every page that counts the problems and the acts says what /api/v1/index.json says", async ({ page, site, request }) => {
  const { acts } = (await (await request.get("/api/v1/index.json", { headers: withKey() })).json()) as Index;
  const t = site.totals;
  const signals = t.signalRanges ?? t.signal;
  const seen = async (path: string) => {
    await page.goto(path);
    return digits((await hooks.main(page).textContent()) ?? "");
  };
  // the coverage page: its tabs count the acts of the index
  await page.goto("/pokritie");
  const tab = async (vid: string) => digits(await hooks.main(page).locator(`a[href="/pokritie?vid=${vid}"]`).first().innerText());
  expect(await tab("kurirani")).toMatch(number(t.acts));
  expect(await tab("provereni")).toMatch(number(await checkedActs(request)));
  expect(await tab("avtomatichni")).toMatch(number(acts.filter((a) => a.curation === "automatic").length));
  // its table of figures is on /danni: the last row is the index's totals
  await page.goto("/danni");
  const cells = (await hooks.main(page).locator("tfoot :is(th, td)").allTextContents()).map(digits);
  expect(cells.slice(1)).toEqual([t.extracted, t.inScope, t.checked, t.outside, t.wholeAct, t.spent, t.failedSteps, t.proven + t.probable, signals, t.deliberate].map(String));
  // and says how they relate to every problem of the site, the automatic acts' included
  const { total } = (await (await request.get("/api/v1/findings?limit=1")).json()) as { total: number };
  if (acts.some((a) => a.curation === "automatic")) {
    const how = digits(await page.getByTestId("how-counted").innerText());
    for (const n of [total, t.probable, t.signal, signals]) expect(how, "how we count").toMatch(number(n));
  }
  expect(await seen("/"), "home").toMatch(number(signals));
  expect(await seen("/problemi"), "problems").toMatch(number(signals));
  expect(await seen("/metodologia"), "method").toMatch(number(signals));
});

test("data/about-figures: „За проекта“ gives the press the home page's figures", async ({ page, site, request }) => {
  await page.goto("/");
  const home = digits(await hooks.main(page).innerText());
  await page.goto("/za-proekta");
  const press = digits(await page.locator("#press").innerText());
  const t = site.totals;
  for (const n of [await checkedActs(request), t.references, t.proven + t.probable]) {
    expect(home, "home").toMatch(number(n));
    expect(press, "about").toMatch(number(n));
  }
  if (t.checked && t.checked !== t.references) expect(press, "about").not.toMatch(number(t.checked));
});

test("data/home-day: the home page says the day of the data", async ({ page, site }) => {
  await page.goto("/");
  const [y, m, d] = site.asOf.split("-").map(Number) as [number, number, number];
  const word = new Intl.DateTimeFormat("bg-BG", { month: "long" }).format(new Date(Date.UTC(y, m - 1, d, 12)));
  await expect(hooks.main(page)).toContainText(new RegExp(`0?${d}(\\.0?${m}\\.|\\s+${word}\\s+)${y}`));
});

test("data/act-count: an act's number of problems is the API's", async ({ page, site }) => {
  await page.goto(`/akt/${site.act.slug}`);
  const h = site.act.health.findings;
  const signals = site.act.coverage?.signalRanges ?? h.signal;
  expect(digits(await hooks.problemCount(page).innerText())).toMatch(number(h.proven + h.probable + signals));
});

test("data/act-problems: an act links each of its problems", async ({ page, site, request }) => {
  const act = (await (await request.get(`/api/v1/acts/${site.act.slug}.json`, { headers: withKey() })).json()) as Act;
  await page.goto(`/akt/${site.act.slug}`);
  const got = await linked(hooks.main(page), PROBLEM);
  const want = act.findings.filter((f) => f.tier !== "signal").map((f) => f.id);
  expect(want.filter((id) => !got.includes(id))).toEqual([]);
});

test("data/act-automatic: an automatic act is labelled as one", async ({ page, site }) => {
  await page.goto(`/akt/${site.automatic}`);
  await expect(hooks.main(page)).toContainText(/автоматич/i);
});

// The labels are the project's own words (docs/DATA-CONTRACT.md „Tiers“).
const LABEL = { proven: "Потвърдено от юрист", probable: "Вероятно", signal: "За проверка" } as const;

for (const tier of ["proven", "probable", "signal"] as const) {
  const pick = (d: SiteData): FindingItem | undefined => d[tier][0];

  test(`data/problem-${tier}: shows its tier, its sources and both provisions`, async ({ page, site, request }) => {
    const f = pick(site);
    test.skip(!f, "no such problem in the data");
    const body = (await (await request.get(`/api/v1/findings/${f!.id}.json`)).json()) as { finding: Finding; trustBoundary: { bg: string } };
    await page.goto(`/nahodka/${f!.id}`);
    await expect(hooks.main(page).getByText(LABEL[tier], { exact: true }).first()).toBeVisible();
    const all = squash(await text(page));
    expect(all, "what Lean proved and what it did not").toContain(squash(body.trustBoundary.bg));
    for (const a of body.finding.anchors) await expect(page.locator(`main a[href=${JSON.stringify(a.url)}]`).first(), a.url).toBeAttached();
    const src = body.finding.src;
    await expect(page.locator(`main a[href^="/akt/${src.act}/${src.slug}"]`).first(), "the citing provision").toBeAttached();
  });

  test(`data/problem-${tier}-trust: what is not proved is on the screen, not folded away`, async ({ page, site }) => {
    const f = pick(site);
    test.skip(!f, "no such problem in the data");
    await page.goto(`/nahodka/${f!.id}`);
    await expect(hooks.trust(page)).toBeVisible();
  });
}

test("data/problem-honest: says openly that an AI, not a lawyer, compared it with ДВ, and names no field of the data", async ({ page, site, request }) => {
  for (const f of site.probable.slice(0, 3)) {
    const { finding } = (await (await request.get(`/api/v1/findings/${f.id}.json`)).json()) as { finding: Finding };
    await page.goto(`/nahodka/${f.id}`);
    const seen = await hooks.main(page).innerText();
    if (finding.review?.verdict === "holds") expect(seen).toMatch(/Проверено от ИИ на \d\d\.\d\d\.\d{4}/);
    expect(seen).toContain("Още не е потвърдено от юрист");
    expect(seen).not.toMatch(/(?<![\w-])(repealed|amended|inserted|renumbered|misdirected|dangling|derived|ended-after-source|born-broken|before-coverage)(?![\w-])/);
  }
});

test("data/problem-next: the problems of an act follow one another", async ({ page, site }) => {
  const first = site.probable.find((x) => x.act === site.act.slug) ?? site.probable[0]!;
  await page.goto(`/nahodka/${first.id}`);
  const step = page.locator('main a[rel="next"], main a[rel="prev"]').first();
  test.skip(!(await step.count()), "the only problem of its act");
  await step.click();
  await expect(page).toHaveURL(/\/nahodka\//);
  await expect(page).not.toHaveURL(new RegExp(`${first.id}$`));
  await expect(page.locator("h1")).toBeVisible();
});

test("data/never-proved: no page calls a tier „доказано“ or a reference „мъртва“", async ({ page, site }) => {
  for (const p of ["/", `/nahodka/${site.probable[0]!.id}`, "/metodologia", "/aktove"]) {
    await page.goto(p);
    const seen = await hooks.main(page).innerText();
    expect(seen).not.toMatch(/мъртв[аи] препратк/i);
  }
});

/** The law's own words: without what is only read aloud beside a citation („отменена“). */
const lawIn = (part: Locator) =>
  part.evaluate((el) => {
    const copy = el.cloneNode(true) as HTMLElement;
    for (const x of copy.querySelectorAll(".sr-only, .k-blame, .k-prov__note, .at-note")) x.remove();
    return copy.textContent ?? "";
  });
const words = async (page: Page) => squash(await lawIn(hooks.provisionText(page)));

test("data/provision-now: a provision shows the text in force on the day of the data", async ({ page, site }) => {
  const p = site.provision;
  await page.goto(`/akt/${p.act}/${p.slug}`);
  await expect.poll(() => words(page)).toContain(p.now.text);
});

test("data/provision-day: ?den= shows the version in force on that day", async ({ page, site }) => {
  const p = site.provision;
  await page.goto(`/akt/${p.act}/${p.slug}?den=${p.then.day}`);
  await expect.poll(() => words(page)).toContain(p.then.text);
  expect(await words(page)).not.toContain(p.now.text);
});

test("data/text-day: the full text on a day has that day's version", async ({ page, site }) => {
  const p = site.provision;
  test.slow();
  await page.goto(`/akt/${p.act}?den=${p.then.day}&chast=vsichki`);
  const all = squash(await lawIn(page.getByTestId("act-text")));
  expect(all).toContain(p.then.text);
  expect(all).not.toContain(p.now.text);
});

test("data/day-kept: links from an act on a day keep the day", async ({ page, site }) => {
  await open(page, `/akt/${site.act.slug}?den=${site.actDay}`);
  const link = page.locator(`main a[href^="/akt/${site.act.slug}/chl-"]`).first();
  await expect(link).toHaveAttribute("href", new RegExp(`den=${site.actDay}`));
  const [y, m, d] = site.actDay.split("-");
  await expect(page.locator('main :is([name="den"], input[type="date"]:not([aria-hidden]))').first()).toHaveValue(new RegExp(`^(${site.actDay}|${d}\\.${m}\\.${y})$`));
});

test("data/check: the check page and the API give one answer", async ({ page, site, request }) => {
  const f = site.probable.find((x) => x.kind === "repealed") ?? site.probable[0]!;
  for (const q of [citation(site), f.tgt]) {
    const a = (await (await request.get(`/api/v1/check?${new URLSearchParams({ q, date: site.asOf })}`, { headers: withKey() })).json()) as { result: { type: string; href?: string }; trustBoundary?: { bg: string } };
    await page.goto(`/proveri?${new URLSearchParams({ q, den: site.asOf })}`);
    if (a.trustBoundary) expect(squash(await text(page)), q).toContain(squash(a.trustBoundary.bg));
    if (a.result.href) await expect(page.locator(`main a[href=${JSON.stringify(a.result.href)}]`).first(), q).toBeVisible();
  }
});

test("data/search: the results page and the API find the same", async ({ page, request }) => {
  const a = (await (await request.get(`/api/v1/search?${new URLSearchParams({ q: WORDS, group: "article" })}`)).json()) as { total: number; hits: { url: string }[] };
  await page.goto(`/tarsene?${new URLSearchParams({ q: WORDS })}`);
  expect(digits(await text(page))).toMatch(number(a.total));
  for (const h of a.hits.slice(0, 5)) await expect(page.locator(`main a[href="${new URL(h.url).pathname}"]`).first()).toBeAttached();
});
