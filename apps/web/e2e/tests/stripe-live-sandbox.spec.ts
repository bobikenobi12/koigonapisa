// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { expect, test as base, type Frame, type Locator, type Page } from "@playwright/test";
import Stripe from "stripe";
import { BASE_URL, LOCAL } from "../env.ts";
import { hydrated } from "../fixtures.ts";

/**
 * The donation against Stripe's own sandbox (.github/workflows/stripe-e2e.yml, projects stripe-*):
 * real card fields in Stripe's frames, its published test cards, and Stripe's API asked what really
 * happened. Every other test has a stand-in for Stripe (e2e/mocks.ts). Test keys only; nothing here
 * prints a key or a payment's secret.
 */

const OUT = path.join(import.meta.dirname, "../.out");
const SHOTS = path.join(OUT, "stripe");
const DRY = path.join(OUT, "dry");
const CARD = {
  good: "4242424242424242",
  declined: "4000000000000002",
  poor: "4000000000009995",
  expired: "4000000000000069",
  secure: "4000002500003155",
  mistyped: "4242424242424241",
};
/** The runner's site under an https address that exists only in the test. */
const HTTPS = "https://koigonapisa.test";
const LONG = { timeout: 45_000 };
const CONFIRM = /\/v1\/payment_intents\/(pi_\w+)\/confirm/;

let client: Stripe | undefined;
/** Stripe's API with the sandbox's secret key; never with a live one. */
function api(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (!/^(sk|rk)_test_/.test(key)) throw new Error("STRIPE_SECRET_KEY is not a test key");
  return (client ??= new Stripe(key, { maxNetworkRetries: 3 }));
}

interface Donor {
  email: string;
  since: number;
  /** The payments the browser asked Stripe to confirm, one entry per request. */
  confirms: string[];
  payments(): Promise<Stripe.PaymentIntent[]>;
  subscriptions(): Promise<Stripe.Subscription[]>;
}

const test = base.extend<{ donor: Donor }>({
  donor: async ({ page }, provide) => {
    const email = `proba-${randomUUID().slice(0, 13)}@example.com`;
    const since = Math.floor(Date.now() / 1000) - 60;
    const confirms: string[] = [];
    page.on("request", (r) => {
      const id = r.method() === "POST" && CONFIRM.exec(r.url())?.[1];
      if (id) confirms.push(id);
    });
    // Every test is its own client for the budget (lib/rate-limit.ts). Only our own API gets the header.
    const ip = `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 256)).join(".")}`;
    await page.route(`${BASE_URL}/api/donate/**`, (route, req) => route.continue({ headers: { ...req.headers(), "x-forwarded-for": ip } }));
    const donor: Donor = {
      email,
      since,
      confirms,
      async payments() {
        const all: Stripe.PaymentIntent[] = [];
        for await (const pi of api().paymentIntents.list({ created: { gte: since }, limit: 100 })) if (pi.receipt_email === email) all.push(pi);
        return all;
      },
      async subscriptions() {
        const { data } = await api().customers.list({ email, limit: 100 });
        return (await Promise.all(data.map((c) => api().subscriptions.list({ customer: c.id, status: "all" })))).flatMap((l) => l.data);
      },
    };
    await provide(donor);
    if (test.info().status !== test.info().expectedStatus) {
      console.log(`stopped at ${new URL(page.url()).pathname}`);
      await shot(page, `failed-${test.info().title.replace(/^stripe\/([\w-]+):.*/, "$1")}-${test.info().retry}`, "at-the-end").catch(() => undefined);
    }
    // leave nothing that charges again or waits to be paid
    for (const s of await donor.subscriptions()) if (s.status !== "canceled" && s.status !== "incomplete_expired") await api().subscriptions.cancel(s.id);
    for (const pi of await donor.payments()) if (/^requires_/.test(pi.status)) await api().paymentIntents.cancel(pi.id).catch(() => undefined); // an invoice's went with its subscription
  },
});

