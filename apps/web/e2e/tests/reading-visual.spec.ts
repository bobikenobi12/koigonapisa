// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { LOCAL } from "../env.ts";
import { expect, open, test } from "../fixtures.ts";
import { hooks } from "../hooks.ts";
import { stopToken, stubStripe, type StripeAnswers } from "../mocks.ts";

/** Pictures of the states that visual.spec.ts, which only opens addresses, cannot reach. Saved, not compared. */
const SHOTS = path.join(path.dirname(fileURLToPath(import.meta.url)), "../.out/shots");
const email = (page: Page) => page.locator('main [name="email"]');
const send = (page: Page) => page.locator('main form:has([name="email"]) button[type="submit"]').first();

async function donate(page: Page, answers: StripeAnswers = {}, monthly = false) {
  await stubStripe(page, answers);
  await page.route("**/api/donate/intent", (route) => route.fulfill({ json: { clientSecret: "pi_e2e_secret_e2e" } }));
  await open(page, "/podkrepa");
  await email(page).fill("proba@example.invalid");
  if (monthly) await page.locator('main [name="plan"][value="monthly"]').check({ force: true });
  await send(page).click();
}

const STATES: Record<string, (page: Page) => Promise<unknown>> = {
  "support-invalid": async (page) => {
    await open(page, "/podkrepa");
    await page.locator('main [name="amount"]').fill("0,2");
    await send(page).click();
  },
  "support-loading": async (page) => {
    await stubStripe(page, { fields: "never" });
    await open(page, "/podkrepa");
  },
  "support-load-failed": async (page) => {
    await page.clock.install();
    await stubStripe(page, { fields: "never" });
    await open(page, "/podkrepa");
    await page.clock.runFor(11_000);
    await expect(hooks.error(hooks.main(page))).toBeVisible();
  },
  "support-declined": async (page) => {
    await donate(page, { confirm: "declined" });
    await expect(hooks.error(hooks.main(page))).toBeVisible();
  },
  "support-limited": async (page) => {
    await open(page, "/podkrepa");
    await page.route("**/api/donate/intent", (route) => route.fulfill({ status: 429, headers: { "Retry-After": "30" }, json: { error: "limit" } }));
    await email(page).fill("proba@example.invalid");
    await send(page).click();
    await expect(hooks.error(hooks.main(page))).toBeVisible();
  },
  "support-unknown": async (page) => {
    await donate(page, { confirm: "lost", retrieve: "lost" });
    await expect(page.getByTestId("payment-unknown")).toBeVisible({ timeout: 15_000 });
  },
  "support-done": async (page) => {
    await donate(page, {}, true);
    await expect(page.getByTestId("donate-done")).toBeVisible();
  },
  "support-stop-confirm": async (page) => {
    test.skip(!LOCAL, "needs the runner's own secret");
    await open(page, `/podkrepa/sprete?t=${stopToken()}`);
  },
  "support-stop-sent": async (page) => {
    await page.route("**/api/donate/cancel", (route) => route.fulfill({ json: { ok: true } }));
    await open(page, "/podkrepa/sprete");
    await email(page).fill("proba@example.invalid");
    await send(page).click();
    await expect(page.getByTestId("stop-sent")).toBeVisible();
  },
  "glossary-found": async (page) => {
    await open(page, "/rechnik");
    await page.locator('main [name="duma"]').fill("отмяна");
  },
  "glossary-empty": async (page) => {
    await open(page, "/rechnik");
    await page.locator('main [name="duma"]').fill("ксилофон");
    await expect(hooks.empty(page)).toBeVisible();
  },
  "method-corrections": async (page) => {
    await open(page, "/metodologia");
    await page.locator("main details").evaluateAll((all) => all.forEach((d) => ((d as HTMLDetailsElement).open = true)));
  },
};

for (const [id, reach] of Object.entries(STATES)) {
  for (const [size, viewport, theme] of [["desktop", { width: 1440, height: 900 }, "light"], ["phone", { width: 390, height: 844 }, "dark"]] as const) {
    test(`visual/state-${id}-${theme}-${size}: can be looked at`, async ({ page, site }) => {
      test.skip(id.startsWith("support") && !site.features.support, "switched off here");
      await page.setViewportSize(viewport);
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
      await reach(page);
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: path.join(SHOTS, `state-${id}-${theme}-${size}.png`), fullPage: true, animations: "disabled" });
    });
  }
}
