// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { eachSurface, expect, hydrated, test } from "../fixtures.ts";
import { ROUTES } from "../routes.ts";
import { PICTURES_AT, shiftClock } from "../scripts/clock.ts";
import { SURFACES } from "../surfaces.ts";

/**
 * The site as it was accepted (docs/TESTING.md „The freeze“) against e2e/baseline: every page of routes.ts,
 * light and dark, desktop and phone; every state of surfaces.ts on a light desktop and a dark phone, for all
 * four were 71 MB of pictures; a page only a signed-in reader has (`all`) in all four. The data and the clock are the pictures' own (scripts/pictures-data.sh, scripts/clock.ts), so only a change of the site moves one.
 */
const RECORD = process.env.E2E_BASELINE === "record";
/** Names of what was photographed: a recording deletes the pictures of what is no longer there. */
const NAMES = path.join(path.dirname(fileURLToPath(import.meta.url)), "../.out/names");

const THEMES = ["light", "dark"] as const;
const DESKTOP = { viewport: { width: 1440, height: 900 } };
/** One pixel per point: twice as many would be four times the pictures. */
const phone = (width: number, height: number) => ({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
const SIZES = [["desktop", DESKTOP], ["phone", phone(390, 844)]] as const;
type Theme = (typeof THEMES)[number];
/** Pages longer than this are cut: below it an act or a list is more of the same, and git keeps every picture. */
const MAX_HEIGHT = 3000;

async function look(page: Page, theme: Theme) {
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await page.addInitScript(shiftClock, PICTURES_AT);
  // „Опитайте отново след 30 секунди“ counts the seconds down (components/ui/error-state.tsx): here it stands still
  await page.addInitScript(() => {
    const real = window.setInterval.bind(window);
    window.setInterval = ((run: () => void, ms?: number, ...rest: unknown[]) => (ms === 1000 ? 0 : real(run, ms, ...rest))) as typeof window.setInterval;
    // „Още малко…“ after five seconds of waiting, a message that goes away: whether a picture has them must not
    // depend on how busy the machine is. Five seconds never pass, and `compare` stops what else waits.
    const later = window.setTimeout.bind(window);
    const waiting = new Set<number>();
    window.setTimeout = ((run: () => void, ms?: number, ...rest: unknown[]) => {
      if (ms === 5000) return 0;
      const id = later(run, ms, ...rest);
      if ((ms ?? 0) >= 1000) waiting.add(id);
      return id;
    }) as typeof window.setTimeout;
    (window as unknown as { still: () => void }).still = () => waiting.forEach((id) => clearTimeout(id));
  });
  await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
}

async function compare(page: Page, name: string) {
  if (RECORD) {
    mkdirSync(NAMES, { recursive: true });
    writeFileSync(path.join(NAMES, name), "");
  }
  await page.evaluate(() => (window as unknown as { still?: () => void }).still?.());
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // A long picture of a scrolled page has the header across its middle. What is open may close on a scroll: left as it is.
  await page.evaluate(() => {
    if (!document.querySelector("dialog[open], :popover-open, [role=dialog], [role=tooltip], [role=listbox], [role=menu]")) window.scrollTo(0, 0);
  });
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  const { width } = page.viewportSize()!;
  await expect(page).toHaveScreenshot(`${name}.png`, {
    animations: "disabled",
    caret: "hide",
    // the code of an error is made of the built files' names, that of a statement to sign is drawn by lot
    mask: [page.locator("video, iframe"), page.getByText(/^Код на грешката:/), page.getByText(/файла до .*Код: /)],
    fullPage: true,
    ...(height > MAX_HEIGHT ? { clip: { x: 0, y: 0, width, height: MAX_HEIGHT } } : {}),
    // One letter more is about sixty. The same runner and browser draw the same page to the pixel; the
    // threshold is for the palette the recorded picture is saved with (scripts/pictures-small.py).
    maxDiffPixels: 40,
    threshold: 0.06,
    timeout: 20_000,
  });
}

for (const [size, device] of SIZES)
  test.describe(() => {
    test.use(device);
    for (const r of ROUTES)
      for (const theme of THEMES)
        test(`visual/${r.id}-${theme}-${size}: looks as it did`, async ({ page, site }) => {
          test.skip(r.when?.(site) === false, "switched off here, or no example in the data");
          test.slow();
          await look(page, theme);
          await page.goto(r.path(site));
          await hydrated(page);
          await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
          await compare(page, `${r.id}-${theme}-${size}`);
        });
  });

const LOOKS = [
  ["light", ...SIZES[0]],
  ["dark", ...SIZES[1]],
  // the other two, for what is a page of its own (`all`)
  ["dark", ...SIZES[0]],
  ["light", ...SIZES[1]],
  ["dark", "narrow", phone(320, 568)],
  // as printed; on a dark screen, for paper must be white all the same
  ["dark", "paper", { viewport: { width: 680, height: 960 } }],
] as const;
for (const [theme, size, device] of LOOKS)
  test.describe(() => {
    test.use(device);
    eachSurface(
      (s) => `visual/state-${s.id}-${theme}-${size}: looks as it did`,
      async ({ page, site }, s) => {
        await look(page, theme);
        await s.reach(page, site);
        if (s.print) await page.emulateMedia({ media: "print", colorScheme: theme });
        await compare(page, `state-${s.id}-${theme}-${size}`);
      },
      SURFACES.filter((s) => (theme === "light") === (size === "desktop") || size === "narrow" || size === "paper" || s.all).filter((s) => (s.print ? size === "paper" : size === "desktop" ? !s.phone : size === "narrow" ? s.narrow : size === "phone")),
    );
  });