const size = () => test.info().project.name.replace("stripe-", "");
async function shot(page: Page, name: string, theme: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400); // Stripe's frame takes its height a moment later
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}-${theme}-${size()}.jpg`), type: "jpeg", quality: 85, animations: "disabled" });
}

const fields = (page: Page) => page.getByTestId("card-fields").locator("iframe").first().contentFrame();
const give = (page: Page) => page.getByTestId("donate-form").locator('button[type="submit"]');
/** The error in the form itself; what is wrong inside Stripe's fields is said in its frame. */
const said = (page: Page) => page.getByTestId("donate-form").locator(".k-err");

async function openForm(page: Page, site = "") {
  await page.goto(`${site}/podkrepa`);
  await hydrated(page);
  await expect(fields(page).locator('[name="number"]')).toBeVisible({ timeout: 30_000 });
  await expect(give(page)).toBeEnabled({ timeout: 30_000 });
}

async function fillCard(page: Page, number: string) {
  const f = fields(page);
  for (const [name, value] of [["number", number], ["expiry", "1234"], ["cvc", "123"]] as const) {
    const input = f.locator(`[name="${name}"]`);
    await input.click();
    await input.fill("");
    await input.pressSequentially(value, { delay: 20 });
  }
  // asked for by the country of the address, which on a runner is not Bulgaria
  const country = f.locator('[name="country"]');
  if (await country.count()) await country.selectOption("BG");
  // Bulgaria needs no postal code: that field goes and the button moves up under the pointer
  await expect(f.locator('[name="postalCode"]')).toHaveCount(0);
  await page.waitForTimeout(500);
}

async function fillForm(page: Page, donor: Donor, number: string, how: { plan?: "monthly"; euro?: number } = {}) {
  await openForm(page);
  if (how.plan) await page.locator(`main [name="plan"][value="${how.plan}"]`).check();
  if (how.euro) await page.locator(`main [name="picked"][value="${how.euro}"]`).check();
  await page.locator('main [name="email"]').fill(donor.email);
  await fillCard(page, number);
}

const bankFrame = async (page: Page, id: string): Promise<Frame | undefined> => {
  for (const f of page.frames()) if (await f.locator(id).isVisible().catch(() => false)) return f;
  return undefined;
};
/** Answers on the bank's page of the 3-D Secure test, two frames deep. It slides in, and may miss the first click. */
async function answerBank(page: Page, answer: "authorize" | "fail", before?: () => Promise<void>) {
  const id = `#test-source-${answer}-3ds`;
  await expect.poll(async () => Boolean(await bankFrame(page, id)), { ...LONG, message: "the bank's page" }).toBe(true);
  await before?.();
  await expect(async () => {
    await (await bankFrame(page, id))?.locator(id).click({ timeout: 3000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
    expect(await bankFrame(page, id), "the bank's page is gone").toBeUndefined();
  }).toPass(LONG);
}

const done = (page: Page) => page.getByTestId("donate-done");
const secretOf = async (donor: Donor) => {
  const [pi] = await donor.payments();
  return pi!.client_secret!;
};
/** Opens Stripe's return address without the secret in any error message. */
async function comeBack(page: Page, status: string, secret: string) {
  await page.evaluate(([s, c]) => window.location.assign(`/podkrepa/blagodarim?payment_intent=${c!.split("_secret_")[0]}&payment_intent_client_secret=${c}&redirect_status=${s}`), [status, secret]);
  await page.waitForURL((u) => u.pathname === "/podkrepa/blagodarim" && !u.search.includes("secret"), LONG);
}

/** On /podkrepa/sprete: asks for the link and opens the one in the mail. */
async function openStopLink(page: Page, email: string, theme?: "light" | "dark") {
  await page.locator('main [name="email"]').fill(email);
  await page.locator('main form button[type="submit"]').click();
  await expect(page.getByTestId("stop-sent")).toBeVisible();
  let link = "";
  let html = "";
  await expect(() => {
    const mails = existsSync(DRY) ? readdirSync(DRY).filter((f) => f.endsWith("-mail.json")).map((f) => JSON.parse(readFileSync(path.join(DRY, f), "utf8")) as { to: string[]; text: string; html?: string }) : [];
    const mail = mails.find((m) => m.to.includes(email));
    link = /\/podkrepa\/sprete\?t=\S+/.exec(mail?.text ?? "")?.[0] ?? "";
    html = mail?.html ?? "";
    expect(link, "the mail with the link").toBeTruthy();
  }).toPass({ timeout: 30_000 });
  if (theme) {
    const letter = await page.context().newPage();
    await letter.emulateMedia({ colorScheme: theme });
    await letter.setViewportSize({ width: size() === "phone" ? 390 : 800, height: 700 });
    await letter.setContent(html);
    await expect(letter.getByRole("link", { name: "Спрете дарението" })).toHaveAttribute("href", /\/podkrepa\/sprete\?t=/);
    await shot(letter, "stop-letter", theme);
    await letter.close();
  }
  await page.goto(link);
  await hydrated(page);
}

const looks = (l: Locator) =>
  l.evaluate((el) => {
    const c = getComputedStyle(el);
    return {
      color: c.color,
      background: c.backgroundColor,
      border: `${c.borderTopWidth} ${c.borderTopStyle} ${c.borderTopColor}`,
      radius: c.borderTopLeftRadius,
      size: c.fontSize,
      weight: c.fontWeight,
      shadow: c.boxShadow,
      height: Math.round(el.getBoundingClientRect().height),
    };
  });

test.skip(!LOCAL, "only on the runner's own site: it pays (in the sandbox) and reads the mails it writes");

test("stripe/only-here: Stripe.js comes only with /podkrepa", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (r) => {
    if (/(^|\.)stripe\.(com|network)$/.test(new URL(r.url()).hostname)) asked.push(new URL(page.url()).pathname);
  });
  for (const p of ["/", "/aktove", "/problemi", "/za-proekta"]) {
    await page.goto(p);
    await hydrated(page);
    await page.waitForLoadState("networkidle").catch(() => undefined);
  }
  expect(asked).toEqual([]);
  await openForm(page);
  expect(asked.length).toBeGreaterThan(0);
});

