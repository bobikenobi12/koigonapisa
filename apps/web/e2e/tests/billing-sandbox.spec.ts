// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import Stripe from "stripe";
import { BASE_URL, LOCAL } from "../env.ts";
import { hydrated } from "../fixtures.ts";
import { passkeys, signIn } from "../people.ts";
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

/** A new account with no access, on /dostup. */
async function person(page: Page): Promise<string> {
  if (LOCAL) await signIn(page.context(), randomBytes(5).toString("hex"), { lawyer: false, access: false });
  else {
    // the browser's own passkey, offered while sign-up with an e-mail is closed there (lib/signup.ts)
    await passkeys(page);
    await go(page, "/vlizane");
    await button(page, bg.account.create).click();
    await expect(page.locator('main a[href="/dobavki"]')).toBeVisible(LONG);
  }
  await go(page, "/dostup");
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

/** The account's file on the runner. */
interface Stored { billing?: { customer?: string; on?: boolean; until?: string; ends?: string } }
const fileOf = (id: string) => path.join(import.meta.dirname, `../.out/accounts/accounts/${id}.json`);
const stored = (id: string) => JSON.parse(readFileSync(fileOf(id), "utf8")) as Stored;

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

test("billing/webhook: paid, stopped, ended; only Stripe's events say so", async ({ page }) => {
  test.skip(!LOCAL, "the events come only to the runner");
  const id = await person(page);
  const record = () => stored(id);
  await expect(billing(page)).toContainText("10,00", LONG);

  // the browser never comes back from Stripe
  await page.route((url) => back(url) && url.searchParams.has("obnovi"), (r) => r.fulfill({ contentType: "text/html", body: "<title>lost</title>" }));
  await pay(page);
  await page.waitForURL(back, LONG);
  await expect.poll(() => record().billing?.on, LONG).toBe(true);
  customer = await customerOf(id, since);
  await page.unrouteAll();

  await go(page, "/dostup");
  await expect(page.locator("main")).toContainText(bg.access.have);
  await expect(billing(page)).toHaveText(bg.billing.manage, LONG);
  const token = await word(page);
  expect(await status(page, token)()).toBe(200);

  const sub = (await subscription(customer))[0]!;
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

test("billing/renewal: renewed after a month, refused after two, paid after all, on Stripe's own clock", async ({ page }) => {
  test.skip(!LOCAL, "the events come only to the runner");
  const id = await person(page);
  const price = process.env.STRIPE_PRICE_PRO!;
  const clock = await api().testHelpers.testClocks.create({ frozen_time: Math.floor(Date.now() / 1000), name: "koigonapisa e2e" });
  const forward = async (days: number) => {
    const { frozen_time } = await api().testHelpers.testClocks.retrieve(clock.id);
    await api().testHelpers.testClocks.advance(clock.id, { frozen_time: frozen_time + days * 86_400 });
    await expect.poll(async () => (await api().testHelpers.testClocks.retrieve(clock.id)).status, { timeout: 120_000, intervals: [3000] }).toBe("ready");
  };
  try {
    // as lib/billing.ts makes them, but living by the clock
    const metadata = { purpose: PURPOSE, site: new URL(BASE_URL).host, account: id };
    const cus = (await api().customers.create({ metadata, test_clock: clock.id })).id;
    writeFileSync(fileOf(id), JSON.stringify({ ...stored(id), billing: { customer: cus } }));
    const good = await api().paymentMethods.attach("pm_card_visa", { customer: cus });
    const sub = await api().subscriptions.create({ customer: cus, items: [{ price }], default_payment_method: good.id, metadata });
    await expect.poll(() => stored(id).billing?.on, LONG).toBe(true);
    const token = await word(page);
    const first = stored(id).billing!.until!;

    await forward(32);
    await expect.poll(() => stored(id).billing!.until! > first, LONG).toBe(true);
    expect(await status(page, token)()).toBe(200);

    const broken = await api().paymentMethods.attach("pm_card_chargeCustomerFail", { customer: cus });
    await api().subscriptions.update(sub.id, { default_payment_method: broken.id });
    await forward(31);
    expect((await api().subscriptions.retrieve(sub.id)).status).toBe("past_due");
    await expect.poll(status(page, token), LONG).toBe(403);
    // still theirs to put right
    await go(page, "/dostup");
    await expect(billing(page)).toHaveText(bg.billing.manage, LONG);

    await api().subscriptions.update(sub.id, { default_payment_method: good.id });
    for (const i of (await api().invoices.list({ customer: cus, status: "open" })).data) await api().invoices.pay(i.id!, { payment_method: good.id });
    await expect.poll(status(page, token), LONG).toBe(200);
  } finally {
    // its customer and subscription go with it
    await api().testHelpers.testClocks.del(clock.id);
  }
});

test("billing/portal: stopped with the button on Stripe's own page; the site hears of it without the person coming back", async ({ page }) => {
  const id = await person(page);
  await pay(page);
  await page.waitForURL(back, LONG);
  await expect(page.locator("main")).toContainText(bg.access.have, LONG);
  customer = await customerOf(id, since);
  await expect(billing(page)).toHaveText(bg.billing.manage, LONG);
  await billing(page).click();
  await page.waitForURL(/^https:\/\/billing\.stripe\.com\//, LONG);
  await page.getByRole("link", { name: /koigonapisa\.bg/ }).click(LONG);
  await page.getByRole("link", { name: "Отмяна на план" }).click(LONG);
  await page.waitForURL(/\/cancel/, LONG);
  await page.getByRole("button", { name: /^(Отмяна|Отменете|Потвърд)/ }).first().click(LONG);
  await expect.poll(async () => (await subscription(customer!)).some((s) => s.cancel_at_period_end || s.cancel_at !== null), LONG).toBe(true);

  // GET only reads what is written on the account; the browser is still at Stripe
  const told = async () => ((await (await page.request.get(`${BASE_URL}/api/billing`)).json()) as { ends?: string }).ends;
  await expect.poll(told, LONG).toMatch(/^До \d\d\.\d\d\.\d{4}$/);
  expect(new URL(page.url()).host).toBe("billing.stripe.com");
  const { access } = (await (await page.request.get(`${BASE_URL}/api/account`)).json()) as { access?: true };
  expect(access).toBe(true);
});

test("billing/refused: a renewal the bank refuses ends access without the person coming back", async ({ page }) => {
  const id = await person(page);
  await pay(page);
  await page.waitForURL(back, LONG);
  await expect(page.locator("main")).toContainText(bg.access.have, LONG);
  customer = await customerOf(id, since);
  const token = await word(page);
  await page.goto("about:blank");

  const sub = (await subscription(customer))[0]!;
  const broken = await api().paymentMethods.attach("pm_card_chargeCustomerFail", { customer });
  // the period ends in a moment, and the next one is invoiced
  await api().subscriptions.update(sub.id, { default_payment_method: broken.id, trial_end: Math.floor(Date.now() / 1000) + 10, proration_behavior: "none" });
  const renewal = async () => (await api().invoices.list({ customer: customer!, limit: 10 })).data.find((i) => i.billing_reason === "subscription_cycle");
  await expect.poll(async () => Boolean(await renewal()), { timeout: 180_000, intervals: [5000] }).toBe(true);
  expect(await status(page, token)()).toBe(200);
  // Stripe would charge it an hour later
  const invoice = (await renewal())!;
  if (invoice.status === "draft") await api().invoices.finalizeInvoice(invoice.id!, { auto_advance: false });
  await api().invoices.pay(invoice.id!).then(() => { throw new Error("the refused card was charged"); }, (e: { type?: string }) => expect(e.type).toBe("StripeCardError"));
  expect((await subscription(customer))[0]!.status).toBe("past_due");
  await expect.poll(status(page, token), LONG).toBe(403);

  // deleted with a debt: nothing is left that Stripe could charge
  await go(page, "/dostup");
  const gone = await page.request.post(`${BASE_URL}/api/account`, { headers: { Origin: new URL(BASE_URL).origin }, data: { op: "delete", confirm: true } });
  expect(gone.status()).toBe(200);
  expect((await subscription(customer)).map((s) => s.status)).toEqual(["canceled"]);
  expect((await api().invoices.list({ customer, status: "open" })).data).toEqual([]);
});

test("billing/words: /usloviya and /poveritelnost speak of the subscription", async ({ page }) => {
  await go(page, "/usloviya");
  await expect(page.locator("main")).toContainText(bg.billing.termsRenew);
  await expect(page.locator("main")).toContainText(bg.billing.termsLost.replace(/<\/?mail>/g, ""));
  await go(page, "/poveritelnost");
  await expect(page.locator("main")).toContainText(bg.billing.privacyCard);
  await expect(page.locator("main")).toContainText(bg.billing.privacyLeft);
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
