// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Page } from "@playwright/test";
import { LOCAL } from "../env.ts";
import { expect, open, test } from "../fixtures.ts";
import { hooks } from "../hooks.ts";
import { STRANGER, account } from "../mocks.ts";
import { fakeGateway, letters, signIn } from "../people.ts";
import { finished } from "../surfaces.ts";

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

  test("lawyers/finished: „Готово“ after the last problem of a choice, not while problems wait", async ({ page }) => {
    test.slow();
    const h1 = page.locator("main h1");
    await finished(page);
    await expect(h1).toHaveText("Готово. Благодарим!");
    await expect(h1.locator("xpath=following-sibling::p")).toContainText("Прегледахте всички проблеми в ");
    // and nothing invites them to start over
    await expect(page.getByRole("link", { name: /^(Започнете|Продължете)/ })).toHaveCount(0);
    await open(page, "/za-yuristi?gotovo=1");
    await expect(h1).toHaveText("Проверка от юристи");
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

test.describe("a КЕП nobody knows yet", () => {
  test.skip(!LOCAL, "needs the runner's own secret and gateway");

  test("lawyers/register-silent: the register does not answer: the heading, the sentence and the letters all say it is being checked", async ({ page }) => {
    // the lookup waits its full 15 seconds (e2e/scripts/silent-register.mjs)
    test.slow();
    // another person and number on each try: a request waits for a maintainer once
    const n = String(Date.now()).slice(-9);
    const email = `anna-${n}@example.invalid`;
    await fakeGateway(page, "Anna Petrova Ivanova", `PNOBG-${n}`);
    await open(page, "/za-yuristi/vhod?e=expired");
    await hooks.main(page).getByRole("button", { name: "Влезте с КЕП" }).click();
    const h1 = page.locator("main h1");
    await expect(h1).toHaveText("Остава да попълните данните си");
    const form = page.locator('main form:has([name="number"])');
    await form.locator('[name="name"]').fill("Анна Петрова Иванова");
    await form.locator('[name="route"]').selectOption("advocate");
    await form.locator('[name="number"]').fill(`1${n}`);
    await form.locator('[name="email"]').fill(email);
    await form.locator('[name="consent"]').check({ force: true });
    await form.getByRole("button", { name: "Изпратете данните" }).click();

    const done = page.locator('main [role="status"]').filter({ hasText: "KN-" });
    await expect(done).toBeVisible({ timeout: 40_000 });
    await expect(done).toContainText("Подписът е приет. Автоматичната справка не потвърди вписването ви");
    await expect(done).toContainText("Изпратихме ви имейл.");
    await expect(done).toContainText("noreply@koigonapisa.bg и в папка „Спам“");
    await expect(h1).toHaveText("Проверяваме вписването ви");
    // the КЕП is used up and the page drawn again by now: the heading stays
    await page.waitForTimeout(1_500);
    await expect(h1).toHaveText("Проверяваме вписването ви");
    await expect(page.getByText("Времето изтече")).toHaveCount(0);

    const ref = /KN-[A-Z0-9]{6}/.exec((await done.textContent())!)![0];
    const waits = async (when: string) => {
      await expect(h1, when).toHaveText("Проверяваме вписването ви");
      await expect(page.locator("main"), when).toContainText(ref);
      await expect(page.getByText(/изтече|30 минути/), when).toHaveCount(0);
    };
    await page.reload();
    await waits("loaded again");
    await hooks.main(page).getByRole("link", { name: "Към проблемите" }).click();
    await expect(page).toHaveURL(/\/za-yuristi#queue$/);
    await page.goBack();
    await waits("back to it");
    // without the cookie the site can't know: how to find out, not that a time ran out
    await page.context().clearCookies({ name: "kn_kep_asked" });
    await page.reload();
    await expect(h1).toHaveText("Влезте отново с КЕП");
    await expect(page.locator("main")).toContainText("Ако сте изпратили заявка");
    await expect(page.getByText(/изтече|30 минути/)).toHaveCount(0);

    // one letter to the team and one to the typed address
    const sent = letters(ref);
    expect(sent).toHaveLength(2);
    expect(sent[0]!.text).toContain("регистърът не отговори");
    expect(sent[1]!.to).toEqual([email]);
    expect(sent[1]!.subject).toBe(`Получихме заявката ви (${ref})`);
  });
});

test("lawyers/not-finished: ?gotovo=1 opened by hand says nothing is done", async ({ page }) => {
  await open(page, "/za-yuristi?gotovo=1");
  await expect(page.locator("main h1")).toHaveText("Проверка от юристи");
  await expect(page.getByText("Прегледахте всички проблеми")).toHaveCount(0);
});

test("lawyers/file: the field for the signed file speaks Bulgarian and works from the keyboard", async ({ page }) => {
  await open(page, "/dizain");
  const box = page.getByTestId("file-field");
  const input = page.getByLabel("Подписан файл");
  await expect(input).toHaveAccessibleDescription("Няма избран файл");
  await expect(input).toHaveAttribute("title", "Няма избран файл");
  // the browser's own words are not seen
  await expect(input).toHaveCSS("opacity", "0");
  await input.focus();
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (await chooser).setFiles({ name: "подписан.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF") });
  await expect(box).toContainText("подписан.pdf");
  await expect(input).toHaveAccessibleDescription("подписан.pdf");
  const clicked = page.waitForEvent("filechooser");
  await box.click();
  await clicked;
});

test("lawyers/account-reader: without the forum a reader is offered no profile, only the lawyers' way in", async ({ page }) => {
  await account(page, STRANGER);
  await open(page, "/aktove");
  await page.getByTestId("account-open").click();
  await expect(page.getByTestId("passkey-login")).toBeVisible();
  await expect(page.getByTestId("passkey-create")).toHaveCount(0);
  await expect(hooks.dialog(page).locator('a[href="/za-yuristi"]')).toBeVisible();
});
