// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import path from "node:path";
import { fileURLToPath } from "node:url";
import { ROUTES } from "../routes.ts";
import { hydrated, test } from "../fixtures.ts";

/**
 * Pictures to look at while a page is being built (.github/workflows/preview.yml): JPEG, light and dark,
 * 1440 and 390 px, the whole page and its first screen. E2E_SHOTS says of what: route ids and addresses
 * by spaces, nothing for every page. Nothing is clicked and nothing compared: that is visual.spec.ts.
 */
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../.out/shots");
const SIZES = [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }], ["320", { width: 320, height: 700 }]] as const;
const MAX_HEIGHT = 8000;

const asked = (process.env.E2E_SHOTS ?? "").split(/\s+/).filter(Boolean);
const unknown = asked.filter((a) => !a.startsWith("/") && !ROUTES.some((r) => r.id === a));
/** „/komisii?str=2“ → „komisii-str-2“ */
const nameOf = (address: string) => address.replace(/[^\p{L}\d]+/gu, "-").replace(/^-|-$/g, "").slice(0, 80) || "home";

const pages: { id: string; path: (typeof ROUTES)[number]["path"]; when?: (typeof ROUTES)[number]["when"] }[] = [
  ...ROUTES.filter((r) => !asked.length || asked.includes(r.id)),
  ...asked.filter((a) => a.startsWith("/")).map((a) => ({ id: nameOf(a), path: () => a })),
];

test("shots/known: every page asked for is in the manifest", () => {
  if (unknown.length) throw new Error(`no such route id in e2e/routes.ts: ${unknown.join(", ")}`);
});

for (const p of pages)
  for (const theme of ["light", "dark"] as const)
    for (const [size, viewport] of SIZES)
      test(`shots/${p.id}-${theme}-${size}: photograph`, async ({ page, site }) => {
        test.skip(p.when?.(site) === false, "switched off here, or no example in the data");
        test.slow();
        await page.setViewportSize(viewport);
        await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
        await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
        const res = await page.goto(p.path(site));
        // an address may be a picture itself (/opengraph-image): there is no page to wait for
        if (res?.headers()["content-type"]?.includes("text/html")) await hydrated(page);
        await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const jpeg = { type: "jpeg", quality: 72, animations: "disabled", caret: "hide" } as const;
        await page.screenshot({ ...jpeg, path: path.join(OUT, `${p.id}-${theme}-${size}-top.jpg`) });
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        const clip = height > MAX_HEIGHT ? { clip: { x: 0, y: 0, width: viewport.width, height: MAX_HEIGHT } } : {};
        await page.screenshot({ ...jpeg, fullPage: true, ...clip, path: path.join(OUT, `${p.id}-${theme}-${size}.jpg`) });
      });
