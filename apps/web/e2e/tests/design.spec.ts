// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Page } from "@playwright/test";
import { eachSurface, expect, hydrated, test } from "../fixtures.ts";
import { lint, tooWide } from "../lint.ts";
import { ROUTES } from "../routes.ts";

/**
 * What docs/DESIGN.md asks of every page and state and a machine can see: one h1, no class without a
 * rule, no tiny text, 44 px to press on a phone, no sideways scroll at any width or with the text twice
 * as large, nothing that jumps while it loads.
 */
async function made(page: Page, phone: boolean): Promise<string[]> {
  const out = await lint(page, { phone });
  const height = page.viewportSize()!.height;
  for (const width of phone ? [320] : [1024, 768, 720]) {
    await page.setViewportSize({ width, height });
    out.push(...(await tooWide(page, width)));
  }
  if (!phone) {
    await page.setViewportSize({ width: 1440, height });
    // the browser's own setting, which rem and the breakpoints follow
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
    out.push(...(await tooWide(page, 1440)).map((s) => `text at 200 %: ${s}`));
  }
  return out;
}

/** The layout shift so far, and what moved. */
const watchShift = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as { shift: { sum: number; what: string[] } };
    w.shift = { sum: 0, what: [] };
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean; sources?: { node?: Node }[] }[]) {
        if (e.hadRecentInput) continue;
        w.shift.sum += e.value;
        for (const s of e.sources ?? []) if (s.node instanceof Element) w.shift.what.push(`${s.node.tagName.toLowerCase()}.${String(s.node.className).slice(0, 40)}`);
      }
    }).observe({ type: "layout-shift", buffered: true });
  });

for (const r of ROUTES) {
  test(`design/${r.id}: made as the design system says`, async ({ page, site, isMobile }) => {
    test.skip(r.when?.(site) === false, "switched off here, or no example in the data");
    test.setTimeout(r.heavy ? 180_000 : 90_000);
    await watchShift(page);
    await page.goto(r.path(site));
    await hydrated(page);
    await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
    const shift = await page.evaluate(() => (window as unknown as { shift: { sum: number; what: string[] } }).shift);
    const jumps = shift.sum > 0.02 ? [`moved while loading ${shift.sum.toFixed(3)}: ${[...new Set(shift.what)].slice(0, 5).join(", ")}`] : [];
    expect([...jumps, ...(await made(page, isMobile))]).toEqual([]);
  });
}

eachSurface(
  (s) => `design/state-${s.id}: made as the design system says`,
  async ({ page, site }, s) => {
    const phone = Boolean(test.info().project.use.isMobile);
    test.skip(Boolean(s.phone) && !phone, "only on a phone");
    test.skip(Boolean(s.print), "paper: the pictures and ui/print");
    await s.reach(page, site);
    expect(await made(page, phone)).toEqual([]);
  },
);
