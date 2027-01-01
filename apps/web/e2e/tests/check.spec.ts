// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Page, Request } from "@playwright/test";
import { expect, open, test } from "../fixtures.ts";
import { hooks } from "../hooks.ts";
import { citation } from "../routes.ts";
import type { SiteData } from "../site-data.ts";
import { decreeText } from "../widgets.ts";

/**
 * The two checks and what each promises: a citation goes to the server and into the address, a
 * decree never leaves the browser.
 */

const NAME = "Проба Измислена";
const EGN = "8001010000";
/** A whole decree, with what must not leave the browser before, between and after the citations. */
const document = (d: SiteData) =>
  `НАКАЗАТЕЛНО ПОСТАНОВЛЕНИЕ № 77-0001\n${decreeText(d)}\nНарушител: ${NAME}, ЕГН ${EGN}, ул. „Измислена“ 5.\nПо чл. на лицето ${NAME} е връчен препис.`;

const field = (page: Page) => page.locator('main [name="text"]');
const day = (page: Page) => page.locator('main [name="date"]');
const press = (page: Page) => page.locator('main form:has([name="text"]) button[type="submit"]').click();
const report = (page: Page) => page.locator('main a[href*="/proveri/np/doklad#"]').first();
const rows = (page: Page) => page.locator("main li[data-status]");
const bg = (iso: string) => iso.split("-").reverse().join(".");

/** Everything the page sends, addresses and bodies, decoded. */
function sent(page: Page): () => string {
  const all: string[] = [];
  page.on("request", (r: Request) => all.push(`${r.url()} ${r.postData() ?? ""} ${r.headers().referer ?? ""}`));
  return () =>
    all
      .map((s) => {
        try {
          return `${s} ${decodeURIComponent(s.replace(/\+/g, " "))}`;
        } catch {
          return s;
        }
      })
      .join("\n");
}

function clean(all: string) {
  for (const secret of [NAME, NAME.split(" ")[0]!, EGN, "ПОСТАНОВЛЕНИЕ", "Нарушител"]) expect(all).not.toContain(secret);
}