for (const theme of ["light", "dark"] as const) {
  test.describe(theme, () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
    });

    test(`stripe/looks-${theme}: the card fields look like the site's own`, async ({ page }) => {
      // Stripe's frame takes fonts from https only: the same site under such an address
      await page.route(`${HTTPS}/**`, async (route, req) => {
        const url = req.url().replace(HTTPS, BASE_URL);
        await route.fulfill({ response: await route.fetch({ url, maxRedirects: 0 }) });
      });
      const refused: string[] = [];
      page.on("console", (m) => {
        // what Stripe.js does not take from our appearance; the word about `type` is its own, not ours
        if (/\[Stripe\.js\]|appearance/i.test(m.text()) && !m.text().includes("font property: type")) refused.push(m.text().slice(0, 300));
      });
      await openForm(page, HTTPS);
      const ours = page.locator('main [name="email"]');
      const theirs = fields(page).locator('[name="number"]');
      await shot(page, "form", theme);
      const compare = async (what: string, a: Locator, b: Locator, keys: (keyof Awaited<ReturnType<typeof looks>>)[]) => {
        const pickOf = async (l: Locator) => {
          const all = await looks(l);
          return Object.fromEntries(keys.map((k) => [k, all[k]]));
        };
        // both fade from one state to the next
        await page.waitForTimeout(400);
        const want = await pickOf(a);
        await expect.soft.poll(() => pickOf(b), what).toEqual(want);
      };
      await compare("field", ours, theirs, ["color", "background", "border", "radius", "size", "weight", "height"]);
      await compare("label", page.locator("label.k-label", { hasText: "Имейл" }), fields(page).locator("label").first(), ["color", "size", "weight"]);
      const faces = await theirs.evaluate(async (el) => {
        await document.fonts.ready;
        return { family: getComputedStyle(el).fontFamily, faces: [...document.fonts].map((f) => `${f.family} ${f.weight} ${f.status}`) };
      });
      console.log(`fonts in the frame: ${JSON.stringify(faces)}`);
      expect.soft(faces.family).toMatch(/^"?Sofia Sans/);
      expect.soft(faces.faces.filter((f) => /Sofia Sans.* loaded$/.test(f)).length, "Sofia Sans has come").toBeGreaterThan(0);

      await ours.focus();
      const own = await ours.evaluate((el) => getComputedStyle(el).outlineWidth);
      await expect.poll(async () => (await looks(ours)).border).not.toBe((await looks(theirs)).border);
      const border = (await looks(ours)).border;
      await theirs.click();
      await expect.soft.poll(async () => (await looks(theirs)).border, "focus: border").toBe(border);
      await expect.soft.poll(async () => (await looks(theirs)).shadow, "focus: ring").toMatch(new RegExp(`^rgba\\(.*0\\.45\\) 0px 0px 0px ${own}$`));
      await shot(page, "form-focus", theme);

      await fillCard(page, CARD.mistyped);
      await ours.fill("не е адрес");
      await give(page).click();
      const error = fields(page).locator('[role="alert"]').filter({ hasText: /[а-я]/i }).first();
      await expect(error).toBeVisible();
      console.log(`mistyped number: ${await error.textContent()}`);
      await expect(said(page).first()).toBeVisible();
      await compare("error", said(page).first(), error, ["color", "size", "weight"]);
      await compare("wrong field", ours, theirs, ["color", "border", "radius"]);
      await theirs.hover();
      await compare("wrong field under the pointer", ours, theirs, ["color", "border", "radius"]);
      await shot(page, "form-wrong", theme);

      await theirs.click();
      const ringed = new RegExp(`inset, rgba\\(.*0\\.45\\) 0px 0px 0px ${own}$|^rgba\\(.*0\\.45\\) 0px 0px 0px ${own}, .*inset$`);
      await expect.soft.poll(async () => (await looks(theirs)).shadow, "wrong and in focus").toMatch(ringed);
      expect.soft(refused.filter((t) => /appearance|unrecogni|unsupported|not (a )?(valid|supported)|selector/i.test(t)), "Stripe.js takes the whole appearance").toEqual([]);
      if (refused.length) console.log(`Stripe.js: ${refused.join(" | ")}`);

      // the reader changes the colours: the frame follows
      const before = (await looks(theirs)).background;
      await page.evaluate((t) => (document.documentElement.dataset.theme = t), theme === "light" ? "dark" : "light");
      await expect.poll(async () => (await looks(theirs)).background).not.toBe(before);
    });

    test(`stripe/once-${theme}: 10 € once, thanks, and the money is there`, async ({ page, donor }) => {
      await fillForm(page, donor, CARD.good);
      await shot(page, "form-filled", theme);
      await give(page).click();
      await expect(done(page)).toBeVisible(LONG);
      await expect(done(page)).toContainText(donor.email);
      await shot(page, "done-once", theme);
      const all = await donor.payments();
      expect(all).toHaveLength(1);
      expect(all[0]).toMatchObject({ status: "succeeded", amount: 1000, amount_received: 1000, currency: "eur", receipt_email: donor.email });

      // the same payment through Stripe's return address
      await comeBack(page, "succeeded", all[0]!.client_secret!);
      await expect(done(page)).toBeVisible();
      await shot(page, "return-done", theme);
    });

    test(`stripe/monthly-${theme}: 5 € a month, and the way to stop it`, async ({ page, donor }) => {
      await fillForm(page, donor, CARD.good, { plan: "monthly", euro: 5 });
      await give(page).click();
      await expect(done(page)).toBeVisible(LONG);
      await expect(done(page)).toContainText("всеки месец");
      await shot(page, "done-monthly", theme);
      await expect.poll(async () => (await donor.subscriptions()).map((s) => s.status), LONG).toEqual(["active"]);
      const [sub] = await donor.subscriptions();
      expect(sub!.items.data[0]!.price).toMatchObject({ unit_amount: 500, currency: "eur", recurring: { interval: "month" } });
      expect(sub!.default_payment_method, "the card is kept for next month").toBeTruthy();

      expect((await donor.payments()).map((p) => [p.status, p.amount]), "the receipt has an address").toEqual([["succeeded", 500]]);

      await done(page).locator('a[href="/podkrepa/sprete"]').click();
      await page.waitForURL("**/podkrepa/sprete");
      await openStopLink(page, donor.email, theme);
      await expect(page.locator("main")).toContainText(/5\s€ всеки месец/);
      await shot(page, "stop-ask", theme);
      expect((await donor.subscriptions())[0]!.cancel_at_period_end, "opening the link stops nothing").toBe(false);
      await page.locator("main button").first().click();
      await expect(page.getByTestId("stop-done")).toBeVisible(LONG);
      await shot(page, "stop-done", theme);
      const [after] = await donor.subscriptions();
      expect(after!.cancel_at_period_end || Boolean(after!.cancel_at) || after!.status === "canceled").toBe(true);
    });

    test(`stripe/declined-${theme}: a refused card, then a good one, on the same payment`, async ({ page, donor }) => {
      await fillForm(page, donor, CARD.declined);
      const words: string[] = [];
      for (const [name, number, about] of [
        ["declined", CARD.declined, /отказ|отхвърл/i],
        ["insufficient", CARD.poor, /средства|наличност/i],
        ["expired", CARD.expired, /изтек|валидност/i],
      ] as const) {
        if (name !== "declined") await fillCard(page, number);
        const n = donor.confirms.length;
        await give(page).click();
        await expect.poll(() => donor.confirms.length, LONG).toBeGreaterThan(n);
        await expect(give(page)).toBeEnabled(LONG);
        await expect(said(page)).toBeVisible();
        // the reason stands beside the field, once; under the card what it means for the money
        const reason = fields(page).locator('[role="alert"]').filter({ hasText: /[а-я]/i });
        await expect(reason).toHaveCount(1);
        const text = (await reason.textContent())!.trim();
        await expect(said(page)).toHaveText("Плащането не мина. Картата не е таксувана. Опитайте отново.");
        console.log(`${name}: ${text}`);
        words.push(text);
        expect.soft(text, name).toMatch(about);
        await shot(page, name, theme);
      }
      expect.soft(new Set(words).size, "each refusal has its own words").toBe(3);
      await fillCard(page, CARD.good);
      await give(page).click();
      await expect(done(page)).toBeVisible(LONG);
      const all = await donor.payments();
      expect(all.map((p) => p.status), "one payment from the first try to the last").toEqual(["succeeded"]);
      expect(new Set(donor.confirms).size).toBe(1);
    });

    test(`stripe/monthly-declined-${theme}: a refused card, then a good one, is one monthly donation`, async ({ page, donor }) => {
      await fillForm(page, donor, CARD.declined, { plan: "monthly", euro: 5 });
      await give(page).click();
      await expect(said(page)).toBeVisible(LONG);
      await expect(give(page)).toBeEnabled();
      await fillCard(page, CARD.good);
      await give(page).click();
      await expect(done(page)).toBeVisible(LONG);
      await expect.poll(async () => (await donor.subscriptions()).map((s) => s.status), LONG).toEqual(["active"]);
      expect(new Set(donor.confirms).size).toBe(1);
    });

    test(`stripe/secure-${theme}: the bank's confirmation, given`, async ({ page, donor }) => {
      await fillForm(page, donor, CARD.secure);
      await give(page).click();
      await answerBank(page, "authorize", () => shot(page, "bank", theme));
      await expect(done(page)).toBeVisible(LONG);
      expect((await donor.payments()).map((p) => p.status)).toEqual(["succeeded"]);
    });

    test(`stripe/secure-no-${theme}: the bank's confirmation, refused`, async ({ page, donor }) => {
      await fillForm(page, donor, CARD.secure);
      await give(page).click();
      await answerBank(page, "fail");
      await expect(said(page)).toBeVisible(LONG);
      console.log(`confirmation refused: ${await said(page).textContent()}`);
      await expect(said(page)).toContainText(/[а-я]/i);
      await expect(give(page)).toBeEnabled();
      await shot(page, "bank-refused", theme);
      expect((await donor.payments()).map((p) => p.status)).toEqual(["requires_payment_method"]);

      // the bank's own page would come back here; an address that says „paid“ does not make it so
      await comeBack(page, "succeeded", await secretOf(donor));
      await expect(page.getByTestId("donate-failed")).toBeVisible(LONG);
      await shot(page, "return-failed", theme);
    });

    test(`stripe/double-${theme}: a double click pays once`, async ({ page, donor }) => {
      await fillForm(page, donor, CARD.good);
      await give(page).dblclick();
      await expect(done(page)).toBeVisible(LONG);
      expect((await donor.payments()).map((p) => p.status)).toEqual(["succeeded"]);
      expect(donor.confirms).toHaveLength(1);
    });

    test(`stripe/unknown-${theme}: paid, but the answer was lost`, async ({ page, donor }) => {
      await fillForm(page, donor, CARD.good);
      // the bank takes the money, then the connection drops
      let paid = 0;
      await page.context().route(CONFIRM, async (route) => {
        if (!paid++) await route.fetch();
        await route.abort("connectionreset");
      });
      const ask = /\/v1\/payment_intents\/pi_\w+(\?|$)/;
      await page.context().route(ask, (route) => route.abort("connectionreset"));
      await give(page).click();
      const unknown = page.getByTestId("payment-unknown");
      await expect(unknown).toBeVisible(LONG);
      await expect(page.getByTestId("donate-form")).toHaveCount(0);
      await expect(unknown.getByRole("button")).toHaveText("Проверете плащането");
      await shot(page, "unknown", theme);
      await page.reload();
      await hydrated(page);
      await expect(unknown, "a reload does not offer a second payment").toBeVisible();
      await expect(page.getByTestId("donate-form")).toHaveCount(0);
      await page.context().unroute(ask);
      await page.context().unroute(CONFIRM);
      await unknown.getByRole("button").click();
      await expect(done(page)).toBeVisible(LONG);
      expect((await donor.payments()).map((p) => p.status)).toEqual(["succeeded"]);
    });
  });
}

