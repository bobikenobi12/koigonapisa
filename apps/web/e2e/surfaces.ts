// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { expect, type Locator, type Page } from "@playwright/test";
import { BASE_URL } from "./env.ts";
import { hooks, open } from "./hooks.ts";
import { READER, STRANGER, account, api, fault, pageData, stopToken, stubStripe, type StripeAnswers } from "./mocks.ts";
import { MAINTAINER, THREAD, provenKep, sealed, signIn, watching } from "./people.ts";
import { WORDS, citation } from "./routes.ts";
import type { SiteData } from "./site-data.ts";
import { decreeText, fillVerdict } from "./widgets.ts";

/**
 * What a reader can see that no address of routes.ts shows by itself: an open dialog, an error, a
 * wait, a signed-in page, paper, a page without JavaScript. Each has an id and a way to reach it;
 * pictures (shots, visual), accessibility and layout (design.spec.ts) go through all of them, and
 * docs/SITE-MAP.md lists them under their page. A new state gets a line here.
 */
export interface Surface {
  id: string;
  /** The page it belongs to, as in Route.page. */
  page: string;
  what: string;
  reach: (page: Page, d: SiteData) => Promise<unknown>;
  /** Only on the runner's own site: signs somebody in, or writes. */
  local?: boolean;
  /** Only where the site is this narrow. */
  phone?: boolean;
  /** Also photographed on the narrowest phone. */
  narrow?: boolean;
  /** In both themes on a desktop and a phone, as a page of routes.ts: it is a page with no address for a stranger. */
  all?: boolean;
  /** As printed. */
  print?: boolean;
  /** Without JavaScript. */
  nojs?: boolean;
  when?: (d: SiteData) => boolean;
}

const go = (path: string | ((d: SiteData) => string)) => (page: Page, d: SiteData) => page.goto(typeof path === "string" ? path : path(d));
/** Only that part of the page: the whole of it is longer than a picture. */
const lawTable = async (page: Page) => {
  await open(page, "/dizain");
  await page.locator("#tablitsa-v-teksta").evaluate((part) => {
    for (let e: Element = part; e.parentElement && e.tagName !== "MAIN"; e = e.parentElement) for (const s of e.parentElement.children) if (s !== e && !s.querySelector("h1")) (s as HTMLElement).style.display = "none";
  });
  await expect(page.locator("#tablitsa-v-teksta table").first()).toBeVisible();
};
const error = (page: Page | Locator) => expect(hooks.error(page)).toBeVisible();
const fullWords = (path: (d: SiteData) => string) => async (page: Page, d: SiteData) => {
  await page.addInitScript(() => localStorage.setItem("words", "full"));
  await open(page, path(d));
};

const provision = (d: SiteData) => `/akt/${d.provision.act}/${d.provision.slug}`;
const citing = (d: SiteData) => `/akt/${d.citing.act}/${d.citing.slug}`;
const problem = (d: SiteData) => `/nahodka/${d.probable[0]!.id}`;
const verify = (d: SiteData) => `/za-yuristi/proverka/${d.probable[0]!.id}`;

async function palette(page: Page, q: string) {
  await open(page, "/aktove");
  await hooks.searchOpen(page).click();
  await hooks.dialog(page).getByRole("combobox").fill(q);
}
async function profile(page: Page, view: unknown) {
  await account(page, view);
  await open(page, "/aktove");
  await hooks.accountOpen(page).click();
}
const LAWYER = { signedIn: true, configured: true, id: "U-0123456789", lawyer: "L-0123456789", passkeys: [], forum: false };

const email = (page: Page) => page.locator('main [name="email"]');
const send = (page: Page) => page.locator('main form:has([name="email"]) button[type="submit"]').first();
async function credentials(page: Page) {
  await email(page).fill("proba@example.invalid");
  await page.locator('main [name="password"]').fill("пробна парола 1");
  await send(page).click();
}
async function donate(page: Page, answers: StripeAnswers = {}, monthly = false) {
  await stubStripe(page, answers);
  await page.route("**/api/donate/intent", (route) => route.fulfill({ json: { clientSecret: "pi_e2e_secret_e2e" } }));
  await open(page, "/podkrepa");
  await email(page).fill("proba@example.invalid");
  if (monthly) await page.locator('main [name="plan"][value="monthly"]').check({ force: true });
  await send(page).click();
}

async function check(page: Page, q: string) {
  const form = hooks.checkForm(page);
  await form.locator("[name=q]").fill(q);
  await form.locator('button[type="submit"]').click();
}
async function decree(page: Page, d: SiteData, text = decreeText(d)) {
  await open(page, "/proveri/np");
  await page.locator('main [name="text"]').fill(text);
  await page.locator('main form:has([name="text"]) button[type="submit"]').click();
}
const reportLink = (page: Page) => page.locator('main a[href*="/proveri/np/doklad#"]').first();
async function report(page: Page, d: SiteData) {
  await decree(page, d);
  await page.goto((await reportLink(page).getAttribute("href"))!);
  await expect(page.locator('main a[href*="/proveri/np#"]').first()).toBeVisible();
}
/** Answers of every kind in one decree: in force, never there, unread. */
const mixed = (d: SiteData) => `${decreeText(d)} Нарушен е и чл. 99999 от ${d.provision.short}, както и чл. 5.`;

