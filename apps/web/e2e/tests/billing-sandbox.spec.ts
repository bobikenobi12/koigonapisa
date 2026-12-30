// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import Stripe from "stripe";
import { BASE_URL, LOCAL } from "../env.ts";
import { hydrated } from "../fixtures.ts";
import { passkeys } from "../people.ts";
import bg from "../../messages/bg.json" with { type: "json" };

/**
 * A subscription against Stripe's sandbox (.github/workflows/stripe-e2e.yml, project `billing`; docs/BILLING.md):
 * Stripe's own page, its published test card, and on the runner its own events, brought by `stripe listen`.
 * Test keys only, and only the runner's site or staging. Nothing here prints a key or an address with a secret.
 */
const STAGING = "https://koigonapisa-staging.wittypebble-d3e177d8.germanywestcentral.azurecontainerapps.io";
if (!LOCAL && BASE_URL !== STAGING) throw new Error("only the runner's own site or staging");
const PURPOSE = "koigonapisa-pro";
const LONG = { timeout: 60_000 };

let client: Stripe | undefined;
function api(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (!/^(sk|rk)_test_/.test(key)) throw new Error("STRIPE_SECRET_KEY is not a test key");
  return (client ??= new Stripe(key, { maxNetworkRetries: 3 }));
}

const button = (page: Page, name: string | RegExp) => page.locator("main").getByRole("button", { name, exact: typeof name === "string" });
const billing = (page: Page) => page.getByTestId("billing").getByRole("button");
const bearer = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });
const go = async (page: Page, to: string) => {
  await page.goto(`${BASE_URL}${to}`);
  await hydrated(page);
};
const back = (url: URL) => url.pathname === "/dostup" && url.origin === new URL(BASE_URL).origin;

/** A new account with the browser's own passkey, on /dostup without access. */
async function person(page: Page): Promise<string> {
  await passkeys(page);
  await go(page, "/dostup");
  await button(page, bg.account.create).click();
  await expect(page.locator('main [name="code"]')).toBeVisible(LONG);
  return ((await (await page.request.get(`${BASE_URL}/api/account`)).json()) as { id: string }).id;
}

