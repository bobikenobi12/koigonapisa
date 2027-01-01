// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { LOCAL } from "../env.ts";
import { expect, open, test } from "../fixtures.ts";
import { hooks } from "../hooks.ts";
import { codeFor, passkeys } from "../people.ts";
import bg from "../../messages/bg.json" with { type: "json" };

/**
 * The whole way of a reader: a passkey, a profile, a thread, a reply, out again. It writes, so only
 * on the runner's own site (ACCOUNTS_DIR is a folder there).
 */
test.skip(!LOCAL, "writes: only on the runner's own site");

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

test("accounts/password: a forgotten password is replaced with a code, and the old one is no good", async ({ page, request }) => {
  test.slow();
  const email = `parola-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.invalid`;
  const made = await request.post("/api/test/review", { headers: { "X-Test-Secret": "e2e-only-hook-not-a-secret-0000000000000" }, data: { email, password: "старата парола 1" } });
  expect(made.status()).toBe(200);
  const main = page.locator("main");
  await open(page, "/vlizane");
  await main.getByRole("link", { name: bg.signin.forgot }).click();
  await expect(page).toHaveURL(/vid=parola/);
  await main.locator('[name="email"]').fill(email);
  await main.getByRole("button", { name: bg.signin.sendCode }).click();
  await expect(main.locator('[name="code"]')).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => codeFor(email)).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  await main.locator('[name="code"]').fill(codeFor(email));
  await main.locator('[name="password"]').fill("новата парола 2");
  await main.getByRole("button", { name: bg.signin.save }).click();
  await expect(main).toContainText(bg.signin.inside, { timeout: 20_000 });

  await hooks.accountOpen(page).click();
  await button(page, "sign-out", bg.account.signOut).click();
  await page.keyboard.press("Escape");
  await open(page, "/vlizane");
  for (const [password, says] of [["старата парола 1", bg.signin.errors["bad-login"]], ["новата парола 2", bg.signin.inside]] as const) {
    await main.locator('[name="email"]').fill(email);
    await main.locator('[name="password"]').fill(password);
    await main.getByRole("button", { name: bg.signin.signIn, exact: true }).click();
    await expect(main).toContainText(says, { timeout: 20_000 });
  }
});

test("accounts/google: to Google with what we ask, and back to where the person was", async ({ page }) => {
  let asked = new URLSearchParams();
  await page.route("https://accounts.google.com/**", (r) => {
    asked = new URL(r.request().url()).searchParams;
    return r.fulfill({ contentType: "text/html", body: `<a href="${asked.get("redirect_uri")}?error=access_denied&amp;state=${asked.get("state")}">No</a>` });
  });
  await open(page, "/vlizane?kam=/dostup");
  await page.locator("main").getByRole("button", { name: bg.signin.google, exact: true }).click();
  await page.getByRole("link", { name: "No" }).click({ timeout: 20_000 });
  expect(asked.get("scope")).toBe("openid email");
  expect(asked.get("redirect_uri")).toBe(new URL("/api/account/google/callback", page.url()).href);
  await expect(page).toHaveURL(/\/vlizane\?kam=%2Fdostup&google=cancelled$/);
  await expect(page.locator("main")).toContainText(bg.signin.googleErrors.cancelled);
});
