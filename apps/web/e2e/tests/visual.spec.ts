// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { ROUTES } from "../routes.ts";
import { expect, hydrated, test } from "../fixtures.ts";

/**
 * Screenshots of every page, light and dark, desktop and phone (docs/TESTING.md „Pictures“). They
 * are always saved; they are compared only when e2e/baseline exists, which is recorded at the freeze.
 */
const E2E = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const RECORD = process.env.E2E_BASELINE === "record";
const COMPARE = RECORD || existsSync(path.join(E2E, "baseline"));

const SIZES = [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const;
const THEMES = ["light", "dark"] as const;
/** Pages longer than this are cut: Chromium draws no more than 16 384 px, and an act's text is far longer. */
const MAX_HEIGHT = 6000;

/** Regions that change between two runs on the same data. */
const moving = (page: Page) => [page.getByTestId("dynamic"), page.locator("video, iframe")];

for (const r of ROUTES) {
  for (const theme of THEMES) {
    for (const [size, viewport] of SIZES) {
      test(`visual/${r.id}-${theme}-${size}: looks as it did`, async ({ page, site }) => {
        test.skip(r.when?.(site) === false, "switched off here, or no example in the data");
        if (r.heavy) test.slow();
        await page.setViewportSize(viewport);
        await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
        await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
        await page.goto(r.path(site));
        await hydrated(page);
        await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
        await page.evaluate(() => document.fonts.ready);
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        const options = {
          animations: "disabled",
          caret: "hide",
          mask: moving(page),
          fullPage: true,
          ...(height > MAX_HEIGHT ? { clip: { x: 0, y: 0, width: viewport.width, height: MAX_HEIGHT } } : {}),
        } as const;
        const name = `${r.id}-${theme}-${size}.png`;
        await page.screenshot({ ...options, path: path.join(E2E, ".out/shots", name) });
        if (COMPARE) await expect(page).toHaveScreenshot(name, { ...options, maxDiffPixelRatio: 0.002 });
      });
    }
  }
}
