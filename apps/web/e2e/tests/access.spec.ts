// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { APIRequestContext, Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { LOCAL, withKey } from "../env.ts";
import { expect, open, test } from "../fixtures.ts";
import { hooks } from "../hooks.ts";
import { codeFor, signIn } from "../people.ts";
import bg from "../../messages/bg.json" with { type: "json" };

/** Who may use the paid features (docs/ACCESS.md): an invite code, the link of an application, what is refused. */
test.skip(!LOCAL, "writes: only on the runner's own site");

/** TEST_HOOK_SECRET of scripts/serve.sh. */
const hook = async (request: APIRequestContext, op: string, data: object = {}) =>
  request.post(`/api/test/${op}`, { headers: { "X-Test-Secret": "e2e-only-hook-not-a-secret-0000000000000" }, data });
const button = (page: Page, name: string) => page.locator("main").getByRole("button", { name, exact: true });
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const check = `/api/v1/check?${new URLSearchParams({ q: "чл. 45 от ЗЗД" })}`;
interface Started { device_code: string; user_code: string; verification_uri_complete: string }
const begin = async (request: APIRequestContext, client = "word") => (await (await request.post("/api/v1/device/start", { data: { client, label: "Проба" } })).json()) as Started;
const take = (request: APIRequestContext, s: Started) => request.post("/api/v1/device/token", { data: { device_code: s.device_code } });
const token = async (request: APIRequestContext, s: Started) => ((await (await take(request, s)).json()) as { access_token: string }).access_token;
const sound = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => v.id)).toEqual([]);
};

const PASSWORD = "вярна парола 42";
/** From /vlizane to a new profile. */
async function signUp(page: Page): Promise<string> {
  const email = `proba-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.invalid`;
  await page.locator("main").getByRole("link", { name: bg.signin.create }).click();
  await expect(page).toHaveURL(/vid=nov/);
  await page.locator('main [name="email"]').fill(email);
  await page.locator('main [name="password"]').fill(PASSWORD);
  await button(page, bg.signin.create).click();
  const code = page.locator('main [name="code"]');
  await expect(code).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => codeFor(email)).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  await code.fill(codeFor(email));
  await button(page, bg.signin.confirm).click();
  return email;
}

test("access/stranger: a new person makes a profile with an e-mail, confirms Word and checks", async ({ page, request }) => {
  test.slow();
  const s = await begin(request);
  await open(page, new URL(s.verification_uri_complete).pathname + new URL(s.verification_uri_complete).search);
  await expect(page).toHaveURL(/\/vlizane\?/);
  await sound(page);
  await signUp(page);
  // back at the application's code, and nobody asks for another one
  await expect(page).toHaveURL(new RegExp(`/svurzhi\\?code=${s.user_code}$`), { timeout: 20_000 });
  await expect(page.locator("main")).toContainText(s.user_code);
  await expect(page.locator('main [name="code"]')).toHaveCount(0);
  await button(page, bg.access.connect).click();
  await expect(page.locator("main").getByRole("status")).toContainText(bg.account.note.connected);
  const t = await token(request, s);
  expect(await (await request.get("/api/v1/me", { headers: bearer(t) })).json()).toMatchObject({ access: true, plan: "free" });
  expect((await request.get(check, { headers: bearer(t) })).status()).toBe(200);
  expect((await request.post("/mcp", { headers: { Accept: "application/json, text/event-stream", ...bearer(t) }, data: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} } })).status()).toBe(403);
});

