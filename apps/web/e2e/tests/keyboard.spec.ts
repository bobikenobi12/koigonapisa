// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Locator, Page } from "@playwright/test";
import { LOCAL } from "../env.ts";
import { WORDS, citation } from "../routes.ts";
import { expect, hydrated, open, test } from "../fixtures.ts";
import { hooks } from "../hooks.ts";
import { signIn } from "../people.ts";

test("keyboard/skip-link: the first Tab offers to skip to the content", async ({ page }) => {
  await open(page, "/aktove");
  await page.keyboard.press("Tab");
  await expect(hooks.skip(page)).toBeFocused();
  await expect(hooks.skip(page)).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();
});

/**
 * Compares how the focused element (and the box around it) looks with and without focus. Any
 * difference will do: an outline, a ring, a border, a background, the colour of a drawn shape.
 */
const focusShows = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    // the browser draws the focus inside its own player and frames
    if (!el || el === document.body || el.matches("video, audio, iframe")) return null;
    const look = () => {
      // under reduced motion a transition lasts 0.01 ms, yet a colour read at once is still the old one
      for (const t of document.getAnimations()) if (t instanceof CSSTransition) t.finish();
      const out: string[] = [];
      // a link inside a drawing has no box: its shape changes colour
      if (el instanceof SVGElement) {
        for (const c of Array.from(el.children)) {
          const s = getComputedStyle(c);
          out.push([s.fill, s.stroke, s.strokeWidth].join("/"));
        }
      }
      let n: Element | null = el;
      for (let i = 0; n && i < 3; i++, n = n.parentElement) {
        for (const c of [n, ...(i ? Array.from(n.children) : [])]) {
          const s = getComputedStyle(c);
          const outline = s.outlineStyle === "none" || s.outlineWidth === "0px" ? "none" : `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`;
          out.push([outline, s.boxShadow, s.borderColor, s.backgroundColor, s.textDecorationLine, s.clip, s.opacity].join("/"));
        }
      }
      return out.join("|");
    };
    const on = look();
    el.blur();
    const off = look();
    el.focus({ focusVisible: true } as FocusOptions);
    const name = `${el.tagName.toLowerCase()} „${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40)}“`;
    return { shows: on !== off, name };
  });

for (const [id, path] of [["home", "/"], ["acts", "/aktove"], ["check", "/proveri"], ["search", "/tarsene?q=данък"]] as const) {
  test(`keyboard/focus-${id}: whatever Tab reaches shows that it has the focus`, async ({ page }) => {
    await open(page, path);
    const hidden: string[] = [];
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Tab");
      const f = await focusShows(page);
      if (f && !f.shows) hidden.push(f.name);
    }
    expect(hidden).toEqual([]);
  });
}

async function modal(page: Page, opener: Locator, openIt: () => Promise<void>) {
  await openIt();
  const dialog = hooks.dialog(page);
  await expect(dialog).toBeVisible();
  // named for a screen reader
  const name = await dialog.evaluate((d) => d.getAttribute("aria-label") || document.getElementById(d.getAttribute("aria-labelledby") ?? "")?.textContent || "");
  expect(name.trim()).not.toBe("");
  await expect.poll(() => dialog.evaluate((d) => d.contains(document.activeElement)), { message: "focus moves into the dialog" }).toBe(true);
  for (const key of ["Tab", "Shift+Tab"]) {
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press(key);
      // a native dialog lets the focus rest on the browser itself, never on the page behind
      const inside = await dialog.evaluate((d) => document.activeElement === document.body || document.activeElement === null || d.contains(document.activeElement));
      expect(inside, `${key} ${i + 1} stays in the dialog`).toBe(true);
    }
  }
  await dialog.locator("button, input, a").first().focus();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(opener, "focus returns to the opener").toBeFocused();
}

test("keyboard/search-dialog: opens with the shortcut, keeps the focus, closes with Esc", async ({ page }) => {
  await open(page, "/aktove");
  await modal(page, hooks.searchOpen(page), () => page.keyboard.press("Control+k"));
});

test("keyboard/search-slash: „/“ opens the search, but not while typing", async ({ page }) => {
  await open(page, "/proveri");
  await hooks.checkForm(page).locator("[name=q]").focus();
  await page.keyboard.press("/");
  await expect(hooks.dialog(page)).toHaveCount(0);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.keyboard.press("/");
  await expect(hooks.dialog(page)).toBeVisible();
});

test("keyboard/account-dialog: opens with Enter, keeps the focus, closes with Esc", async ({ page }) => {
  await open(page, "/aktove");
  const opener = hooks.accountOpen(page);
  await modal(page, opener, async () => {
    await opener.focus();
    await page.keyboard.press("Enter");
  });
});