// how it goes on, whatever the colours

test("stripe/again: a second donation is a new payment, in new card fields", async ({ page, donor }) => {
  await fillForm(page, donor, CARD.good);
  await give(page).click();
  await expect(done(page)).toBeVisible(LONG);
  await done(page).getByRole("button", { name: "Дарете отново" }).click();
  await expect(fields(page).locator('[name="number"]')).toHaveValue("", LONG);
  await expect(give(page)).toBeEnabled(LONG);
  await page.locator('main [name="picked"][value="25"]').check();
  await page.locator('main [name="email"]').fill(donor.email);
  await fillCard(page, CARD.good);
  await give(page).click();
  await expect(done(page)).toContainText(/25\s€/, LONG);
  expect((await donor.payments()).map((p) => [p.status, p.amount]).sort()).toEqual([["succeeded", 1000], ["succeeded", 2500]]);
});

test("stripe/other-amount: 12,50 € typed, after a reload", async ({ page, donor }) => {
  await openForm(page);
  await page.reload();
  await fillForm(page, donor, CARD.good);
  await page.locator('main [name="amount"]').fill("12,50");
  await expect(give(page)).toHaveText(/12,50\s€/);
  await give(page).click();
  await expect(done(page)).toContainText(/12,50\s€/, LONG);
  expect((await donor.payments()).map((p) => [p.status, p.amount])).toEqual([["succeeded", 1250]]);
});