test("access/whole-way: somebody without access confirms Word with an invite code, and ends it from the profile", async ({ page, request }, info) => {
  test.slow();
  await signIn(page.context(), `00000000f${info.retry + (info.project.name === "mobile" ? 5 : 0)}`, { lawyer: false, access: false });
  const s = await begin(request);
  expect((await take(request, s)).status()).toBe(428);
  await open(page, new URL(s.verification_uri_complete).pathname + new URL(s.verification_uri_complete).search);

  // no access yet: the page asks for the code
  const field = page.locator('main [name="code"]');
  await expect(field).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("main")).toContainText(bg.access.first);
  await expect(field).toHaveValue("");
  await field.fill("AAAA-AAAA-AAAA-AAAA");
  await button(page, bg.access.redeem).click();
  await expect(page.locator("main")).toContainText(bg.account.note.badCode);
  await sound(page);
  const { code } = (await (await hook(request, "invite")).json()) as { code: string };
  await field.fill(code.toLowerCase());
  await button(page, bg.access.redeem).click();

  await expect(page.locator("main")).toContainText(s.user_code);
  await expect(page.locator("main")).toContainText("Word");
  await sound(page);
  await button(page, bg.access.connect).click();
  await expect(page.locator("main").getByRole("status")).toContainText(bg.account.note.connected);

  const t = await token(request, s);
  const me = await request.get("/api/v1/me", { headers: bearer(t) });
  expect(await me.json()).toMatchObject({ access: true, plan: "invite", limits: { per_minute: 600 } });
  expect((await request.get(check, { headers: bearer(t) })).status()).toBe(200);
  expect((await request.get("/api/v1/index.json", { headers: bearer(t) })).status()).toBe(200);
  expect((await request.get("/api/v1/graph.json", { headers: bearer(t) })).status()).toBe(404);

  await open(page, "/dostup");
  await expect(page.locator("main")).toContainText(bg.access.have);
  await hooks.accountOpen(page).click();
  const row = hooks.dialog(page).getByTestId("device");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Word, Проба");
  await row.getByRole("button").click();
  await expect(row).toHaveCount(0);
  expect((await request.get("/api/v1/me", { headers: bearer(t) })).status()).toBe(401);
  expect((await take(request, s)).status()).toBe(410);
});

test("access/mixed-codes: the application's code typed for the invite code is told apart, and kept for the next step", async ({ page, request }, info) => {
  // its own for each try: an account that was just read is remembered
  await signIn(page.context(), `00000000d${info.retry + (info.project.name === "mobile" ? 5 : 0)}`, { lawyer: false, access: false });
  const s = await begin(request, "gdocs");
  await open(page, "/dostup");
  const field = page.locator('main [name="code"]');
  await field.fill(s.user_code.toLowerCase());
  await button(page, bg.access.redeem).click();
  await expect(page.locator("main")).toContainText(bg.access.notInvite);
  await expect(page.locator("main")).not.toContainText(bg.account.note.badCode);
  await sound(page);
  const { code } = (await (await hook(request, "invite")).json()) as { code: string };
  await field.fill(code);
  await button(page, bg.access.redeem).click();
  await expect(page).toHaveURL(new RegExp(`/svurzhi\\?code=${s.user_code}$`));
  await expect(page.locator("main")).toContainText(s.user_code);
  await button(page, bg.access.connect).click();
  await expect(page.locator("main").getByRole("status")).toContainText(bg.account.note.connected);
  expect((await take(request, s)).status()).toBe(200);
});

test("access/signed-out: signing in comes first, and the application's code is still there after it", async ({ page, request }) => {
  const email = `outlook-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.invalid`;
  expect((await hook(request, "review", { email, password: PASSWORD })).status()).toBe(200);
  const s = await begin(request, "outlook");
  await open(page, `/dostup?code=${s.user_code}`);
  await expect(page).toHaveURL(/\/vlizane\?/);
  await page.locator('main [name="email"]').fill(email);
  await page.locator('main [name="password"]').fill("не е тази парола");
  await button(page, bg.signin.signIn).click();
  await expect(page.locator("main")).toContainText(bg.signin.errors["bad-login"]);
  await page.locator('main [name="password"]').fill(PASSWORD);
  await button(page, bg.signin.signIn).click();
  await expect(page).toHaveURL(new RegExp(`/svurzhi\\?code=${s.user_code}$`), { timeout: 20_000 });
  await expect(page.locator("main")).toContainText("Outlook");
  await expect(page.locator("main")).toContainText(s.user_code);
  expect(page.url()).not.toContain("example");
});

