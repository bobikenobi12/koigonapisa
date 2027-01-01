// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** What axe finds, one line each: WCAG 2.2 AA of any weight, and its good practice (headings, landmarks). */
export async function violations(page: Page, only?: string[]): Promise<string[]> {
  // what is not drawn yet (content-visibility) has the place of an estimate, and lies over what follows it: read the page drawn
  await page.evaluate(() => {
    if (document.getElementById("all-drawn")) return;
    const all = document.createElement("style");
    all.id = "all-drawn";
    all.textContent = "* { content-visibility: visible !important; }";
    document.head.append(all);
    return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  const axe = new AxeBuilder({ page });
  const { violations: found } = await (only ? axe.withRules(only) : axe.withTags([...WCAG, "best-practice"])).analyze();
  return found.map((v) => `${v.id} (${v.impact}, ${v.nodes.length}): ${v.nodes.slice(0, 3).map((n) => `${n.target.join(" ")} – ${n.failureSummary?.split("\n")[1]?.trim() ?? ""}`).join(" | ")}`);
}

/** The same page in the dark theme: only its colours differ. */
export async function darkViolations(page: Page): Promise<string[]> {
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.evaluate(() => {
    document.documentElement.dataset.theme = "dark";
    // Chromium leaves the old colours on what it has not drawn yet (content-visibility)
    const all = document.createElement("style");
    all.textContent = "* { content-visibility: visible !important; transition: none !important; }";
    document.head.append(all);
    return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  return (await violations(page, ["color-contrast", "link-in-text-block"])).map((v) => `dark: ${v}`);
}
