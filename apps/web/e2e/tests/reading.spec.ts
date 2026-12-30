// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Page } from "@playwright/test";
import { LOCAL, withKey } from "../env.ts";
import { expect, open, test } from "../fixtures.ts";
import { hooks } from "../hooks.ts";
import { DECLINED, stopToken, stubStripe } from "../mocks.ts";

/** The reading pages: /rechnik, /metodologia, /danni and the donation on /podkrepa. */

// --- the dictionary ------------------------------------------------------------------------------

const word = (page: Page, id: string) => page.locator(`main [id="${id}"]`);

test("reading/terms: the foot of a page leads to the terms and to what we keep", async ({ page }) => {
  for (const href of ["/usloviya", "/poveritelnost"]) {
    await open(page, "/danni");
    await page.locator(`footer a[href="${href}"]`).click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.locator('main a[href^="mailto:"]').first()).toBeVisible();
  }
});

test("reading/glossary-search: typing leaves only the words that match, and says how many", async ({ page }) => {
  await open(page, "/rechnik");
  const all = await page.locator("main [data-term]:visible").count();
  expect(all).toBeGreaterThan(80);
  await page.locator('main [name="duma"]').fill("алинея");
  await expect(word(page, "alineya")).toBeVisible();
  await expect(word(page, "kep")).toBeHidden();
  await expect(page.locator("main [data-group]:visible h2").first()).toBeVisible();
  const left = await page.locator("main [data-term]:visible").count();
  await expect(page.locator('main [role="status"]').filter({ hasText: /\S/ }).first()).toContainText(String(left));
  await page.locator('main [name="duma"]').fill("");
  await expect(page.locator("main [data-term]:visible")).toHaveCount(all);
});

test("reading/glossary-empty: a word it does not have is said, with a way on", async ({ page }) => {
  await open(page, "/rechnik");
  await page.locator('main [name="duma"]').fill("ксилофон");
  await expect(hooks.empty(page)).toBeVisible();
  await expect(hooks.empty(page).locator('a[href^="/tarsene?q="]')).toBeVisible();
  await hooks.empty(page).getByRole("button").click();
  await expect(word(page, "kep")).toBeVisible();
});

test("reading/glossary-anchor: a word has an address, also when the search has hidden it", async ({ page }) => {
  await open(page, "/rechnik#kep");
  await expect(word(page, "kep")).toBeInViewport();
  await page.locator('main [name="duma"]').fill("алинея");
  await expect(word(page, "kep")).toBeHidden();
  await page.evaluate(() => void (window.location.hash = "#alineya"));
  await page.evaluate(() => void (window.location.hash = "#kep"));
  await expect(word(page, "kep")).toBeInViewport();
});

// --- how we check --------------------------------------------------------------------------------

test("reading/method: the example leads to a real problem, and every section has its address", async ({ page, request }) => {
  await open(page, "/metodologia");
  const example = await page.locator('#stapki a[href^="/nahodka/"]').first().getAttribute("href");
  expect((await request.get(example!)).status()).toBe(200);
  for (const id of ["stapki", "niva", "ii", "dokazano", "vidove", "umishleni", "popravki"]) await expect(page.locator(`main [id="${id}"]`), id).toBeAttached();
});

test("reading/corrections: an old correction opens from its address", async ({ page }) => {
  await open(page, "/metodologia");
  const older = page.locator('#popravki details li[id^="C-"]').last();
  await expect(older).toBeHidden();
  const id = await older.getAttribute("id");
  await open(page, `/metodologia?x=1#${id}`);
  await expect(page.locator(`main [id="${id}"]`)).toBeVisible();
  await expect(page.locator(`main [id="${id}"]`)).toBeInViewport();
});

// --- the data ------------------------------------------------------------------------------------