test("access/typed-code: the code can be typed, and an old one says so", async ({ page, request }) => {
  await signIn(page.context(), "00000000e1", { lawyer: false, access: true });
  const s = await begin(request, "extension");
  await open(page, "/svurzhi");
  await page.locator('main [name="code"]').fill("AAAA-AAAA");
  await button(page, bg.access.next).click();
  await expect(page.locator("main")).toContainText(bg.access.old);
  await page.locator('main [name="code"]').fill(s.user_code.toLowerCase().replace("-", " "));
  await button(page, bg.access.next).click();
  await expect(page.locator("main")).toContainText(bg.account.client.extension);
  await button(page, bg.access.connect).click();
  await expect(page.locator("main").getByRole("status")).toContainText(bg.account.note.connected);
  expect((await take(request, s)).status()).toBe(200);
});

test("access/matrix: who gets what from the checks and /mcp", async ({ request }) => {
  const mcp = (headers: Record<string, string>) => request.post("/mcp", { headers: { Accept: "application/json, text/event-stream", ...headers }, data: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} } });
  const decree = (headers: Record<string, string>) => request.post("/api/v1/check-decree", { headers, data: { text: "чл. 45 от ЗЗД" } });
  const all = async (headers: Record<string, string>) => [(await request.get(check, { headers })).status(), (await decree(headers)).status(), (await mcp(headers)).status()];

  const s = await begin(request, "gdocs");
  expect((await hook(request, "approve", { user_code: s.user_code, account: "test-with-access" })).status()).toBe(200);
  const good = await token(request, s);
  const none = await begin(request);
  await hook(request, "approve", { user_code: none.user_code, account: "test-no-access" });
  const refused = await take(request, none);
  expect([refused.status(), await refused.json()]).toEqual([403, expect.objectContaining({ error: "no_access" })]);
  expect(refused.headers()["access-control-allow-origin"]).toBe("*");
  const { key } = (await (await hook(request, "key", { account: "test-with-access" })).json()) as { key: string };
  const { key: shut } = (await (await hook(request, "key", { account: "test-no-access" })).json()) as { key: string };

  const docs = { Origin: "https://docs.google.com", "Sec-Fetch-Site": "cross-site" };
  expect(await all({})).toEqual([401, 401, 401]);
  expect(await all(docs)).toEqual([401, 401, 401]);
  expect(await all({ "X-Api-Key": "bogus" })).toEqual([401, 401, 401]);
  expect(await all({ ...docs, ...bearer(good) })).toEqual([200, 200, 200]);
  expect(await all({ "X-Api-Key": key })).toEqual([200, 200, 200]);
  expect(await all(withKey())).toEqual([200, 200, 200]);
  expect(await all({ "X-Api-Key": shut })).toEqual([403, 403, 403]);

  expect((await request.delete("/api/v1/device/token", { headers: { ...docs, ...bearer(good) } })).status()).toBe(204);
  expect(await all(bearer(good))).toEqual([401, 401, 401]);
});

test("access/free-check: the check page needs no account", async ({ page, request }) => {
  const sent: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/v1/check")) sent.push(r.headers()["x-page"] ?? "");
  });
  await open(page, "/proveri");
  await page.locator('main [name="q"]').first().fill("чл. 45 от ЗЗД");
  await page.locator('main [name="q"]').first().press("Enter");
  await expect.poll(() => sent.length).toBeGreaterThan(0);
  expect(sent[0]).not.toBe("");
  expect((await request.get("/api/proveri", { headers: { "Sec-Fetch-Site": "cross-site" } })).status()).toBe(403);
});
