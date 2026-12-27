// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Locator, Page } from "@playwright/test";
import bg from "../messages/bg.json" with { type: "json" };
import { open } from "./fixtures.ts";
import { hooks } from "./hooks.ts";
import { READER, STRANGER, account, action, api, type Match } from "./mocks.ts";
import { WORDS, citation } from "./routes.ts";
import type { SiteData } from "./site-data.ts";

/**
 * Every place where the browser asks the server for something after the page has loaded. states.spec.ts
 * puts each through the same faults: a 500, a 429, no network, a slow answer, a second click.
 */
export interface Widget {
  id: string;
  what: string;
  /** The request it makes. */
  match: Match;
  /** Up to the moment before the request: nothing is broken yet. */
  start: (page: Page, d: SiteData) => Promise<void>;
  /** Makes the request. */
  act: (page: Page, d: SiteData) => Promise<void>;
  /** The button `act` presses, when it is one. */
  button?: (page: Page) => Locator;
  /** Where the answer, the error and the wait are shown. */
  scope: (page: Page) => Locator | Page;
  /** Shown once the answer is in. */
  done?: (page: Page) => Locator;
  /** A made-up good answer, where a real one would write something or needs an account. */
  answer?: unknown;
  /** Handled by a server action: a 429 is not one of its answers. */
  serverAction?: boolean;
  /** Only against the runner's own site: the good answer really runs. */
  local?: boolean;
  when?: (d: SiteData) => boolean;
}

export const decreeText = (d: SiteData) =>
  `На ${d.provision.then.day.split("-").reverse().join(".")} г. лицето е нарушило ${d.provision.label} от ${d.provision.short}, поради което се налага глоба.`;

const main = (page: Page) => hooks.main(page);
const provisionLink = (page: Page) => page.locator('main a[href^="/akt/"][href*="/chl-"], main a[href^="/akt/"][href*="/par-"]').first();
const submitOf = (field: string) => (page: Page) => page.locator(`main form:has([name="${field}"]) button[type="submit"]`).first();
const signOut = (page: Page) => hooks.dialog(page).getByTestId("sign-out").or(hooks.dialog(page).getByRole("button", { name: bg.account.signOut, exact: true })).first();
const signIn = (page: Page) => hooks.dialog(page).getByTestId("passkey-login").or(hooks.dialog(page).getByRole("button", { name: bg.account.login, exact: true })).first();

async function openAccount(page: Page, view: unknown) {
  await account(page, view);
  await open(page, "/aktove");
  await hooks.accountOpen(page).click();
}

export async function fillVerdict(page: Page, d: SiteData) {
  await open(page, `/za-yuristi/proverka/${d.probable[0]!.id}`);
  await page.locator('main [name="verdict"]').first().check({ force: true });
  await page.locator('main [name="name"]').fill("Анна Иванова");
  await page.locator('main [name="route"]').selectOption("advocate");
  await page.locator('main [name="number"]').fill("1100012345");
  await page.locator('main [name="consent"]').check({ force: true });
}

async function fillReview(page: Page, d: SiteData) {
  await open(page, `/pregled?target=${encodeURIComponent(d.probable[0]!.id)}`);
  for (const name of ["reading", "facts", "verdict"]) await page.locator(`main [name="${name}"]`).first().check({ force: true });
  await page.locator('main [name="reasoning"]').fill("Проверих текста в Държавен вестник и препратката е прочетена вярно.");
  await page.locator('main [name="role"]').selectOption({ index: 1 });
}

const DECREE = 'main [name="text"]';