/** Fills Stripe's page and pays. */
async function pay(page: Page): Promise<void> {
  await billing(page).click();
  await page.waitForURL(/^https:\/\/checkout\.stripe\.com\//, LONG);
  // Stripe draws its form in the page or in a frame of it
  const NUMBER = '#cardNumber, [autocomplete="cc-number"]';
  let form = page.mainFrame();
  await expect(async () => {
    for (const f of page.frames()) if (await f.locator(NUMBER).first().isVisible()) return void (form = f);
    throw new Error("no card fields on Stripe's page");
  }).toPass(LONG);
  await form.locator(NUMBER).first().fill("4242424242424242");
  await form.locator('#cardExpiry, [autocomplete="cc-exp"]').first().fill("1234");
  await form.locator('#cardCvc, [autocomplete="cc-csc"]').first().fill("123");
  await form.getByRole("textbox", { name: "Имейл" }).fill("proba@example.com");
  await form.getByRole("textbox", { name: "Име върху картата" }).fill("Проба");
  await form.getByRole("combobox", { name: "Държава", exact: true }).selectOption("BG");
  const zip = form.getByRole("textbox", { name: "Пощенски код" });
  if (await zip.isVisible()) await zip.fill("1000");
  // no account at Link: it wants a telephone
  const save = form.getByRole("checkbox", { name: /^Запазете моята информация/ });
  if (await save.isVisible()) await save.uncheck({ force: true });
  await form.getByRole("button", { name: "Абониране", exact: true }).click();
}

async function customerOf(account: string, since: number): Promise<string> {
  for await (const c of api().customers.list({ created: { gte: since }, limit: 100 })) if (c.metadata.purpose === PURPOSE && c.metadata.account === account) return c.id;
  throw new Error("no such customer at Stripe");
}
const subscription = async (customer: string) => (await api().subscriptions.list({ customer, status: "all" })).data;

/** Links Word to the signed-in account, as its holder does. */
async function word(page: Page): Promise<string> {
  const s = (await (await page.request.post(`${BASE_URL}/api/v1/device/start`, { data: { client: "word", label: "Проба" } })).json()) as { device_code: string; user_code: string };
  await go(page, `/svurzhi?code=${s.user_code}`);
  await button(page, bg.access.connect).click();
  await expect(page.locator("main").getByRole("status")).toContainText(bg.account.note.connected, LONG);
  const got = (await (await page.request.post(`${BASE_URL}/api/v1/device/token`, { data: { device_code: s.device_code } })).json()) as { access_token: string; plan: string };
  expect(got.plan).toBe("pro");
  return got.access_token;
}
const status = (page: Page, token: string) => async () => (await page.request.get(`${BASE_URL}/api/v1/me`, bearer(token))).status();

let since = 0;
let customer: string | undefined;
test.beforeEach(() => {
  since = Math.floor(Date.now() / 1000) - 60;
  customer = undefined;
});
test.afterEach(async ({ page }) => {
  if (test.info().status !== test.info().expectedStatus) {
    console.log(`stopped at ${new URL(page.url()).host}${back(new URL(page.url())) ? "/dostup" : ""}`);
    // what is on the page and in its frames, by role and name: no address, no key
    for (const f of page.frames()) {
      const seen = await f.locator("body").ariaSnapshot({ timeout: 3000 }).catch(() => "");
      if (seen.trim()) console.log(`${new URL(f.url()).host} ${f.name()}\n${seen.split("\n").filter((l) => !/\/url:|- option /.test(l)).join("\n").slice(0, 5000)}`);
    }
  }
  // leave nothing that charges again
  if (customer) for (const s of await subscription(customer)) if (!["canceled", "incomplete_expired"].includes(s.status)) await api().subscriptions.cancel(s.id);
});

test("billing/webhook: paid, renewal refused, paid again, stopped, ended; only Stripe's events say so", async ({ page }) => {
  test.skip(!LOCAL, "the events come only to the runner");
  const id = await person(page);
  const file = path.join(import.meta.dirname, `../.out/accounts/accounts/${id}.json`);
  const record = () => (existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as { access?: { on: boolean; plan: string }; billing?: { ends?: string } }) : {});
  await expect(billing(page)).toContainText("10,00", LONG);

  // the browser never comes back from Stripe
  await page.route((url) => back(url) && url.searchParams.has("obnovi"), (r) => r.fulfill({ contentType: "text/html", body: "<title>lost</title>" }));
  await pay(page);
  await page.waitForURL(back, LONG);
  await expect.poll(() => record().access, LONG).toMatchObject({ on: true, plan: "pro" });
  customer = await customerOf(id, since);
  await page.unrouteAll();

  await go(page, "/dostup");
  await expect(page.locator("main")).toContainText(bg.access.have);
  await expect(billing(page)).toHaveText(bg.billing.manage, LONG);
  const token = await word(page);
  expect(await status(page, token)()).toBe(200);

  const sub = (await subscription(customer))[0]!;
  const broken = await api().paymentMethods.attach("pm_card_chargeCustomerFail", { customer });
  await api().subscriptions.update(sub.id, { default_payment_method: broken.id });
  // a new period begins now, and its invoice is refused
  await api().subscriptions.update(sub.id, { billing_cycle_anchor: { type: "now" }, proration_behavior: "none", payment_behavior: "allow_incomplete" });
  await expect.poll(status(page, token), LONG).toBe(403);
  expect((await subscription(customer))[0]!.status).toBe("past_due");

  const good = await api().paymentMethods.attach("pm_card_visa", { customer });
  await api().subscriptions.update(sub.id, { default_payment_method: good.id });
  const { data: unpaid } = await api().invoices.list({ customer, status: "open" });
  for (const i of unpaid) await api().invoices.pay(i.id!, { payment_method: good.id });
  await expect.poll(status(page, token), LONG).toBe(200);

  await api().subscriptions.update(sub.id, { cancel_at_period_end: true });
  await expect.poll(() => record().billing?.ends, LONG).toBeTruthy();
  expect(await status(page, token)()).toBe(200);
  await go(page, "/dostup");
  await expect(page.getByTestId("billing")).toContainText(/До \d\d\.\d\d\.\d{4}/, LONG);

  await api().subscriptions.cancel(sub.id);
  await expect.poll(status(page, token), LONG).toBe(403);
  await go(page, "/dostup");
  await expect(page.locator('main [name="code"]')).toBeVisible();
  await expect(billing(page)).toContainText("10,00", LONG);
});

test("billing/return: a new person subscribes, comes back with access, links Word and opens Stripe's page to manage it", async ({ page }) => {
  const id = await person(page);
  await expect(billing(page)).toContainText("10,00", LONG);
  await pay(page);
  await page.waitForURL(back, LONG);
  await expect(page.locator("main")).toContainText(bg.access.have, LONG);
  await expect(page).toHaveURL(/\/dostup$/);
  customer = await customerOf(id, since);

  const token = await word(page);
  expect(await (await page.request.get(`${BASE_URL}/api/v1/me`, bearer(token))).json()).toMatchObject({ access: true, plan: "pro" });
  await go(page, "/dostup");
  await expect(billing(page)).toHaveText(bg.billing.manage, LONG);
  await billing(page).click();
  await page.waitForURL(/^https:\/\/billing\.stripe\.com\//, LONG);

  // ended at Stripe; the way back from its page makes the site look
  for (const s of await subscription(customer)) if (s.status !== "canceled") await api().subscriptions.cancel(s.id);
  await go(page, "/dostup?obnovi=1");
  await expect(page.locator('main [name="code"]')).toBeVisible(LONG);
  await expect.poll(status(page, token), { timeout: 90_000 }).toBe(403);
});
