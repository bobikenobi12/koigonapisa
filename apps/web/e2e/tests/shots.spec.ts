// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { ROUTES } from "../routes.ts";
import { eachSurface, hydrated, test } from "../fixtures.ts";
import type { SiteData } from "../site-data.ts";
import { SURFACES } from "../surfaces.ts";

/**
 * Pictures to look at while a page is being built (.github/workflows/preview.yml): JPEG, 1440 px light and
 * 390 px dark, the whole page. E2E_SHOTS says of what: ids of routes.ts and surfaces.ts and addresses, by
 * spaces, nothing for everything; `swap` turns the themes round, `press` also takes the pictures of
 * public/press (alone, or with `swap` beside everything). Nothing is compared: that is visual.spec.ts.
 */
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), "../.out/shots");
const MAX_HEIGHT = 8000;

const words = (process.env.E2E_SHOTS ?? "").split(/\s+/).filter(Boolean);
const swap = words.includes("swap");
const press = words.includes("press");
const asked = words.filter((w) => w !== "swap" && w !== "press");
const all = !asked.length && (!press || swap);
const LOOKS = [
  ["1440", { width: 1440, height: 900 }, swap ? "dark" : "light"],
  ["390", { width: 390, height: 844 }, swap ? "light" : "dark"],
] as const;
const NARROW = ["320", { width: 320, height: 568 }, swap ? "light" : "dark"] as const;
const unknown = asked.filter((a) => !a.startsWith("/") && !ROUTES.some((r) => r.id === a) && !SURFACES.some((s) => s.id === a));
/** „/komisii?str=2“ → „komisii-str-2“ */
const nameOf = (address: string) => encodeURI(address).replace(/%[\dA-F]{2}/g, "").replace(/[^a-z\d]+/gi, "-").replace(/^-|-$/g, "").slice(0, 80) || "home";

const pages: Pick<(typeof ROUTES)[number], "id" | "path" | "when">[] = [
  ...ROUTES.filter((r) => all || asked.includes(r.id)),
  ...asked.filter((a) => a.startsWith("/")).map((a) => ({ id: nameOf(a), path: () => a })),
];

async function look(page: Page, viewport: { width: number; height: number }, theme: "light" | "dark") {
  await page.setViewportSize(viewport);
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
}

async function photograph(page: Page, name: string, wait = true) {
  if (wait) await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const { width, height } = await page.evaluate(() => ({ width: window.innerWidth, height: document.documentElement.scrollHeight }));
  const clip = height > MAX_HEIGHT ? { clip: { x: 0, y: 0, width, height: MAX_HEIGHT } } : {};
  await page.screenshot({ type: "jpeg", quality: 72, animations: "disabled", caret: "hide", fullPage: true, ...clip, path: path.join(OUT, `${name}.jpg`) });
}

test("shots/known: every page asked for is in the manifest", () => {
  if (unknown.length) throw new Error(`no such id in e2e/routes.ts or e2e/surfaces.ts: ${unknown.join(", ")}`);
});

for (const p of pages)
  for (const [size, viewport, theme] of LOOKS)
    test(`shots/${p.id}-${theme}-${size}: photograph`, async ({ page, site }) => {
      test.skip(p.when?.(site) === false, "switched off here, or no example in the data");
      test.slow();
      await look(page, viewport, theme);
      const res = await page.goto(p.path(site));
      // an address may be a picture itself (/opengraph-image): there is no page to wait for
      if (res?.headers()["content-type"]?.includes("text/html")) await hydrated(page);
      await photograph(page, `${size}-${p.id}`);
    });

for (const [size, viewport, theme] of [...LOOKS, NARROW])
  eachSurface(
    (s) => `shots/state-${s.id}-${theme}-${size}: photograph`,
    async ({ page, site }, s) => {
      test.skip(Boolean(s.phone) && size === "1440", "only on a phone");
      await look(page, s.print && size === "1440" ? { width: 680, height: 960 } : viewport, theme);
      await s.reach(page, site);
      if (s.print) await page.emulateMedia({ media: "print", colorScheme: theme });
      // a page that waits is photographed waiting
      await photograph(page, `${size}-state-${s.id}`, false);
    },
    SURFACES.filter((s) => (all || asked.includes(s.id)) && (size !== "320" || s.narrow)),
  );

/** The pictures za-proekta offers to the press: the first screen as a reader has it, twice as sharp. */
const PRESS: [string, (d: SiteData) => string][] = [
  ["home", () => "/"],
  ["act", (d) => `/akt/${d.act.slug}`],
  ["ranking", () => "/aktove"],
  ["reader", (d) => `/akt/${d.citing.act}/${d.citing.slug}`],
  ["decree-check", () => "/proveri/np"],
];
if (press)
  for (const [size, viewport] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const)
    test.describe(`press ${size}`, () => {
      test.use({ deviceScaleFactor: 2, viewport });
      for (const [name, at] of PRESS)
        test(`shots/press-${name}-${size}: photograph`, async ({ page, site }) => {
          await page.goto(at(site));
          await hydrated(page);
          await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
          await page.evaluate(() => document.fonts.ready.then(() => undefined));
          await page.screenshot({ animations: "disabled", caret: "hide", path: path.join(OUT, `koigonapisa-${name}-${size}.png`) });
        });
    });