export const WIDGETS: Widget[] = [
  {
    id: "search-home",
    what: "the search on the home page, as you type",
    match: api("/api/v1/search"),
    start: (page) => open(page, "/"),
    act: async (page) => {
      const field = hooks.searchForm(page).locator("[name=q]");
      await field.fill("");
      await field.fill(WORDS);
    },
    scope: main,
    done: (page) => page.getByRole("option").nth(1),
  },
  {
    id: "search-dialog",
    what: "the search dialog, as you type",
    match: api("/api/v1/search"),
    start: async (page) => {
      await open(page, "/aktove");
      await hooks.searchOpen(page).click();
    },
    act: async (page) => {
      const field = hooks.dialog(page).getByRole("combobox");
      await field.fill("");
      await field.fill(WORDS);
    },
    scope: (page) => hooks.dialog(page),
    done: (page) => hooks.dialog(page).getByRole("option").nth(1),
  },
  {
    id: "check",
    what: "the citation check",
    match: api("/api/v1/check"),
    start: (page) => open(page, "/proveri"),
    act: async (page, d) => {
      await hooks.checkForm(page).locator("[name=q]").fill(citation(d));
      await hooks.checkForm(page).locator('button[type="submit"]').click();
    },
    button: (page) => hooks.checkForm(page).locator('button[type="submit"]'),
    scope: main,
    done: provisionLink,
  },
  {
    id: "decree",
    what: "the penalty decree check",
    match: api("/api/v1/check-decree", "POST"),
    start: async (page, d) => {
      await open(page, "/proveri/np");
      await page.locator(DECREE).fill(decreeText(d));
    },
    act: (page) => submitOf("text")(page).click(),
    button: submitOf("text"),
    scope: main,
    done: provisionLink,
  },
  {
    id: "decree-report",
    what: "the printable report of a decree check",
    match: api("/api/v1/check-decree", "POST"),
    start: async (page, d) => {
      await open(page, "/proveri/np");
      await page.locator(DECREE).fill(decreeText(d));
      await submitOf("text")(page).click();
      await page.locator('main a[href*="/proveri/np/doklad#"]').first().waitFor();
    },
    act: async (page) => {
      // the check is in the address; a full load, as from a saved link
      const href = page.locator('main a[href*="/proveri/np/doklad#"]').first();
      const to = (await href.count()) ? (await href.getAttribute("href"))! : page.url();
      if (to === page.url()) await page.reload();
      else await page.goto(to);
    },
    scope: main,
    done: (page) => page.locator('main a[href*="/proveri/np#"]').first(),
  },
  {
    id: "inspect",
    what: "the panel for a citation in the text of a provision",
    match: api("/api/inspect"),
    start: (page, d) => open(page, `/akt/${d.citing.act}/${d.citing.slug}`),
    act: async (page) => {
      if (await page.locator("dialog.k-insp[open]").count()) await page.keyboard.press("Escape");
      await page.locator('[data-testid="provision-text"] a[data-inspect]').first().click();
    },
    scope: (page) => page.locator("dialog.k-insp"),
    done: (page) => page.locator('dialog.k-insp a[href^="/akt/"], dialog.k-insp a[href^="/nahodka/"]').first(),
  },
  {
    id: "compare-versions",
    what: "comparing two texts of a provision",
    match: api("/api/versii"),
    start: (page, d) => open(page, `/akt/${d.versions!.act}/${d.versions!.slug}`),
    act: (page) => page.locator('[data-testid="compare"] button[type="submit"]').click(),
    button: (page) => page.locator('[data-testid="compare"] button[type="submit"]'),
    scope: (page) => page.getByTestId("compare"),
    done: (page) => page.getByTestId("compare-answer"),
    when: (d) => d.versions !== null,
  },
  {
    id: "account",
    what: "the profile dialog, finding out who is signed in",
    match: api("/api/account", "GET"),
    start: async () => {},
    act: async (page) => {
      await open(page, "/aktove");
      await hooks.accountOpen(page).click();
    },
    scope: (page) => hooks.dialog(page),
    done: signIn,
    answer: STRANGER,
  },
  {
    id: "account-sign-in",
    what: "signing in with a passkey",
    match: api("/api/account/passkey", "POST"),
    start: (page) => openAccount(page, STRANGER),
    act: (page) => signIn(page).click(),
    button: signIn,
    scope: (page) => hooks.dialog(page),
    answer: { ok: false, reason: "expired" },
  },
  {
    id: "account-sign-out",
    what: "signing out",
    match: api("/api/account", "POST"),
    start: (page) => openAccount(page, READER),
    act: (page) => signOut(page).click(),
    button: signOut,
    scope: (page) => hooks.dialog(page),
    done: signIn,
    answer: { ok: true, view: STRANGER },
  },
  {
    id: "donate",
    what: "the donation form",
    match: api("/api/donate/intent", "POST"),
    start: async (page) => {
      await open(page, "/podkrepa");
      await page.locator('main [name="email"]').fill("proba@example.invalid");
    },
    act: (page) => submitOf("email")(page).click(),
    button: submitOf("email"),
    scope: main,
    done: (page) => page.locator('main [role="status"]').filter({ hasText: /\S/ }).first(),
    answer: { clientSecret: "e2e_secret" },
    when: (d) => d.features.support,
  },
  {
    id: "donate-stop",
    what: "asking for the link that stops a monthly donation",
    match: api("/api/donate/cancel", "POST"),
    start: async (page) => {
      await open(page, "/podkrepa/sprete");
      await page.locator('main [name="email"]').fill("proba@example.invalid");
    },
    act: (page) => submitOf("email")(page).click(),
    button: submitOf("email"),
    scope: main,
    done: (page) => page.locator('main [role="status"]').filter({ hasText: /\S/ }).first(),
    answer: { ok: true },
    when: (d) => d.features.stop,
  },
  {
    id: "lawyer",
    what: "a lawyer's answer about a problem",
    match: action,
    start: fillVerdict,
    act: (page) => submitOf("verdict")(page).click(),
    button: submitOf("verdict"),
    scope: (page) => page,
    done: (page) => page.locator('main input[type="file"], main [role="status"]').first(),
    serverAction: true,
    local: true,
  },
  {
    id: "review",
    what: "the public review of a problem",
    match: action,
    start: fillReview,
    act: (page) => submitOf("verdict")(page).click(),
    button: submitOf("verdict"),
    scope: (page) => page,
    serverAction: true,
    local: true,
  },
];