test("stripe/lost: the confirmation never reached Stripe, and the same payment can be tried again", async ({ page, donor }) => {
  await fillForm(page, donor, CARD.good);
  await page.context().route(CONFIRM, (route) => route.abort("connectionreset"));
  await give(page).click();
  await expect(said(page)).toBeVisible(LONG);
  console.log(`never reached: ${await said(page).textContent()}`);
  await expect(give(page)).toBeEnabled();
  await page.context().unroute(CONFIRM);
  await give(page).click();
  await expect(done(page)).toBeVisible(LONG);
  expect((await donor.payments()).map((p) => p.status)).toEqual(["succeeded"]);
});

test("stripe/interrupted: a reload while the bank waits asks about that payment, not for a new one", async ({ page, donor }) => {
  await fillForm(page, donor, CARD.secure);
  await give(page).click();
  await expect.poll(async () => Boolean(await bankFrame(page, "#test-source-authorize-3ds")), LONG).toBe(true);
  await page.reload();
  await hydrated(page);
  const unknown = page.getByTestId("payment-unknown");
  await expect(unknown).toBeVisible();
  await expect(page.getByTestId("donate-form")).toHaveCount(0);
  await unknown.getByRole("button").click();
  await answerBank(page, "authorize");
  await expect(done(page)).toBeVisible(LONG);
  expect((await donor.payments()).map((p) => p.status)).toEqual(["succeeded"]);
});

