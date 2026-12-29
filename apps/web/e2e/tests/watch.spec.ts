// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Page, TestInfo } from "@playwright/test";
import { LOCAL } from "../env.ts";
import { expect, open, test } from "../fixtures.ts";
import { hooks } from "../hooks.ts";
import { signIn, watching } from "../people.ts";
import bg from "../../messages/bg.json" with { type: "json" };

/** Following acts and provisions: from „Следете“ to /sledeni and back. It writes, so only on the runner's own site. */
test.skip(!LOCAL, "writes: only on the runner's own site");

const button = (page: Page) => page.getByTestId("follow");
/** The two browsers run side by side on one store: each has its own person. */
const own = (info: TestInfo, desktop: string, mobile: string) => (info.project.name === "mobile" ? mobile : desktop);
const origin = { origin: "http://localhost:3020" };

test("watch/follow: a followed provision is on the list with its change, until it is stopped", async ({ page, site }, info) => {
  test.skip(!site.recent, "no provision changed within the year");
  const { act, slug, issue } = site.recent!;
  await watching(page.context(), own(info, "00000000e7", "00000000e8"), []);
  await open(page, `/akt/${act}/${slug}`);
  await expect(button(page)).toHaveText(bg.account.follow.start);
  await button(page).click();
  await expect(button(page)).toHaveText(bg.account.follow.stop);
  await page.reload();
  await expect(button(page)).toHaveAttribute("data-on", "true");

  await open(page, "/sledeni");
  await expect(page.getByTestId("followed").locator("li")).toHaveCount(1);
  const news = page.locator(`[data-issue="${issue}"] [data-follow="${act}/${slug}"]`);
  await expect(news).toBeVisible();
  // the two texts are one click away, and there is a difference to see
  const compare = news.locator(`a[href^="/akt/${act}/izmenenia/mezhdu?ot="]`).first();
  await expect(compare).toHaveAttribute("href", new RegExp(`&tekst=${slug}$`));
  await page.goto((await compare.getAttribute("href"))!);
  await expect(page.getByTestId("changes").locator("li").first()).toBeVisible();

  await open(page, "/sledeni");
  await page.getByTestId("followed").getByRole("button").click();
  await expect(hooks.empty(page)).toBeVisible();
  await open(page, `/akt/${act}/${slug}`);
  await expect(button(page)).toHaveText(bg.account.follow.start);
});

test("watch/act: a whole act is followed from its page, and the profile leads to the list", async ({ page, site }, info) => {
  await watching(page.context(), own(info, "00000000e9", "00000000ea"), []);
  await open(page, `/akt/${site.act.slug}`);
  await button(page).click();
  await expect(button(page)).toHaveAttribute("data-on", "true");
  await hooks.accountOpen(page).click();
  await hooks.dialog(page).locator('a[href="/sledeni"]').click();
  await expect(page).toHaveURL(/\/sledeni$/);
  await expect(page.getByTestId("followed").locator(`a[href="/akt/${site.act.slug}"]`)).toBeVisible();
});

test("watch/problems: what stopped working and what was put right, under the issue that did it", async ({ page, site }, info) => {
  test.skip(!site.broken, "no reference broke within the year");
  const { act, slug, issue } = site.broken!;
  // where a dead reference leads, and an act an issue rid of such references
  await watching(page.context(), own(info, "00000000ee", "00000000ef"), [{ act, slug }, ...(site.solved ? [{ act: site.solved, slug: "" }] : [])]);
  await open(page, "/sledeni");
  await expect(page.locator(`[data-issue="${issue}"] [data-testid="follow-broke"]`).first()).toBeVisible();
  if (site.solved) await expect(page.getByTestId("follow-mended").first()).toBeVisible();
});

test("watch/no-access: nothing speaks of following to who may not", async ({ page, site }) => {
  const asked: string[] = [];
  page.on("request", (r) => void (new URL(r.url()).pathname === "/api/sledeni" && asked.push(r.url())));
  await signIn(page.context(), "00000000f7", { lawyer: false });
  const account = page.waitForResponse("**/api/account");
  await open(page, `/akt/${site.provision.act}/${site.provision.slug}`);
  await account;
  await page.waitForTimeout(500);
  await expect(button(page)).toHaveCount(0);
  await hooks.accountOpen(page).click();
  await expect(hooks.dialog(page).getByTestId("sign-out")).toBeVisible();
  await expect(hooks.dialog(page).locator('a[href="/sledeni"]')).toHaveCount(0);
  expect(asked).toEqual([]);
  const list = await page.request.get("/sledeni", { maxRedirects: 0 });
  expect([list.status(), list.headers().location]).toEqual([307, "/dostup"]);
  expect((await page.request.get("/api/sledeni")).status()).toBe(403);
  expect((await page.request.post("/api/sledeni", { headers: origin, data: { op: "follow", act: site.act.slug, slug: "" } })).status()).toBe(403);
});

test("watch/stranger: the list is nobody's without a profile", async ({ request, site }) => {
  expect((await request.get("/api/sledeni")).status()).toBe(401);
  expect((await request.post("/api/sledeni", { headers: origin, data: { op: "follow", act: site.act.slug, slug: "" } })).status()).toBe(401);
});

test("watch/limit: a full list says so, and only then", async ({ page, site }, info) => {
  const full = Array.from({ length: 200 }, (_, i) => ({ act: site.act.slug, slug: `chl-${9000 + i}` }));
  await watching(page.context(), own(info, "00000000eb", "00000000ec"), full);
  await open(page, `/akt/${site.provision.act}/${site.provision.slug}`);
  await expect(button(page)).toBeVisible();
  await expect(hooks.main(page)).not.toContainText(bg.account.follow.limit);
  await button(page).click();
  await expect(hooks.error(hooks.main(page))).toContainText(bg.account.follow.limit);
  await expect(button(page)).toHaveText(bg.account.follow.start);
  expect((await page.request.post("/api/sledeni", { headers: { origin: "https://example.invalid" }, data: { op: "follow", act: site.act.slug, slug: "" } })).status()).toBe(403);
  expect((await page.request.post("/api/sledeni", { headers: origin, data: { op: "follow", act: site.act.slug, slug: "chl-99999" } })).status()).toBe(404);
});
