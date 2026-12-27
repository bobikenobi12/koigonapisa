// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Page } from "@playwright/test";
import { LOCAL } from "../env.ts";
import { expect, open, test } from "../fixtures.ts";
import { hooks } from "../hooks.ts";
import { STRANGER, account } from "../mocks.ts";
import { signIn } from "../people.ts";

/**
 * A signed-in lawyer's page (docs/REVIEW-LAWYERS.md). The session is sealed here with the runner's
 * own secret (e2e/scripts/serve.sh): no КЕП, no mail. Nothing is filed: the answer endpoint is
 * answered here too.
 */
/** The first problem of the queue, open and past the half second a double tap is ignored for. */
async function firstProblem(page: Page) {
  await open(page, "/za-yuristi");
  await open(page, (await page.locator('main a[href*="/za-yuristi/proverka/"]').first().getAttribute("href"))!);
  await page.waitForTimeout(700);
}

test.describe("a signed-in lawyer", () => {
  test.skip(!LOCAL, "needs the runner's own secret");

  test("lawyers/one-tap: an answer opens the next problem at once, and undo brings the first back", async ({ page, context }) => {
    await signIn(context, "00000000e1");
    await page.route("**/api/lawyer/answer", (r) => r.fulfill({ json: { status: "filed", id: "L-00000000e1" } }));
    await firstProblem(page);
    const first = page.url();
    await page.locator("#verdict-confirm").click();
    await expect(page).not.toHaveURL(first);
    await expect(page.locator("#problem")).toBeFocused();
    await expect(page.getByTestId("outbox")).toBeVisible();
    await page.getByTestId("outbox").getByRole("button").first().click();
    await expect(page).toHaveURL(first);
  });

  test("lawyers/reason: „no“ asks what is wrong before it is an answer", async ({ page, context }) => {
    await signIn(context, "00000000e2");
    await firstProblem(page);
    const first = page.url();
    await page.locator("#verdict-dispute").click();
    await page.locator('main form:has([name="reason"]) button[type="submit"]').click();
    await expect(page.locator('main [role="alert"], main [aria-invalid="true"]').first()).toBeVisible();
    await expect(page).toHaveURL(first);
  });

  for (const [width, height, who] of [[390, 844, "00000000e3"], [320, 568, "00000000e4"]] as const)
    test(`lawyers/phone-${width}: the undo bar never covers the three answers, and their words fit`, async ({ page, context }) => {
      await page.setViewportSize({ width, height });
      await signIn(context, who);
      await page.route("**/api/lawyer/answer", (r) => r.fulfill({ json: { status: "filed", id: `L-${who}` } }));
      await firstProblem(page);
      const first = page.url();
      await page.locator("#verdict-unclear").click();
      await expect(page).not.toHaveURL(first);
      await expect(page.getByTestId("outbox")).toBeVisible();
      const bar = (await page.getByTestId("outbox").boundingBox())!;
      for (const id of ["confirm", "dispute", "unclear"]) {
        const b = (await page.locator(`#verdict-${id}`).boundingBox())!;
        expect(b.y >= bar.y + bar.height || b.y + b.height <= bar.y, id).toBe(true);
        expect(b.y + b.height, id).toBeLessThanOrEqual(height);
        expect(await page.locator(`#verdict-${id}`).evaluate((e) => [e, ...e.children].every((x) => x.scrollWidth <= x.clientWidth || getComputedStyle(x).display === "inline")), id).toBe(true);
      }
    });
});

test("lawyers/account-reader: without the forum a reader is offered no profile, only the lawyers' way in", async ({ page }) => {
  await account(page, STRANGER);
  await open(page, "/aktove");
  await page.getByTestId("account-open").click();
  await expect(page.getByTestId("passkey-login")).toBeVisible();
  await expect(page.getByTestId("passkey-create")).toHaveCount(0);
  await expect(hooks.dialog(page).locator('a[href="/za-yuristi"]')).toBeVisible();
});