test("stripe/secure-closed: the bank's page closed without an answer charges nothing", async ({ page, donor }) => {
  await fillForm(page, donor, CARD.secure);
  await give(page).click();
  await expect.poll(async () => Boolean(await bankFrame(page, "#test-source-authorize-3ds")), LONG).toBe(true);
  await page.waitForTimeout(1500);
  const close = page.frames().map((f) => f.getByText(/^\s*отмяна\s*$/i));
  for (const c of close) if (await c.first().isVisible().catch(() => false)) await c.first().click();
  const end = said(page).or(page.getByTestId("payment-unknown"));
  await expect(end).toBeVisible(LONG);
  console.log(`closed: ${await end.textContent()}`);
  await shot(page, "bank-closed", "light");
  await expect(said(page), "nothing was paid, so the form is there to try again").toBeVisible();
  expect((await donor.payments()).map((p) => p.amount_received)).toEqual([0]);
});

test("stripe/monthly-secure: a card that asks for confirmation, every month", async ({ page, donor }) => {
  await fillForm(page, donor, CARD.secure, { plan: "monthly", euro: 5 });
  await give(page).click();
  await answerBank(page, "authorize");
  await expect(done(page)).toBeVisible(LONG);
  await expect.poll(async () => (await donor.subscriptions()).map((s) => s.status), LONG).toEqual(["active"]);
});