test("reading/data-examples: the addresses in the examples answer", async ({ page, request, baseURL }) => {
  await open(page, "/danni");
  const texts = await page.getByTestId("example").allInnerTexts();
  const urls = [...new Set(texts.flatMap((t) => t.match(/https?:\/\/[^\s"'\\]+/g) ?? []))].filter((u) => /\/api\/v1\//.test(u));
  expect(urls.length).toBeGreaterThan(0);
  for (const u of urls) {
    const at = new URL(u);
    // `curl -G` with its --data-urlencode parts: the values are beside the address
    const args = texts.find((t) => t.includes(u))!.matchAll(/--data-urlencode\s+"([^=]+)=([^"]*)"/g);
    for (const [, k, v] of args) at.searchParams.set(k!, v!);
    const res = await request.get(new URL(at.pathname + at.search, baseURL).href, { headers: withKey() });
    expect(res.status(), at.href).toBe(200);
  }
});

test("reading/data-closed: the data in bulk is not there for just anyone; the Word add-in checks with a credential", async ({ request }) => {
  for (const p of ["/api/v1/index.json", "/api/v1/graph.json", "/api/v1/acts/zzd.json", "/llms-full.txt", "/akt/zzd.md", "/md/bg/akt/zzd"]) {
    expect((await request.get(p)).status(), p).toBe(404);
    expect((await request.get(p, { headers: { "X-Api-Key": "kn_none" } })).status(), p).toBe(p.startsWith("/api/") ? 401 : 404);
    expect((await request.get(p, { headers: withKey() })).status(), p).toBe(200);
  }
  const headers = { Origin: "https://kgnaddinjmmj.z1.web.core.windows.net" };
  const check = await request.get(`/api/v1/check?${new URLSearchParams({ q: "чл. 45 от ЗЗД" })}`, { headers });
  const decree = await request.post("/api/v1/check-decree", { headers, data: { text: "чл. 45 от ЗЗД" } });
  const withCheck = await request.get(`/api/v1/check?${new URLSearchParams({ q: "чл. 45 от ЗЗД" })}`, { headers: { ...headers, ...withKey() } });
  const withDecree = await request.post("/api/v1/check-decree", { headers: { ...headers, ...withKey() }, data: { text: "чл. 45 от ЗЗД" } });
  for (const [res, status] of [[check, 401], [decree, 401], [withCheck, 200], [withDecree, 200]] as const) {
    expect(res.status()).toBe(status);
    expect(res.headers()["access-control-allow-origin"]).toBe("*");
  }
});

test("reading/pages-budget: far more pages of acts than a person opens, and the site asks to wait", async ({ request }) => {
  test.skip(!LOCAL, "would use up the runner's own budget on a real site");
  // an address of its own: on the runner nothing stands before the site, so it is the one counted
  const headers = { "X-Forwarded-For": `203.0.113.${1 + Math.floor(Math.random() * 250)}` };
  const all = await Promise.all(Array.from({ length: 70 }, () => request.get("/akt/zzd/chast/1", { headers, maxRedirects: 0 })));
  const last = all.find((r) => r.status() === 429)!;
  expect(last, "one of 70 in a minute is refused").toBeTruthy();
  expect(all.filter((r) => r.status() !== 429).length).toBeGreaterThanOrEqual(60);
  expect(Number(last.headers()["retry-after"])).toBeGreaterThan(0);
  expect(await last.text()).toContain("Твърде много страници");
  expect((await request.get("/aktove", { headers })).status()).toBe(200);
});

test("reading/data-key-browser: a page of another origin may send a key; asking whether it may is never counted", async ({ request }) => {
  const headers = { Origin: "https://word.koigonapisa.bg", "X-Forwarded-For": `198.51.100.${1 + Math.floor(Math.random() * 250)}` };
  const preflight = { ...headers, "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "authorization,content-type,x-api-key" };
  // more often than any budget of the graph allows, then every other kind of address
  const paths = [...Array<string>(4).fill("/api/v1/graph.json"), "/api/v1/check", "/api/v1/check-decree", "/api/v1/search", "/api/v1/index.json", "/api/v1/acts/zzd.json", "/mcp"];
  for (const p of paths) {
    const res = await request.fetch(p, { method: "OPTIONS", headers: preflight });
    expect(res.ok(), `${p}: ${res.status()}`).toBe(true);
    expect(res.headers()["access-control-allow-origin"], p).toBe("*");
    const allowed = res.headers()["access-control-allow-headers"]!.toLowerCase().split(/,\s*/);
    for (const h of ["authorization", "x-api-key", "content-type"]) expect(allowed, p).toContain(h);
  }
  // a refusal can be read there too: without the header the browser would hide why
  for (const p of ["/api/v1/check?q=x"]) {
    const res = await request.get(p, { headers: { ...headers, Authorization: "Bearer kn_none" } });
    expect(res.status(), p).toBe(401);
    expect(res.headers()["access-control-allow-origin"], p).toBe("*");
  }
});

test("reading/data-copy: an example is copied as it stands", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await open(page, "/danni");
  const example = page.getByTestId("example").first();
  await example.getByRole("button").first().click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe((await example.locator("code, pre").first().innerText()).trim());
});

// --- the donation --------------------------------------------------------------------------------

const SECRET = "pi_e2e_secret_e2e";
const send = (page: Page) => page.locator('main form:has([name="email"]) button[type="submit"]').first();
const confirmed = (page: Page) => page.evaluate(() => (window as unknown as { e2eConfirmed: number }).e2eConfirmed);

/** Opens the form with Stripe's answers chosen, and answers in the server's place; gives what was asked of it. */
async function donation(page: Page, answers: Parameters<typeof stubStripe>[1] = {}) {
  await stubStripe(page, answers);
  const asked: { plan: string; amount: number; email: string; attempt: string }[] = [];
  await page.route("**/api/donate/intent", (route, req) => {
    asked.push(req.postDataJSON());
    return route.fulfill({ json: { clientSecret: SECRET } });
  });
  await open(page, "/podkrepa");
  await page.locator('main [name="email"]').fill("proba@example.invalid");
  return asked;
}

test.describe("the donation", () => {
  test.beforeEach(({ site }) => test.skip(!site.features.support, "switched off here"));

  test("reading/donate-once: the amount, the e-mail and thanks", async ({ page }) => {
    const asked = await donation(page);
    await page.locator('main [name="amount"]').fill("12,50");
    await expect(send(page)).toContainText("12,50");
    await send(page).click();
    const done = page.getByTestId("donate-done");
    await expect(done).toContainText("12,50");
    await expect(done).toContainText("proba@example.invalid");
    await expect(done.locator(":focus")).toBeVisible();
    expect(asked).toMatchObject([{ plan: "once", amount: 12.5, email: "proba@example.invalid" }]);
    // the next donation is a new one
    await done.getByRole("button").click();
    await page.locator('main [name="email"]').fill("proba@example.invalid");
    await send(page).click();
    await expect(done).toBeVisible();
    expect(asked[1]!.attempt).not.toBe(asked[0]!.attempt);
  });

  test("reading/donate-monthly: says it is every month, and how to stop", async ({ page, site }) => {
    const asked = await donation(page);
    await page.locator('main [name="plan"][value="monthly"]').check({ force: true });
    await page.locator('main [name="picked"][value="25"]').check({ force: true });
    await expect(send(page)).toContainText("всеки месец");
    await send(page).click();
    await expect(page.getByTestId("donate-done")).toContainText("всеки месец");
    if (site.features.stop) await expect(page.getByTestId("donate-done").locator('a[href="/podkrepa/sprete"]')).toBeVisible();
    expect(asked).toMatchObject([{ plan: "monthly", amount: 25 }]);
  });

  test("reading/donate-amount: an amount out of bounds is named beside its field", async ({ page }) => {
    const asked = await donation(page);
    await page.locator('main [name="amount"]').fill("0,5");
    await send(page).click();
    await expect(page.locator('main [name="amount"]')).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator('main [name="amount"]')).toBeFocused();
    expect(asked).toHaveLength(0);
  });

  test("reading/donate-declined: the bank's words, the form as it was, the same try again", async ({ page }) => {
    const asked = await donation(page, { confirm: "declined" });
    await send(page).click();
    await expect(hooks.error(hooks.main(page))).toContainText(DECLINED);
    await expect(page.locator('main [name="email"]')).toHaveValue("proba@example.invalid");
    await send(page).click();
    await expect.poll(() => asked.length).toBe(2);
    expect(asked[1]!.attempt).toBe(asked[0]!.attempt);
  });

  test("reading/donate-unknown: no second payment while the first may have gone through", async ({ page }) => {
    test.slow();
    const asked = await donation(page, { confirm: "lost", retrieve: "lost" });
    await send(page).click();
    const unknown = page.getByTestId("payment-unknown");
    await expect(unknown).toBeVisible({ timeout: 15_000 });
    await expect(send(page)).toHaveCount(0);
    await unknown.getByRole("button").click();
    await expect(hooks.error(unknown)).toBeVisible({ timeout: 15_000 });
    expect(await confirmed(page)).toBe(1);
    // a reload still asks about that payment, and now Stripe answers
    await stubStripe(page, { retrieve: "succeeded" });
    await page.reload();
    await expect(send(page)).toHaveCount(0);
    await unknown.getByRole("button").click();
    await expect(page.getByTestId("donate-done")).toBeVisible();
    expect(asked).toHaveLength(1);
  });

  test("reading/donate-processing: a payment the bank still works on is not thanks yet", async ({ page }) => {
    await donation(page, { confirm: "processing" });
    await send(page).click();
    await expect(page.getByTestId("donate-done")).toContainText("Не плащайте втори път");
  });

  test("reading/donate-load: card fields that do not come are said, and can be tried again", async ({ page }) => {
    await page.clock.install();
    await stubStripe(page, { fields: "never" });
    await open(page, "/podkrepa");
    await expect(hooks.pending(hooks.main(page))).toBeVisible();
    await expect(send(page)).toBeDisabled();
    await page.clock.runFor(11_000);
    await expect(hooks.error(hooks.main(page))).toBeVisible();
    await hooks.retry(hooks.main(page)).click();
    await expect(hooks.pending(hooks.main(page))).toBeVisible();
  });

  test("reading/donate-return: Stripe's own answer wins over the address, and the secret leaves it", async ({ page }) => {
    test.skip(!LOCAL, "a deployed site asks the real Stripe, which has no such payment");
    await stubStripe(page, { retrieve: "requires_payment_method" });
    await page.goto(`/podkrepa/blagodarim?redirect_status=succeeded&payment_intent=pi_e2e&payment_intent_client_secret=${SECRET}`);
    await expect(page.getByTestId("donate-failed")).toBeVisible();
    expect(page.url()).not.toContain("secret");
    await page.getByTestId("donate-failed").locator('a[href="/podkrepa"]').click();
    await expect(send(page)).toBeVisible();
  });

  test("reading/donate-return-unknown: an unfinished confirmation can only be asked about", async ({ page }) => {
    test.skip(!LOCAL, "a deployed site asks the real Stripe, which has no such payment");
    await stubStripe(page, { retrieve: "processing" });
    await page.goto(`/podkrepa/blagodarim?redirect_status=succeeded&payment_intent=pi_e2e&payment_intent_client_secret=${SECRET}`);
    await expect(page.getByTestId("payment-unknown").or(page.getByTestId("donate-done"))).toBeVisible();
  });
});

// --- stopping a monthly donation -----------------------------------------------------------------

test.describe("stopping a donation", () => {
  test.beforeEach(({ site }) => test.skip(!site.features.stop, "switched off here"));

  test("reading/stop-link: /podkrepa leads to it", async ({ page, site }) => {
    test.skip(!site.features.support, "switched off here");
    await open(page, "/podkrepa");
    await expect(page.locator('main a[href="/podkrepa/sprete"]')).toBeVisible();
  });

  test("reading/stop-expired: an old link says so and offers a new one", async ({ page }) => {
    await page.goto("/podkrepa/sprete?t=star");
    await page.getByTestId("stop-expired").locator('a[href="/podkrepa/sprete"]').click();
    await expect(page.locator('main [name="email"]')).toBeVisible();
  });

  test("reading/stop-confirm: opening the link stops nothing; one button does, and a failure keeps it", async ({ page }) => {
    test.skip(!LOCAL, "needs the runner's own secret");
    let hits = 0;
    await page.route("**/api/donate/cancel/confirm", (route) => (++hits === 1 ? route.fulfill({ status: 502, json: { error: "stripe" } }) : route.fulfill({ json: { ok: true, until: "2027-01-15" } })));
    await open(page, `/podkrepa/sprete?t=${stopToken()}`);
    const stop = page.locator("main button").first();
    expect(hits).toBe(0);
    await stop.click();
    await hooks.retry(hooks.main(page)).click();
    await expect(page.getByTestId("stop-done")).toContainText("15.01.2027");
    expect(hits).toBe(2);
  });
});
