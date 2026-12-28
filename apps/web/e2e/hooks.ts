// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Locator, Page } from "@playwright/test";

/**
 * Where the tests find things. By role, URL and form field name; where that is not enough, by a
 * `data-testid` of e2e/TESTIDS.md. Each hook also names what the site had before the redesign, so
 * the suite passes on both; drop the second half once every page has the id.
 */
const id = (page: Page | Locator, name: string) => page.getByTestId(name);

/** Next's own route announcer has role=alert too; it is not an error. */
const ALERT = '[role="alert"]:not(#__next-route-announcer__)';

export const hooks = {
  main: (page: Page) => page.locator("main"),
  footer: (page: Page) => page.locator("body > footer, footer").last(),
  skip: (page: Page) => page.locator('a[href="#main"]').first(),

  /** The button in the bar that opens the search dialog. */
  searchOpen: (page: Page) => id(page, "search-open").or(page.locator('header a[href="/tarsene"][aria-haspopup="dialog"]')).first(),
  /** The avatar in the bar that opens the profile dialog. */
  accountOpen: (page: Page) => id(page, "account-open").or(page.locator('header button[aria-haspopup="dialog"]')).first(),
  /** „Меню“ on a phone. */
  menuOpen: (page: Page) => id(page, "menu-open").or(page.locator("header details > summary")).first(),
  /** The open modal dialog. */
  dialog: (page: Page) => page.locator('dialog[open], [role="dialog"][aria-modal="true"]').last(),

  /** The search form of the page (not the dialog's). */
  searchForm: (page: Page) => page.locator('main form[action="/tarsene"]').first(),
  checkForm: (page: Page) => page.locator('main form[action="/proveri"]').first(),
  filterForm: (page: Page, path: string) => page.locator(`main form[action="${path}"]`).first(),

  /** The rows of a list page. */
  results: (page: Page) => id(page, "results").or(page.locator("main")).first(),
  /** The text of the provision in force on the chosen day. */
  provisionText: (page: Page) => id(page, "provision-text").or(page.locator('main li[aria-current="true"]')).first(),
  /** What Lean proved and what it did not, beside a problem. */
  trust: (page: Page) => id(page, "trust-boundary").or(page.locator("section[aria-labelledby=ev-kernel]")).first(),
  /** How many problems the act has (every tier, each range once). */
  problemCount: (page: Page) => id(page, "problem-count").or(page.locator('main a[href="#findings"]')).first(),

  /** An error the reader is told about. */
  error: (scope: Page | Locator) => id(scope, "error-state").or(scope.locator(ALERT)).filter({ hasText: /\S/ }).first(),
  /** Something is on its way: a skeleton, a progress bar, a busy region. */
  pending: (scope: Page | Locator) => id(scope, "pending").or(scope.locator('[aria-busy="true"], [role="progressbar"]')).first(),
  /** Nothing to show, said in words, with a way on. */
  empty: (scope: Page | Locator) => id(scope, "empty-state").first(),
  /** A line that says the page shows something other than what the address asked for. */
  notice: (page: Page) => id(page, "notice").filter({ hasText: /\S/ }).first(),
  retry: (scope: Page | Locator) => id(scope, "retry").first(),
};

/** The distinct targets of links under `scope` whose path matches, in the order they appear. */
export async function linked(scope: Locator, path: RegExp): Promise<string[]> {
  const hrefs = await scope.locator("a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""));
  const out: string[] = [];
  for (const h of hrefs) {
    const m = path.exec(h);
    if (m && !out.includes(m[1]!)) out.push(m[1]!);
  }
  return out;
}

/** The act pages (not their sub-pages) and the problems linked from a list. */
export const ACT = /^\/akt\/([a-z0-9-]+)(?:[?#].*)?$/;
export const PROBLEM = /^\/nahodka\/([^/?#]+)(?:[?#].*)?$/;

/** A thousands separator (a space of any width) taken out: „62 545“ → „62545“. */
export const digits = (s: string) => s.replace(/(\d)[\s\u00a0\u202f](?=\d{3}(?!\d))/g, "$1");

/** Waits until React has taken over the page, so a key press or a click is not lost. */
export async function hydrated(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const el = document.querySelector("main a, main button, main form, header a, header button");
    // the bar says its shortcut once it listens for it (components/command-palette-button.tsx)
    const find = document.querySelector('[data-testid="search-open"]');
    return Boolean(el && Object.keys(el).some((k) => k.startsWith("__reactProps"))) && (!find || find.hasAttribute("aria-keyshortcuts"));
  });
}

/** Opens a page of the site and waits for it to be ready to use. */
export async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await hydrated(page);
}