test("stripe/stop-mixed-case: an address typed with capitals is found in small letters", async ({ page, donor }) => {
  const typed = donor.email.replace("proba", "Proba").replace("example", "Example");
  await fillForm(page, { ...donor, email: typed }, CARD.good, { plan: "monthly", euro: 5 });
  await give(page).click();
  await expect(done(page)).toBeVisible(LONG);
  await expect.poll(async () => (await donor.subscriptions()).map((s) => s.status), LONG).toEqual(["active"]);
  await page.goto("/podkrepa/sprete");
  await hydrated(page);
  await openStopLink(page, donor.email);
  await page.locator("main button").first().click();
  await expect(page.getByTestId("stop-done")).toBeVisible(LONG);
  expect((await donor.subscriptions()).map((s) => s.cancel_at_period_end)).toEqual([true]);
});

test("stripe/stop-past-due: a monthly donation whose payment failed ends at once", async ({ page, donor }) => {
  await fillForm(page, donor, CARD.good, { plan: "monthly", euro: 5 });
  await give(page).click();
  await expect(done(page)).toBeVisible(LONG);
  await expect.poll(async () => (await donor.subscriptions()).map((s) => s.status), LONG).toEqual(["active"]);
  const [sub] = await donor.subscriptions();
  // the next month comes now, with a card that is refused
  const bad = await api().paymentMethods.attach("pm_card_chargeCustomerFail", { customer: sub!.customer as string });
  await api().subscriptions.update(sub!.id, { default_payment_method: bad.id });
  await api().subscriptions.update(sub!.id, { billing_cycle_anchor: { type: "now" }, proration_behavior: "none", payment_behavior: "allow_incomplete" });
  const list = async () => (await api().invoices.list({ subscription: sub!.id })).data;
  await expect.poll(async () => (await list()).length, { ...LONG, message: "the next month's invoice" }).toBe(2);
  const next = (await list()).find((i) => i.status === "draft" || i.status === "open");
  console.log(`next month: ${(await list()).map((i) => `${i.billing_reason} ${i.status} due=${i.amount_due} attempts=${i.attempt_count}`).join("; ")}`);
  // Stripe leaves a renewal's invoice as a draft for an hour before it charges: not here
  if (next?.status === "draft") await api().invoices.finalizeInvoice(next.id!, { auto_advance: true });
  if (next && !next.attempt_count) await api().invoices.pay(next.id!).catch((e: { code?: string }) => console.log(`next month refused: ${e.code}`));
  await expect.poll(async () => (await donor.subscriptions()).map((s) => s.status), LONG).toEqual(["past_due"]);

  await page.goto("/podkrepa/sprete");
  await hydrated(page);
  await openStopLink(page, donor.email);
  await expect(page.locator("main")).toContainText(/5\s€ всеки месец/);
  await expect(page.locator("main"), "this month is not paid").not.toContainText("Платено до");
  await shot(page, "stop-ask-past-due", "light");
  await page.locator("main button").first().click();
  await expect(page.getByTestId("stop-done")).toBeVisible(LONG);
  await expect(page.getByTestId("stop-done")).not.toContainText(/\d{2}\.\d{2}\.\d{4}/);
  await shot(page, "stop-done-past-due", "light");
  expect((await donor.subscriptions()).map((s) => s.status)).toEqual(["canceled"]);
  const { data } = await api().invoices.list({ subscription: sub!.id });
  console.log(`invoices after stopping: ${data.map((i) => `${i.status} auto_advance=${i.auto_advance} next=${i.next_payment_attempt}`).join("; ")}`);
  for (const i of data) if (i.status === "open") expect([i.auto_advance, i.next_payment_attempt], "Stripe does not try again").toEqual([false, null]);
});

