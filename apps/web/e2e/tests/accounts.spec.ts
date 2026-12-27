// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { LOCAL } from "../env.ts";
import { expect, open, test } from "../fixtures.ts";
import { hooks } from "../hooks.ts";
import bg from "../../messages/bg.json" with { type: "json" };

/**
 * The whole way of a reader: a passkey, a profile, a thread, a reply, out again. It writes, so only
 * on the runner's own site (ACCOUNTS_DIR is a folder there).
 */
test.skip(!LOCAL, "writes: only on the runner's own site");

async function passkeys(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
}

const button = (page: Page, testid: string, label: string) => {
  const d = hooks.dialog(page);
  return d.getByTestId(testid).or(d.getByRole("button", { name: label, exact: true })).first();
};

async function signUp(page: Page) {
  await passkeys(page);
  await open(page, "/forum");
  await hooks.accountOpen(page).click();
  await button(page, "passkey-create", bg.account.create).click();
  await expect(button(page, "sign-out", bg.account.signOut)).toBeVisible({ timeout: 20_000 });
}

test("accounts/profile: a passkey makes a profile, signs out and in again", async ({ page }) => {
  await signUp(page);
  await button(page, "sign-out", bg.account.signOut).click();
  await expect(button(page, "passkey-login", bg.account.login)).toBeVisible();
  await button(page, "passkey-login", bg.account.login).click();
  await expect(button(page, "sign-out", bg.account.signOut)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(hooks.dialog(page)).toHaveCount(0);
});

async function newThread(page: Page, title: string) {
  await signUp(page);
  await open(page, "/forum/novo");
  await expect(page.locator("h1")).toHaveCount(1);
  await page.locator('main [name="title"]').fill(title);
  await page.locator('main [name="body"]').fill("Това е пробен текст.");
  return page.locator('main form:has([name="title"]) button[type="submit"]');
}
const inThread = /\/forum\/t\/[^/]+$/;
const send = (page: Page) => page.locator('main form:has([name="body"]) button[type="submit"]').first();

test("accounts/thread: a reader opens a thread and answers in it", async ({ page }) => {
  test.slow();
  const title = `Проба от теста ${Date.now()}`;
  await (await newThread(page, title)).click();
  await expect(page).toHaveURL(inThread);
  const thread = page.url();
  await expect(page.locator("h1")).toHaveText(title);
  await expect(page).toHaveTitle(/\S/);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
  await page.locator('main [name="body"]').first().fill("Това е пробен отговор.");
  await send(page).click();
  // other readers may see it a little later (the forum's cache)
  await expect(async () => {
    await page.goto(thread);
    await expect(page.locator("main")).toContainText("Това е пробен отговор.", { timeout: 1000 });
    await page.goto("/forum?podredba=novi");
    await expect(page.locator("main")).toContainText(title, { timeout: 1000 });
  }).toPass({ timeout: 90_000, intervals: [3000] });
});

test("accounts/reply.shown: whoever answers sees the answer at once", async ({ page }) => {
  await (await newThread(page, `Проба за отговор ${Date.now()}`)).click();
  await expect(page).toHaveURL(inThread);
  await page.locator('main [name="body"]').first().fill("Това е пробен отговор.");
  await send(page).click();
  await expect(page.locator("main")).toContainText("Това е пробен отговор.");
});

test("accounts/reply.double: a double click on the answer's button sends it once", async ({ page }) => {
  await (await newThread(page, `Проба за двоен отговор ${Date.now()}`)).click();
  await expect(page).toHaveURL(inThread);
  let sent = 0;
  page.on("request", (r) => void (r.method() === "POST" && r.headers()["next-action"] && sent++));
  await page.locator('main [name="body"]').first().fill("Това е пробен отговор.");
  await send(page).dblclick();
  await page.waitForTimeout(2000);
  expect(sent).toBe(1);
});

test("accounts/thread.double: a double click on „Публикувайте“ makes one thread", async ({ page }) => {
  const title = `Двойна проба ${Date.now()}`;
  let sent = 0;
  const submit = await newThread(page, title);
  page.on("request", (r) => void (r.method() === "POST" && r.headers()["next-action"] && sent++));
  await submit.dblclick();
  await expect(page).toHaveURL(inThread);
  await page.waitForTimeout(1500);
  expect(sent).toBe(1);
});