test("keyboard/account-hash: #profil opens the profile on any page", async ({ page }) => {
  await open(page, "/metodologia#profil");
  await expect(hooks.dialog(page)).toBeVisible();
});

test("keyboard/menu: the phone menu opens, closes with Esc and gives the focus back", async ({ page, isMobile }) => {
  test.skip(!isMobile, "the bar has the places on a desktop");
  await open(page, "/");
  const menu = hooks.menuOpen(page);
  await menu.focus();
  await page.keyboard.press("Enter");
  const place = page.locator('header a[href="/komisii"]:visible, dialog[open] a[href="/komisii"], [role="dialog"] a[href="/komisii"]').first();
  await expect(place).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(place).toBeHidden();
  await expect(menu).toBeFocused();
  await page.keyboard.press("Enter");
  await place.click();
  await expect(page).toHaveURL(/\/komisii$/);
  await expect(place).toBeHidden();
});

test("keyboard/suggestions-slow: an arrow chooses a row also while the answer is on its way", async ({ page, site }) => {
  await page.route("**/api/v1/search?*", async (route) => {
    await new Promise((r) => setTimeout(r, 1200));
    await route.continue().catch(() => {});
  });
  await open(page, "/");
  const input = hooks.searchForm(page).locator("[name=q]");
  await input.fill(citation(site));
  await expect(page.getByRole("option").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("option")).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("option", { selected: true })).toHaveCount(1);
  await expect(input).toHaveAttribute("aria-activedescendant", /.+/);
  // the answer comes in around it
  await expect(page.getByRole("option").nth(1)).toBeVisible();
  await expect(page.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
});

test("keyboard/suggestions: arrows choose, Esc closes, Enter opens", async ({ page, site }) => {
  await open(page, "/");
  const input = hooks.searchForm(page).locator("[name=q]");
  await input.fill(citation(site));
  await expect(page.getByRole("option").first()).toBeVisible();
  await expect(input).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("option")).toHaveCount(0);
  await expect(input).toHaveValue(citation(site));
  // to the first option from wherever the field starts, then open it
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("option").first()).toBeVisible();
  const active = await input.getAttribute("aria-activedescendant");
  expect(active, "the active option is named").toBeTruthy();
  await expect(page.locator(`[id="${active}"]`)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).not.toHaveURL(/\/$/);
});

/** Presses Tab until the focus is on something that matches; the page scrolls and the bar never hides it. */
async function tabTo(page: Page, selector: string, max = 160): Promise<void> {
  for (let i = 0; i < max; i++) {
    const at = await page.evaluate((s) => {
      const e = document.activeElement;
      if (!e?.matches(s)) return null;
      const r = e.getBoundingClientRect();
      const top = document.elementFromPoint(Math.min(r.left + r.width / 2, innerWidth - 1), r.top + Math.min(r.height / 2, 20));
      return { seen: r.top >= 0 && r.top < innerHeight && Boolean(top && (e.contains(top) || top.contains(e))) };
    }, selector);
    if (at) {
      expect(at.seen, `${selector} has the focus and can be seen`).toBe(true);
      return;
    }
    await page.keyboard.press("Tab");
  }
  throw new Error(`Tab does not reach ${selector} in ${max} presses`);
}

test("keyboard/walk: from the search to a lawyer's answer without a mouse", async ({ page, context, site }) => {
  test.skip(!LOCAL, "signs a lawyer in");
  test.slow();
  const id = "00000000e9";
  await signIn(context, id);
  let sent = 0;
  await page.route("**/api/lawyer/answer", (r) => (sent++, r.fulfill({ json: { status: "filed", id: `L-${id}` } })));

  await open(page, "/");
  await tabTo(page, 'main input[name="q"]');
  await page.keyboard.type(WORDS);
  await expect(page.getByRole("option").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/tarsene\?/);
  await hydrated(page);
  await tabTo(page, 'main a[href^="/akt/"]');
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/akt\//);

  await open(page, `/akt/${site.citing.act}/${site.citing.slug}`);
  await tabTo(page, '[data-testid="provision-text"] a.k-cite:not([data-tone="live"]):not([data-tone="none"])');
  await page.keyboard.press("Enter");
  await expect(page.locator('dialog.k-insp a[href^="/nahodka/"]').first()).toBeVisible();
  await tabTo(page, 'dialog.k-insp a[href^="/nahodka/"]', 20);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/nahodka\//);
  await hydrated(page);
  await tabTo(page, 'main a[href^="/za-yuristi/proverka/"]');
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/za-yuristi\/proverka\//);
  await expect(page.locator("#verdict-confirm")).toBeVisible();
  await page.waitForTimeout(700);
  await tabTo(page, "#verdict-confirm");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("outbox")).toBeVisible();
  // the answer waits a moment for „undo“, then goes
  await expect.poll(() => sent, { timeout: 30_000 }).toBeGreaterThan(0);
});