test("stripe/return-claimed: an address that only says „paid“ thanks nobody", async ({ page, donor }) => {
  await page.goto("/podkrepa/blagodarim?redirect_status=succeeded");
  await expect(page).toHaveURL(/\/podkrepa$/);
  const made = await api().paymentIntents.create({ amount: 1000, currency: "eur", allowed_payment_method_types: ["card"], receipt_email: donor.email });
  await page.goto(`/podkrepa/blagodarim?redirect_status=succeeded&payment_intent=${made.id}&payment_intent_client_secret=${made.id}_secret_nope`);
  await expect(page, "not that payment's secret").toHaveURL(/\/podkrepa$/);
  await expect(done(page)).toHaveCount(0);
  await comeBack(page, "succeeded", made.client_secret!);
  await expect(page.getByTestId("donate-failed"), "never paid, whatever the address says").toBeVisible(LONG);
});

test("stripe/mistyped: a wrong number is said once, beside it, and starts no payment", async ({ page, donor }) => {
  await fillForm(page, donor, CARD.mistyped);
  await give(page).click();
  await expect(fields(page).locator('[role="alert"]').filter({ hasText: /[а-я]/i })).toHaveCount(1);
  await expect(give(page)).toBeEnabled();
  await expect(said(page)).toHaveCount(0);
  await shot(page, "mistyped", "light");
  expect(await donor.payments()).toEqual([]);
});