async function asLawyer(page: Page, d: SiteData, id: string) {
  await signIn(page.context(), id);
  await open(page, verify(d));
  await page.waitForTimeout(700);
}
/** The last answer of a choice: the act with the fewest problems, each answered; no answer reaches the store. */
export async function finished(page: Page): Promise<void> {
  const id = "00000000c6";
  await signIn(page.context(), id);
  await page.route("**/api/lawyer/answer", (r) => r.fulfill({ json: { status: "filed", id: `L-${id}` } }));
  await open(page, "/za-yuristi");
  const acts = await page.locator('main select[name="akt"] option').evaluateAll((l) => l.flatMap((o) => { const n = /\((\d+)\)$/.exec(o.textContent ?? ""); return n ? [{ akt: (o as HTMLOptionElement).value, left: Number(n[1]) }] : []; }));
  const fewest = acts.sort((a, b) => a.left - b.left || a.akt.localeCompare(b.akt))[0]!;
  await open(page, `/za-yuristi?akt=${fewest.akt}`);
  await open(page, (await page.locator('main a[href*="/za-yuristi/proverka/"]').first().getAttribute("href"))!);
  for (let i = 0; i < fewest.left; i++) {
    const at = page.url();
    await page.waitForTimeout(700);
    await page.locator("#verdict-confirm").click();
    await expect(page).not.toHaveURL(at);
  }
  await expect(page).toHaveURL(/gotovo=1/);
  // sent: nothing to take back any more
  await expect(page.getByTestId("outbox").getByRole("button")).toHaveCount(0, { timeout: 30_000 });
}
/** „чл. 11, ал. 5 ЗДДФЛ“ of a provision that is no longer law. */
const struck = (d: SiteData) => {
  const [, art, al] = /^chl-([^/]+)(?:\/al-([^/]+))?/.exec(d.struck!.slug)!;
  return `чл. ${art}${al ? `, ал. ${al}` : ""} ${d.act.short}`;
};
const outcome = (o: object) => async (page: Page) => page.goto(`/za-yuristi/vhod?k=${encodeURIComponent(sealed(o, "kep-result"))}`);
const approval = (ref: string) => sealed({ id: "L-00000000d1", route: "advocate", name: "Анна Иванова Петрова", email: "anna@example.invalid", ref }, "approve");

const forum = (d: SiteData) => d.features.forum;
const support = (d: SiteData) => d.features.support;
/** The runner's keys are not real: its server gets no answer from Stripe, and the browser asks the stand-in. */
const RETURN = "/podkrepa/blagodarim?payment_intent=pi_e2e&payment_intent_client_secret=pi_e2e_secret_e2e";
const thread = `/forum/t/${THREAD}`;