async function paste(page: Page, text: string) {
  await hooks.checkForm(page).locator("[name=q]").focus();
  await page.evaluate((s) => {
    const data = new DataTransfer();
    data.setData("text/plain", s);
    window.document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

test("check/decree-private: no request and no address ever holds a word of the decree", async ({ page, site }) => {
  const all = sent(page);
  await open(page, "/proveri/np");
  await field(page).fill(document(site));
  await press(page);
  await expect(report(page)).toBeVisible();
  clean(decodeURIComponent(page.url()));
  // the link holds the citations and the days, packed: nothing else
  const packed = Buffer.from(page.url().split("#np=")[1]!, "base64url").toString("utf8");
  clean(packed);
  await report(page).click();
  await expect(page.locator('main a[href*="/proveri/np#"]').first()).toBeVisible();
  await page.goBack();
  await expect(field(page)).toHaveValue(document(site));
  expect(all()).toContain("/api/v1/check-decree");
  clean(all());
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain(EGN);
});

test("check/decree-no-get: the decree's form has no way to send itself", async ({ page, site }) => {
  await open(page, "/proveri/np");
  await field(page).fill(document(site));
  const all = sent(page);
  const before = page.url();
  // the browser's own submission, past the page's code
  await page.evaluate(() => (window.document.querySelector('main form:has([name="text"])') as HTMLFormElement).submit());
  await page.waitForTimeout(500);
  expect(page.url()).toBe(before);
  clean(all());
});

test("check/document: a decree pasted into the citation field is not sent, and moves to its own tool", async ({ page, site }) => {
  await open(page, "/proveri");
  const all = sent(page);
  const before = page.url();
  await paste(page, document(site));
  const go = page.locator('main a[href="/proveri/np"]').last();
  await expect(go).toBeVisible();
  await page.waitForTimeout(800);
  expect(page.url()).toBe(before);
  expect(all()).not.toContain("/api/v1/check");
  await go.click();
  await expect(field(page)).toHaveValue(document(site));
  clean(all());
  clean(decodeURIComponent(page.url()));
});

test("check/document-typed: ten digits or an ЕГН in the citation field ask nothing", async ({ page }) => {
  await open(page, "/proveri");
  const all = sent(page);
  await hooks.checkForm(page).locator("[name=q]").fill(`${NAME}, ЕГН ${EGN}`);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(800);
  expect(all()).not.toContain("/api/v1/check");
  clean(decodeURIComponent(page.url()));
});

test("check/decree-headline: the headline counts what the rows show, the ones not in force first", async ({ page, site }) => {
  await open(page, "/proveri/np");
  await field(page).fill(`На ${bg(site.asOf)} г. е нарушил чл. 99999 от ${site.provision.short} и ${site.provision.label} от ${site.provision.short}.`);
  await press(page);
  await expect(rows(page)).toHaveCount(2);
  await expect(page.locator("main h2").first()).toContainText("1 от 2");
  await expect(page.locator("main h2").first()).toContainText(bg(site.asOf));
  await expect(page.locator("main h2").first()).toBeFocused();
  await expect(rows(page).first()).not.toHaveAttribute("data-status", "ok");
  await expect(rows(page).last()).toHaveAttribute("data-status", "ok");
  await expect(hooks.trust(page)).toBeVisible();
});

test("check/decree-later: a text changed after the day is said, with both texts one click away", async ({ page, site }) => {
  await open(page, "/proveri/np");
  await field(page).fill(decreeText(site));
  await press(page);
  const { act, slug, then } = site.provision;
  const compare = page.locator(`main a[href="/akt/${act}/izmenenia/mezhdu?ot=${then.day}&do=${site.asOf}&tekst=${slug}"]`).first();
  await expect(compare).toBeVisible();
  // that provision and its parts, not every change of the act
  await page.goto((await compare.getAttribute("href"))!);
  const shown = page.getByTestId("changes").locator(":scope > li");
  await expect(shown.first()).toBeVisible();
  for (const id of await shown.evaluateAll((all) => all.map((li) => li.id))) expect(id === slug || id.startsWith(`${slug}/`), id).toBe(true);
});

test("check/decree-stale: a changed text or day marks the answer as old", async ({ page, site }) => {
  await open(page, "/proveri/np");
  await field(page).fill(decreeText(site));
  await press(page);
  await expect(report(page)).toBeVisible();
  await field(page).fill(`${decreeText(site)} И чл. 1.`);
  await expect(report(page)).toBeHidden();
  const again = page.getByRole("button", { name: "Проверете отново" });
  await again.click();
  await expect(report(page)).toBeVisible();
  await day(page).fill(site.asOf);
  await expect(report(page)).toBeHidden();
  await again.click();
  await expect(page.locator("main h2").first()).toContainText(bg(site.asOf));
});

test("check/decree-link: a link opens the check without the text, and its day can be changed", async ({ page, site }) => {
  await open(page, "/proveri/np");
  await field(page).fill(decreeText(site));
  await press(page);
  await expect(report(page)).toBeVisible();
  const link = page.url();
  await page.goto("/aktove");
  await open(page, link);
  await expect(report(page)).toBeVisible();
  await expect(field(page)).toHaveValue("");
  await expect(page.locator("main h2").first()).toContainText(bg(site.provision.then.day));
  await day(page).fill(site.asOf);
  await press(page);
  await expect(page.locator("main h2").first()).toContainText(bg(site.asOf));
});

test("check/decree-broken-link: a damaged link says so and leaves an empty form", async ({ page }) => {
  await open(page, "/proveri/np#np=povredena");
  await expect(page.locator("main [data-tone=warning]").first()).toContainText("повредена");
  await expect(field(page)).toHaveValue("");
});

test("check/decree-error: the text stays after a failure and the old answer goes", async ({ page, site }) => {
  await open(page, "/proveri/np");
  await field(page).fill(decreeText(site));
  await press(page);
  await expect(rows(page).first()).toBeVisible();
  await page.route("**/api/v1/check-decree", (r) => r.fulfill({ status: 503, json: {} }));
  await field(page).fill(`${decreeText(site)} Край.`);
  await press(page);
  await expect(hooks.error(hooks.main(page))).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await expect(field(page)).toHaveValue(`${decreeText(site)} Край.`);
});

test("check/decree-file: a PDF is read in the browser into the field, and never sent; a scan is said to be one", async ({ page, site, browserName }) => {
  test.skip(browserName !== "chromium", "only Chromium makes the PDF");
  const maker = await page.context().newPage();
  const pdf = async (html: string) => {
    await maker.setContent(html);
    return { name: "np.pdf", mimeType: "application/pdf", buffer: await maker.pdf({ format: "A4" }) };
  };
  const words = await pdf(`<p style="font:12pt serif;white-space:pre-wrap">${document(site)}</p>`);
  const scan = await pdf(`<img src="data:image/png;base64,${(await maker.screenshot()).toString("base64")}">`);
  await maker.close();
  const all = sent(page);
  await open(page, "/proveri/np");
  const file = page.locator('main input[type="file"]');
  await file.setInputFiles(words);
  await expect(field(page)).toHaveValue(new RegExp(NAME));
  await press(page);
  await expect(rows(page).first()).toBeVisible();
  for (const secret of [NAME, EGN, "np.pdf", "%PDF"]) expect(all()).not.toContain(secret);
  await file.setInputFiles(scan);
  await expect(page.locator("main [data-tone=warning]").first()).toContainText("сканиран");
  await expect(field(page)).toHaveValue(new RegExp(NAME));
});

test("check/decree-long: over the limit it says that only the first part is read", async ({ page, site }) => {
  await open(page, "/proveri/np");
  await field(page).fill(decreeText(site).padEnd(25_000, " а"));
  await expect(page.locator("main [data-tone=warning]").first()).toContainText(/20\s000/);
  await press(page);
  await expect(rows(page).first()).toBeVisible();
  await expect(page.locator("main")).toContainText(/Прочетохме първите 20\s000/);
});

test("check/decree-empty: nothing pasted is said at the field, a text without a citation in the answer", async ({ page }) => {
  await open(page, "/proveri/np");
  await press(page);
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveAttribute("aria-invalid", "true");
  await field(page).fill("Тук няма нищо за проверка.");
  await press(page);
  await expect(hooks.empty(page)).toBeVisible();
});

test("check/report-print: the printed table keeps its columns and the page its heading", async ({ page, site }) => {
  await open(page, "/proveri/np");
  await field(page).fill(decreeText(site));
  await press(page);
  await report(page).click();
  await expect(page.locator("main table tbody tr").first()).toBeVisible();
  await expect(page.locator("h1")).toHaveCount(1);
  await page.emulateMedia({ media: "print" });
  await page.setViewportSize({ width: 680, height: 960 });
  await expect(page.locator("h1")).toBeVisible();
  expect(await page.locator("main table tbody tr").first().evaluate((r) => getComputedStyle(r).display)).toBe("table-row");
  await expect(page.locator("main form, main button")).toHaveCount(await page.locator("main button").count());
  await expect(page.locator("main button:visible")).toHaveCount(0);
  expect(await page.evaluate(() => window.document.scrollingElement!.scrollWidth)).toBeLessThanOrEqual(680);
});

test("check/document-report: an answer leads to its report, with the day, the provision and nothing of a decree", async ({ page, site }) => {
  await open(page, `/proveri?${new URLSearchParams({ q: citation(site), den: site.asOf })}`);
  await page.locator('main a[href*="/proveri/doklad#"]').first().click();
  await expect(page.locator("main table tbody tr")).toHaveCount(1);
  await expect(page.locator("h1")).toHaveText("Доклад за документа");
  await expect(page.locator("main")).not.toContainText(/постановлени|нарушени/);
  await open(page, "/proveri/doklad");
  await expect(hooks.empty(page).locator('a[href="/proveri"]')).toBeVisible();
});

test("check/report-missing: without a check the report leads to one", async ({ page }) => {
  await open(page, "/proveri/np/doklad");
  await expect(hooks.empty(page).locator('a[href="/proveri/np"]')).toBeVisible();
  await open(page, "/proveri/np/doklad#np=povredena");
  await expect(hooks.empty(page)).toBeVisible();
});

test("check/answers: every kind of answer has its words and a way on, and no raw key", async ({ page, site }) => {
  const at = (q: string, den = "") => `/proveri?${new URLSearchParams({ q, ...(den ? { den } : {}) })}`;
  const next = "main a[href^='/proveri?q='], main a[href^='/pokritie'], main a[href^='/tarsene?q=']";
  for (const [what, path, says, way] of [
    ["in force", at(citation(site), site.asOf), /Да, /, "main a[href^='/akt/']"],
    ["no such provision", at(`чл. 99999 от ${site.provision.short}`, site.asOf), /Не, .* няма/, "main a[href^='/akt/'], main a[href^='/nahodka/']"],
    ["no citation", at("глоба"), /Не разпознахме/, next],
    ["no act", at("чл. 45"), /От кой акт/, next],
    ["an act we do not have", at("чл. 5 от Измисления закон"), /Не проверяваме/, next],
    ["after the data", at(citation(site), "2100-01-01"), /нямаме данни/, next],
  ] as const) {
    await page.goto(path);
    await expect(page.locator("main"), what).toContainText(says);
    await expect(page.locator(way).first(), what).toBeVisible();
    expect(await page.locator("main").innerText(), what).not.toMatch(/(?:check|decree)\.[a-z]/i);
  }
  await page.goto(at(citation(site), "2026-02-31"));
  await expect(page.locator('main [name="den"]')).toHaveAttribute("aria-invalid", "true");
});

test("check/failure: a failed check leaves no older answer on the page", async ({ page, site }) => {
  await open(page, `/proveri?${new URLSearchParams({ q: citation(site), den: site.asOf })}`);
  await expect(page.locator("main article[data-verdict]")).toBeVisible();
  await page.route("**/api/v1/check?*", (r) => r.fulfill({ status: 500, json: {} }));
  await hooks.checkForm(page).locator("[name=q]").fill(`чл. 99999 от ${site.provision.short}`);
  await expect(hooks.error(hooks.main(page))).toBeVisible();
  await expect(page.locator("main article[data-verdict]")).toHaveCount(0);
});

test("check/submit-focus: Enter takes the reader to the answer and writes the address", async ({ page, site }) => {
  await open(page, "/proveri");
  await hooks.checkForm(page).locator("[name=q]").fill(citation(site));
  await page.keyboard.press("Enter");
  await expect(page.locator("main article h2").first()).toBeFocused();
  await expect(page).toHaveURL(/\/proveri\?q=/);
});

/** The site's best-known problem: in force, and it refers to an алинея the Constitutional Court voided. */
const KNOWN = { cite: "чл. 189е, ал. 13 от ЗДвП", link: 'main a[href="/nahodka/zdvp-chl-189e-al-13--r4"]' };

test("check/problem-inside: a provision in force says that its text refers to one that is not", async ({ page }) => {
  await page.goto(`/proveri?${new URLSearchParams({ q: KNOWN.cite })}`);
  await expect(page.locator("main article[data-verdict=ok]")).toBeVisible();
  await expect(page.getByTestId("provision-problems")).toContainText("В този текст има");
  await expect(page.locator(KNOWN.link)).toBeVisible();
});

test("check/problem-inside-decree: the decree's check and its report say it too", async ({ page }) => {
  await open(page, "/proveri/np");
  await field(page).fill(`На 12.02.2023 г. е нарушил ${KNOWN.cite}.`);
  await press(page);
  await expect(rows(page).first()).toHaveAttribute("data-status", "ok");
  await expect(rows(page).first().getByTestId("provision-problems")).toContainText("В този текст има");
  await expect(page.locator(KNOWN.link)).toBeVisible();
  await report(page).click();
  await expect(page.getByTestId("provision-problems").first()).toBeVisible();
  await expect(page.getByTestId("report-sources").locator('a[href="/nahodka/zdvp-chl-189e-al-13--r4"]')).toBeVisible();
});