export const SURFACES: Surface[] = [
  // --- the shell ---
  { id: "menu", page: "", what: "the phone's menu", phone: true, reach: async (page) => { await open(page, "/"); await hooks.menuOpen(page).click(); } },
  { id: "words-home", page: "", what: "the home page with „Без съкращения“", reach: fullWords(() => "/") },
  { id: "suggestions", page: "", what: "the home search, as you type", reach: async (page) => { await open(page, "/"); await hooks.searchForm(page).locator("[name=q]").fill(WORDS); await expect(page.getByRole("option").nth(1)).toBeVisible(); } },
  { id: "suggestions-failed", page: "", what: "the home search when the server fails", reach: async (page) => { await open(page, "/"); await fault(page, api("/api/v1/search"), "500"); await hooks.searchForm(page).locator("[name=q]").fill(WORDS); await error(page); } },
  { id: "palette", page: "", what: "the search dialog, just opened", reach: async (page) => { await open(page, "/aktove"); await hooks.searchOpen(page).click(); await expect(hooks.dialog(page)).toBeVisible(); } },
  { id: "palette-found", page: "", what: "the search dialog with rows", reach: async (page) => { await palette(page, WORDS); await expect(hooks.dialog(page).getByRole("option").nth(1)).toBeVisible(); } },
  { id: "palette-none", page: "", what: "the search dialog without a result", reach: async (page) => { await palette(page, "ксилофонщъх"); await expect(hooks.empty(hooks.dialog(page))).toBeVisible(); } },
  { id: "palette-waiting", page: "", what: "the search dialog, waiting", reach: async (page) => { await fault(page, api("/api/v1/search"), "slow"); await palette(page, WORDS); await expect(hooks.pending(hooks.dialog(page))).toBeVisible(); } },
  { id: "palette-limited", page: "", what: "the search dialog after too many tries", reach: async (page) => { await fault(page, api("/api/v1/search"), "429"); await palette(page, WORDS); await error(hooks.dialog(page)); } },
  { id: "palette-offline", page: "", what: "the search dialog without a network", reach: async (page) => { await fault(page, api("/api/v1/search"), "offline"); await palette(page, WORDS); await error(hooks.dialog(page)); } },
  { id: "profile-waiting", page: "", what: "the profile, finding out who is signed in", reach: async (page) => { await fault(page, api("/api/account"), "slow"); await open(page, "/aktove"); await hooks.accountOpen(page).click(); await expect(hooks.dialog(page)).toBeVisible(); } },
  { id: "profile-out", page: "", what: "the profile, signed out", reach: (page) => profile(page, STRANGER) },
  { id: "profile-out-forum", page: "", what: "the profile, signed out, with the forum on", reach: (page) => profile(page, { ...STRANGER, forum: true }) },
  { id: "profile-failed", page: "", what: "the profile when the server fails", reach: async (page) => { await fault(page, api("/api/account"), "500"); await open(page, "/aktove"); await hooks.accountOpen(page).click(); await error(hooks.dialog(page)); } },
  { id: "profile-reader", page: "", what: "a reader's profile", reach: (page) => profile(page, READER) },
  { id: "profile-devices", page: "", what: "a profile with linked applications", reach: (page) => profile(page, { ...READER, access: true, devices: [{ id: "00000001", client: "word", label: "Служебен компютър", last: "2026-12-29" }, { id: "00000002", client: "extension", last: "2026-12-01" }] }) },
  { id: "sign-in-wrong", page: "vlizane", what: "a wrong password", reach: async (page) => { await page.route("**/api/account/email", (r) => r.fulfill({ status: 400, json: { ok: false, reason: "bad-login" } })); await open(page, "/vlizane"); await credentials(page); await error(page); } },
  { id: "sign-in-google-refused", page: "vlizane", what: "an address whose account Google does not open", reach: async (page) => { await open(page, "/vlizane?google=password"); await error(page); } },
  { id: "sign-in-limited", page: "vlizane", what: "too many tries", reach: async (page) => { await page.route("**/api/account/email", (r) => r.fulfill({ status: 429, headers: { "Retry-After": "600" }, json: { ok: false, reason: "rate-limited" } })); await open(page, "/vlizane"); await credentials(page); await error(page); } },
  { id: "sign-in-inside", page: "vlizane", what: "signed in already", reach: async (page) => { await account(page, { ...READER, access: true }); await open(page, "/vlizane"); await expect(page.locator('main a[href="/dobavki"]')).toBeVisible(); } },
  { id: "sign-up-weak", page: "vlizane", what: "a password that is easy to guess", reach: async (page) => { await page.route("**/api/account/email", (r) => r.fulfill({ status: 400, json: { ok: false, reason: "simple" } })); await open(page, "/vlizane?vid=nov"); await credentials(page); await expect(page.locator("main .k-err")).toBeVisible(); } },
  { id: "sign-up-code", page: "vlizane", what: "a new profile, waiting for the code", reach: async (page) => { await page.route("**/api/account/email", (r) => r.fulfill({ json: { ok: true } })); await open(page, "/vlizane?vid=nov"); await credentials(page); await expect(page.locator('main [name="code"]')).toBeVisible(); } },
  { id: "sign-up-code-wrong", page: "vlizane", what: "a wrong code", reach: async (page) => { await page.route("**/api/account/email", (r) => (r.request().postDataJSON().step === "confirm" ? r.fulfill({ status: 400, json: { ok: false, reason: "bad-code" } }) : r.fulfill({ json: { ok: true } }))); await open(page, "/vlizane?vid=nov"); await credentials(page); await page.locator('main [name="code"]').fill("ABCD-EFGH"); await page.locator('main form button[type="submit"]').click(); await expect(page.locator("main .k-err")).toBeVisible(); } },
  { id: "new-password-code", page: "vlizane", what: "a new password, with the code", reach: async (page) => { await page.route("**/api/account/email", (r) => r.fulfill({ json: { ok: true } })); await open(page, "/vlizane?vid=parola"); await email(page).fill("proba@example.invalid"); await send(page).click(); await expect(page.locator('main [name="code"]')).toBeVisible(); } },
  { id: "access-code", page: "dostup", what: "signed in, without access", reach: async (page) => { await account(page, READER); await open(page, "/dostup"); await expect(page.locator('main [name="code"]')).toBeVisible(); } },
  { id: "access-have", page: "dostup", what: "signed in, with access", reach: async (page) => { await account(page, { ...READER, access: true }); await open(page, "/dostup"); await expect(page.locator('main [role="status"]').filter({ hasText: /\S/ }).first()).toBeVisible(); } },
  { id: "profile-email", page: "", what: "a profile with an e-mail, without a passkey", reach: (page) => profile(page, { ...READER, forum: false, name: undefined, passkeys: [], email: true, access: true, free: true }) },
  { id: "profile-lawyer", page: "", what: "a lawyer's profile, with the way to delete it open", reach: async (page) => { await profile(page, LAWYER); await hooks.dialog(page).locator("details > summary").last().click(); } },
  { id: "profile-last-key", page: "", what: "removing a lawyer's last passkey", reach: async (page) => { await page.route("**/api/account", (r) => (r.request().method() === "POST" ? r.fulfill({ json: { ok: false, reason: "confirm-last" } }) : r.fallback())); await profile(page, { ...LAWYER, passkeys: READER.passkeys }); await hooks.dialog(page).locator("section li button").first().click(); await page.waitForTimeout(400); } },
  { id: "going", page: "", what: "another page is on its way", reach: async (page) => { await open(page, "/aktove"); await fault(page, pageData("/komisii"), "slow"); await hooks.footer(page).locator('a[href="/komisii"]').click(); await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(700); } },
  { id: "plain-404", page: "", what: "a missing file, outside the site's shell (app/not-found.tsx)", reach: go("/nyama.txt") },
  // --- lists ---
  { id: "acts-filter-open", page: "aktove", what: "a filter of the acts, open", reach: async (page) => { await open(page, "/aktove"); const more = page.getByTestId("filters-open"); if (await more.isVisible()) await more.click(); await page.locator("main details.k-ms > summary").first().click(); } },
  { id: "acts-busy", page: "aktove", what: "the acts while a filter is on its way", reach: async (page) => { await open(page, "/aktove"); await fault(page, pageData("/aktove"), "slow"); await hooks.filterForm(page, "/aktove").locator("[name=q]").fill("закон"); await page.keyboard.press("Enter"); await page.waitForTimeout(400); } },
  { id: "acts-notice", page: "aktove", what: "an address with an unknown filter", reach: go("/aktove?tip=nyama") },
  { id: "acts-print", page: "aktove", what: "the acts on paper", print: true, reach: (page) => open(page, "/aktove") },
  { id: "acts-nojs", page: "aktove", what: "the acts without JavaScript", nojs: true, reach: go("/aktove") },
  { id: "problems-nojs", page: "problemi", what: "the problems without JavaScript", nojs: true, reach: go("/problemi") },
  { id: "coverage-nojs", page: "pokritie", what: "coverage without JavaScript", nojs: true, reach: go("/pokritie") },
  { id: "committees-nojs", page: "komisii", what: "the committees without JavaScript", nojs: true, reach: go("/komisii") },
  // --- an act ---
  { id: "act-missing", page: "akt/[slug]", what: "an act there is not", reach: go("/akt/nyama-takav-akt") },
  { id: "act-too-early", page: "akt/[slug]", what: "an act on a day before our texts", reach: go((d) => `/akt/${d.act.slug}?den=1850-01-01`) },
  { id: "act-bad-day", page: "akt/[slug]", what: "an act on a day that is not one", reach: go((d) => `/akt/${d.act.slug}?den=2026-02-31`) },
  { id: "act-print", page: "akt/[slug]", what: "an act on paper", print: true, reach: (page, d) => open(page, `/akt/${d.act.slug}`) },
  { id: "act-nojs", page: "akt/[slug]", what: "an act without JavaScript", nojs: true, reach: go((d) => `/akt/${d.act.slug}`) },
  { id: "act-words", page: "akt/[slug]", what: "an act with „Без съкращения“", reach: fullWords((d) => `/akt/${d.act.slug}`) },
  { id: "changes-between-empty", page: "akt/[slug]/izmenenia/mezhdu", what: "two days to choose", reach: go((d) => `/akt/${d.act.slug}/izmenenia/mezhdu`) },
  { id: "changes-between-wrong", page: "akt/[slug]/izmenenia/mezhdu", what: "two days in the wrong order", reach: go((d) => `/akt/${d.act.slug}/izmenenia/mezhdu?ot=${d.asOf}&do=${d.actDay}`) },
  { id: "changes-missing", page: "akt/[slug]/izmenenia/[issue]", what: "an issue that did not change the act", reach: go((d) => `/akt/${d.act.slug}/izmenenia/1800-1`) },
  // --- a provision ---
  { id: "provision-problem", page: "akt/[slug]/[...path]", what: "a provision with a problem in it", reach: (page, d) => open(page, citing(d)) },
  { id: "provision-inspect", page: "akt/[slug]/[...path]", what: "the panel of a citation", reach: async (page, d) => { await open(page, citing(d)); await page.locator('[data-testid="provision-text"] a[data-inspect]').first().click(); await expect(page.locator('dialog.k-insp a[href^="/akt/"], dialog.k-insp a[href^="/nahodka/"]').first()).toBeVisible(); } },
  { id: "provision-inspect-waiting", page: "akt/[slug]/[...path]", what: "the panel, waiting", reach: async (page, d) => { await open(page, citing(d)); await fault(page, api("/api/inspect"), "slow"); await page.locator('[data-testid="provision-text"] a[data-inspect]').first().click(); await expect(page.locator("dialog.k-insp")).toBeVisible(); } },
  { id: "provision-inspect-failed", page: "akt/[slug]/[...path]", what: "the panel when the server fails", reach: async (page, d) => { await open(page, citing(d)); await fault(page, api("/api/inspect"), "500"); await page.locator('[data-testid="provision-text"] a[data-inspect]').first().click(); await error(page.locator("dialog.k-insp")); } },
  { id: "provision-compare", page: "akt/[slug]/[...path]", what: "two texts of a provision compared", when: (d) => d.versions !== null, reach: async (page, d) => { await open(page, `/akt/${d.versions!.act}/${d.versions!.slug}`); await page.locator('[data-testid="compare"] button[type="submit"]').click(); await expect(page.getByTestId("compare-answer")).toBeVisible(); } },
  { id: "provision-struck", page: "akt/[slug]/[...path]", what: "a repealed or voided provision", when: (d) => d.struck !== null, reach: go((d) => `/akt/${d.struck!.act}/${d.struck!.slug}`) },
  { id: "provision-hollow", page: "akt/[slug]/[...path]", what: "an article made of алинеи", when: (d) => d.hollow !== null, reach: go((d) => `/akt/${d.hollow!.act}/${d.hollow!.slug}`) },
  { id: "provision-missing", page: "akt/[slug]/[...path]", what: "a provision there is not", reach: go((d) => `/akt/${d.act.slug}/chl-99999`) },
  { id: "provision-too-early", page: "akt/[slug]/[...path]", what: "a provision on a day before our texts", reach: go((d) => `${provision(d)}?den=1850-01-01`) },
  { id: "provision-print", page: "akt/[slug]/[...path]", what: "a provision on paper", print: true, reach: (page, d) => open(page, citing(d)) },
  { id: "provision-nojs", page: "akt/[slug]/[...path]", what: "a provision without JavaScript", nojs: true, reach: go(citing) },
  { id: "provision-words", page: "akt/[slug]/[...path]", what: "a provision with „Без съкращения“", reach: fullWords(citing) },
  // --- a problem ---
  { id: "problem-day", page: "nahodka/[id]", what: "a problem asked about on an earlier day", reach: (page, d) => open(page, `${problem(d)}?den=1995-01-01`) },
  { id: "problem-gone", page: "nahodka/[id]", what: "a problem no longer listed", reach: (page, d) => open(page, `/nahodka/${d.act.slug}-chl-99999--r1`) },
  { id: "problem-word", page: "nahodka/[id]", what: "a word of the dictionary, explained", reach: async (page, d) => { await open(page, problem(d)); await page.locator("main .k-term").first().click(); await page.waitForTimeout(200); } },
  { id: "problem-print", page: "nahodka/[id]", what: "a problem on paper", print: true, reach: (page, d) => open(page, problem(d)) },
  { id: "problem-nojs", page: "nahodka/[id]", what: "a problem without JavaScript", nojs: true, reach: go(problem) },
  { id: "problem-words", page: "nahodka/[id]", what: "a problem with „Без съкращения“", reach: fullWords(problem) },
  // --- search ---
  { id: "search-broken", page: "tarsene", what: "the search page when it breaks (error.tsx)", local: true, reach: async (page) => { await page.context().addCookies([{ name: "e2e-fault", value: "1", url: BASE_URL }]); await open(page, `/tarsene?q=${encodeURIComponent(WORDS)}`); await error(page); } },
  { id: "search-nojs", page: "tarsene", what: "the results without JavaScript", nojs: true, reach: go(`/tarsene?q=${encodeURIComponent(WORDS)}`) },
  // --- the checks ---
  { id: "check-in-force", page: "proveri", what: "a citation in force today", reach: async (page, d) => { await open(page, "/proveri"); await check(page, citation(d)); await expect(page.locator(`main a[href^="${provision(d)}"]`).first()).toBeVisible(); } },
  { id: "check-absent", page: "proveri", what: "a citation of a provision there is not", reach: go((d) => `/proveri?q=${encodeURIComponent(`чл. 99999 ${d.provision.short}`)}`) },
  { id: "check-struck", page: "proveri", what: "a citation of a repealed provision", when: (d) => d.struck !== null, reach: go((d) => `/proveri?q=${encodeURIComponent(`${struck(d)}`)}`) },
  { id: "check-waiting", page: "proveri", what: "a citation being checked", reach: async (page, d) => { await open(page, "/proveri"); await fault(page, api("/api/v1/check"), "slow"); await check(page, citation(d)); await page.waitForTimeout(300); } },
  { id: "check-failed", page: "proveri", what: "a citation the server failed to check", reach: async (page, d) => { await open(page, "/proveri"); await fault(page, api("/api/v1/check"), "500"); await check(page, citation(d)); await error(page); } },
  { id: "check-bad-day", page: "proveri", what: "a day that is not one", reach: async (page) => { await open(page, "/proveri"); await page.locator('main [name="den"]').fill("31.02.2020"); await page.locator('main [name="q"]').fill("чл. 5 ГПК"); await page.keyboard.press("Tab"); } },
  { id: "check-nojs", page: "proveri", what: "an answer without JavaScript", nojs: true, reach: go((d) => `/proveri?q=${encodeURIComponent(citation(d))}`) },
  { id: "decree-answer", page: "proveri/np", what: "a decree checked, with every kind of row", reach: async (page, d) => { await decree(page, d, mixed(d)); await expect(reportLink(page)).toBeVisible(); } },
  { id: "decree-none", page: "proveri/np", what: "a decree without a citation", reach: async (page, d) => { await decree(page, d, "Няма нищо за проверка тук."); await expect(hooks.empty(page)).toBeVisible(); } },
  { id: "decree-empty", page: "proveri/np", what: "nothing pasted", reach: async (page) => { await open(page, "/proveri/np"); await page.locator('main form:has([name="text"]) button[type="submit"]').click(); } },
  { id: "decree-failed", page: "proveri/np", what: "a decree the server failed to check", reach: async (page, d) => { await fault(page, api("/api/v1/check-decree"), "500"); await decree(page, d); await error(page); } },
  { id: "decree-waiting", page: "proveri/np", what: "a decree being checked", reach: async (page, d) => { await fault(page, api("/api/v1/check-decree"), "slow"); await decree(page, d); await page.waitForTimeout(300); } },
  { id: "decree-broken-link", page: "proveri/np", what: "a damaged link to a check", reach: (page) => open(page, "/proveri/np#np=nyama") },
  { id: "decree-nojs", page: "proveri/np", what: "the decree check without JavaScript", nojs: true, reach: go("/proveri/np") },
  { id: "document-report-print", page: "proveri/doklad", what: "the report of one citation, on paper", print: true, reach: async (page, d) => { await open(page, `/proveri?${new URLSearchParams({ q: citation(d), den: d.asOf })}`); await page.goto((await page.locator('main a[href*="/proveri/doklad#"]').first().getAttribute("href"))!); await expect(page.locator("main table tbody tr").first()).toBeVisible(); } },
  { id: "report-full", page: "proveri/np/doklad", what: "the report of a check", reach: report },
  { id: "report-print", page: "proveri/np/doklad", what: "the report on paper", print: true, reach: report },
  // --- lawyers ---
  { id: "lawyers-in", page: "za-yuristi", what: "the lawyers' page, signed in", local: true, reach: async (page) => { await signIn(page.context(), "00000000c1"); await open(page, "/za-yuristi"); } },
  { id: "lawyers-more", page: "za-yuristi", what: "how to sign and what we keep, open", reach: async (page) => { await open(page, "/za-yuristi#podpis"); await page.locator("#danni > summary").click(); await page.evaluate(() => scrollTo(0, 0)); } },
  { id: "verify-dispute", page: "za-yuristi/proverka/[id]", what: "„no“, before the КЕП: the whole form", reach: async (page, d) => { await fillVerdict(page, d); await page.locator('main [name="verdict"][value="dispute"]').check({ force: true }); } },
  { id: "verify-invalid", page: "za-yuristi/proverka/[id]", what: "a form with fields to put right", reach: async (page, d) => { await open(page, verify(d)); await page.locator('main [name="verdict"]').first().check({ force: true }); await page.locator('main form:has([name="verdict"]) button[type="submit"]').first().click(); await error(page); } },
  { id: "verify-sign", page: "za-yuristi/proverka/[id]", what: "the statement to sign", local: true, reach: async (page, d) => { await fillVerdict(page, d); await page.locator('main form:has([name="verdict"]) button[type="submit"]').first().click(); await expect(page.locator('main input[type="file"]')).toBeVisible(); } },
  { id: "verify-no-file", page: "za-yuristi/proverka/[id]", what: "the statement, sent without a file", local: true, reach: async (page, d) => { await fillVerdict(page, d); await page.locator('main form:has([name="verdict"]) button[type="submit"]').first().click(); await page.locator('main form:has(input[type="file"]) button[type="submit"]').click(); await page.waitForTimeout(500); } },
  { id: "verify-quick", page: "za-yuristi/proverka/[id]", what: "a signed-in lawyer's three buttons", local: true, narrow: true, reach: (page, d) => asLawyer(page, d, "00000000c2") },
  { id: "verify-quick-no", page: "za-yuristi/proverka/[id]", what: "a signed-in lawyer's „no“, without a reason", local: true, reach: async (page, d) => { await asLawyer(page, d, "00000000c3"); await page.locator("#verdict-dispute").click(); await page.locator('main form:has([name="reason"]) button[type="submit"]').click(); } },
  { id: "verify-outbox", page: "za-yuristi/proverka/[id]", what: "the next problem, with the last answer still to be undone", local: true, narrow: true, reach: async (page, d) => { await asLawyer(page, d, "00000000c4"); await page.route("**/api/lawyer/answer", (r) => r.fulfill({ json: { status: "filed", id: "L-00000000c4" } })); await page.locator("#verdict-confirm").click(); await expect(page.getByTestId("outbox").getByRole("button").first()).toBeVisible(); } },
  { id: "verify-outbox-failed", page: "za-yuristi/proverka/[id]", what: "an answer that did not go out", local: true, narrow: true, reach: async (page, d) => { await asLawyer(page, d, "00000000c5"); await page.route("**/api/lawyer/answer", (r) => r.fulfill({ status: 500, json: {} })); await page.locator("#verdict-confirm").click(); await expect(page.getByTestId("outbox").locator('[role="alert"]')).toBeVisible({ timeout: 30_000 }); } },
  { id: "lawyers-finished", page: "za-yuristi", what: "nothing left for this lawyer in what they chose", local: true, reach: finished },
  { id: "verify-nojs", page: "za-yuristi/proverka/[id]", what: "a problem to judge without JavaScript", nojs: true, reach: go(verify) },
  { id: "card-in", page: "za-yuristi/vhod", what: "a card accepted", local: true, reach: outcome({ status: "filed", id: "L-00000000d0" }) },
  { id: "card-pending", page: "za-yuristi/vhod", what: "a lawyer who waits for approval", local: true, reach: outcome({ status: "pending", mail: "sent", ref: "K-7F3A" }) },
  { id: "card-refused", page: "za-yuristi/vhod", what: "a card refused, started from a problem", local: true, reach: (page, d) => outcome({ status: "refused", reason: "name-mismatch", kepName: "АННА ИВАНОВА ПЕТРОВА", typedName: "Ана Петрова", finding: d.probable[0]!.id })(page) },
  { id: "card-limited", page: "za-yuristi/vhod", what: "a card, too many tries", reach: go("/za-yuristi/vhod?e=rate-limited&after=600") },
  { id: "card-register", page: "za-yuristi/vhod", what: "a card nobody is registered with", local: true, reach: async (page) => { await provenKep(page.context()); await outcome({ status: "unknown", kepName: "АННА ИВАНОВА ПЕТРОВА" })(page); } },
  { id: "card-resume", page: "za-yuristi/vhod", what: "a card accepted, the store silent", local: true, reach: async (page) => { await provenKep(page.context()); await outcome({ status: "upstream-error", kepName: "АННА ИВАНОВА ПЕТРОВА" })(page); } },
  { id: "approve-form", page: "za-yuristi/odobri", what: "the owner, approving a lawyer", local: true, reach: (page) => open(page, `/za-yuristi/odobri?t=${approval("K-E2E1")}`) },
  { id: "approve-decline", page: "za-yuristi/odobri", what: "the owner, saying why not", local: true, reach: async (page) => { await open(page, `/za-yuristi/odobri?t=${approval("K-E2E2")}`); for (const s of await page.locator("main details:not([open]) > summary").all()) await s.click(); } },
  // --- the forum, off at the launch ---
  { id: "forum-in", page: "forum", what: "the forum, signed in", local: true, when: forum, reach: async (page) => { await signIn(page.context(), "00000000f1", { lawyer: false, name: "Проба" }); await open(page, "/forum"); } },
  { id: "forum-error", page: "forum", what: "the forum after a refused vote", when: forum, reach: go("/forum?e=rate-limited") },
  { id: "thread", page: "forum/t/[id]", what: "a thread", local: true, when: forum, reach: go(thread) },
  { id: "thread-in", page: "forum/t/[id]", what: "a thread, signed in, answering", local: true, when: forum, reach: async (page) => { await signIn(page.context(), "00000000f2", { lawyer: false }); await open(page, thread); await page.locator("main li details > summary").first().click(); } },
  { id: "thread-team", page: "forum/t/[id]", what: "a thread for whoever looks after the forum", local: true, when: forum, reach: async (page) => { await signIn(page.context(), MAINTAINER, { lawyer: false }); await open(page, thread); } },
  { id: "thread-new", page: "forum/novo", what: "a new thread", local: true, when: forum, reach: async (page) => { await signIn(page.context(), "00000000f3", { lawyer: false }); await open(page, "/forum/novo"); } },
  { id: "thread-new-error", page: "forum/novo", what: "a new thread, refused", local: true, when: forum, reach: async (page) => { await signIn(page.context(), "00000000f4", { lawyer: false }); await open(page, "/forum/novo?e=invalid"); } },
  { id: "thread-missing", page: "forum/t/[id]", what: "a thread there is not", when: forum, reach: go("/forum/t/nyama") },
  // --- support ---
  { id: "support-invalid", page: "podkrepa", what: "an amount out of bounds", when: support, reach: async (page) => { await open(page, "/podkrepa"); await page.locator('main [name="amount"]').fill("0,2"); await send(page).click(); } },
  { id: "support-loading", page: "podkrepa", what: "the card fields on their way", when: support, reach: async (page) => { await stubStripe(page, { fields: "never" }); await open(page, "/podkrepa"); } },
  { id: "support-load-failed", page: "podkrepa", what: "card fields that did not come", when: support, reach: async (page) => { await page.clock.install(); await stubStripe(page, { fields: "never" }); await open(page, "/podkrepa"); await expect(async () => { await page.clock.runFor(4_000); await expect(hooks.error(hooks.main(page))).toBeVisible({ timeout: 500 }); }).toPass({ timeout: 20_000 }); } },
  { id: "support-declined", page: "podkrepa", what: "a declined card", when: support, reach: async (page) => { await donate(page, { confirm: "declined" }); await error(hooks.main(page)); } },
  { id: "support-limited", page: "podkrepa", what: "a donation after too many tries", when: support, reach: async (page) => { await open(page, "/podkrepa"); await fault(page, api("/api/donate/intent"), "429"); await email(page).fill("proba@example.invalid"); await send(page).click(); await error(hooks.main(page)); } },
  { id: "support-unknown", page: "podkrepa", what: "a payment nobody knows about yet", when: support, reach: async (page) => { await donate(page, { confirm: "lost", retrieve: "lost" }); await expect(page.getByTestId("payment-unknown")).toBeVisible({ timeout: 15_000 }); } },
  { id: "support-done", page: "podkrepa", what: "thanks for a monthly donation", when: support, reach: async (page) => { await donate(page, {}, true); await expect(page.getByTestId("donate-done")).toBeVisible(); } },
  { id: "support-nojs", page: "podkrepa", what: "the donation page without JavaScript", nojs: true, when: support, reach: go("/podkrepa") },
  { id: "support-return-done", page: "podkrepa/blagodarim", what: "back from the bank: paid", local: true, when: support, reach: async (page) => { await stubStripe(page, { retrieve: "succeeded" }); await open(page, RETURN); await expect(page.getByTestId("donate-done")).toBeVisible(); } },
  { id: "support-return-processing", page: "podkrepa/blagodarim", what: "back from the bank: the bank is not ready", local: true, when: support, reach: async (page) => { await stubStripe(page, { retrieve: "processing" }); await open(page, RETURN); await expect(page.getByTestId("donate-done")).toBeVisible(); } },
  { id: "support-return-failed", page: "podkrepa/blagodarim", what: "back from the bank: not paid", local: true, when: support, reach: async (page) => { await stubStripe(page, { retrieve: "requires_payment_method" }); await open(page, RETURN); await expect(page.getByTestId("donate-failed")).toBeVisible(); } },
  { id: "support-stop-confirm", page: "podkrepa/sprete", what: "stopping a monthly donation", local: true, when: (d) => d.features.stop, reach: (page) => open(page, `/podkrepa/sprete?t=${stopToken()}`) },
  { id: "support-stop-sent", page: "podkrepa/sprete", what: "the letter that stops a donation is sent", when: (d) => d.features.stop, reach: async (page) => { await page.route("**/api/donate/cancel", (route) => route.fulfill({ json: { ok: true } })); await open(page, "/podkrepa/sprete"); await email(page).fill("proba@example.invalid"); await send(page).click(); await expect(page.getByTestId("stop-sent")).toBeVisible(); } },
  // --- reading ---
  { id: "glossary-found", page: "rechnik", what: "a word being looked up", reach: async (page) => { await open(page, "/rechnik"); await page.locator('main [name="duma"]').fill("отмяна"); } },
  { id: "glossary-empty", page: "rechnik", what: "a word the dictionary does not have", reach: async (page) => { await open(page, "/rechnik"); await page.locator('main [name="duma"]').fill("ксилофон"); await expect(hooks.empty(page)).toBeVisible(); } },
  { id: "method-corrections", page: "metodologia", what: "the method with everything open", reach: async (page) => { await open(page, "/metodologia"); await page.locator("main details").evaluateAll((all) => all.forEach((d) => ((d as HTMLDetailsElement).open = true))); } },
  { id: "method-print", page: "metodologia", what: "the method on paper", print: true, reach: (page) => open(page, "/metodologia") },
  { id: "home-nojs", page: "", what: "the home page without JavaScript", nojs: true, reach: go("/") },
  // --- following ---
  { id: "act-follow", page: "akt/[slug]", what: "an act for a reader who may follow it", local: true, reach: async (page, d) => { await watching(page.context(), "00000000e1", []); await open(page, `/akt/${d.act.slug}`); await expect(page.getByTestId("follow")).toBeVisible(); } },
  { id: "provision-follow", page: "akt/[slug]/[...path]", what: "a provision that is followed", local: true, reach: async (page, d) => { await watching(page.context(), "00000000e2", [d.provision]); await open(page, provision(d)); await expect(page.getByTestId("follow")).toHaveAttribute("data-on", "true"); } },
  { id: "provision-follow-full", page: "akt/[slug]/[...path]", what: "a provision that no longer fits in the list", local: true, reach: async (page, d) => { await watching(page.context(), "00000000e3", []); await page.route("**/api/sledeni", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 409, json: { ok: false, reason: "limit" } }) : r.fallback())); await open(page, provision(d)); await page.getByTestId("follow").click(); await error(page); } },
  { id: "followed", page: "sledeni", what: "what is followed, and what changed in it", local: true, all: true, when: (d) => d.recent !== null, reach: async (page, d) => { await watching(page.context(), "00000000e4", [d.recent!, { act: d.recent!.act, slug: "" }, { act: d.largest, slug: "" }, { act: d.act.slug, slug: "" }, d.citing]); await open(page, "/sledeni"); await expect(page.getByTestId("results")).toBeVisible(); } },
  { id: "followed-broken", page: "sledeni", what: "references that stopped leading to what is followed", local: true, when: (d) => d.broken !== null, reach: async (page, d) => { await watching(page.context(), "00000000ed", [d.broken!]); await open(page, "/sledeni"); await expect(page.getByTestId("follow-broke").first()).toBeVisible(); } },
  { id: "followed-quiet", page: "sledeni", what: "nothing changed in what is followed", local: true, reach: async (page, d) => { await watching(page.context(), "00000000e5", [{ act: d.quiet!.act, slug: d.quiet!.slug }]); await open(page, "/sledeni"); await expect(hooks.empty(page)).toBeVisible(); }, when: (d) => d.quiet !== null },
  { id: "followed-empty", page: "sledeni", what: "nothing followed yet", local: true, reach: async (page) => { await watching(page.context(), "00000000e6", []); await open(page, "/sledeni"); await expect(hooks.empty(page)).toBeVisible(); } },
  { id: "followed-failed", page: "sledeni", what: "the list when the store is silent", local: true, reach: async (page) => { await page.context().addCookies([{ name: "e2e-fault", value: "1", url: BASE_URL }]); await open(page, "/sledeni"); await error(page); } },
  // --- the design system ---
  { id: "window", page: "dizain", what: "a window that asks", reach: async (page) => { await open(page, "/dizain"); await page.locator("#prozortsi button").nth(1).click(); await expect(hooks.dialog(page)).toBeVisible(); } },
  { id: "law-table", page: "dizain", what: "a table in the law's text", narrow: true, reach: lawTable },
  { id: "law-table-print", page: "dizain", what: "a table in the law's text", print: true, reach: lawTable },
  { id: "toast", page: "dizain", what: "a short message", reach: async (page) => { await open(page, "/dizain"); await page.locator("#prozortsi button").last().click(); await expect(page.locator(".k-toast")).toBeVisible(); } },
];
