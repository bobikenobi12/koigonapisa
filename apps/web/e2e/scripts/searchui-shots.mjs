// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only
// Temporary: pictures of the search states (searchui-shots.yml).
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";
const site = "http://localhost:3020";
const out = "e2e/.out/shots";
mkdirSync(out, { recursive: true });
const S = (q, more = {}) => `/tarsene?${new URLSearchParams({ q, ...more })}`;
const PAGES = {
  empty: "/tarsene",
  words: S("наказателно постановление"),
  dict: S("заплата"),
  zdvp: S("глоба здвп"),
  page3: S("глоба", { page: "3" }),
  filtered: S("глоба", { kind: "zakon", status: "in-force", problems: "1" }),
  day: S("погасителна давност към 01.01.2012"),
  den: S("погасителна давност", { den: "2015-01-01" }),
  which: S("чл. 45"),
  closest: S("чл. 9999 ЗЗД"),
  act: S("Закон за движението по пътищата"),
  issue: S("ДВ, бр. 64 от 2025 г."),
  outside: S("ДФЕС"),
  layout: S("danyk"),
  typo: S("наказателно постановлние"),
  none: S("ксилофонщъх"),
  nonefilter: S("ксилофонщъх", { kind: "zakon" }),
  or: S("наем ИЛИ аренда"),
};
const FEW = ["empty", "words", "dict", "none", "closest", "filtered"];
const browser = await chromium.launch();
const shot = (page, name, full) => page.screenshot({ path: `${out}/${name}.jpg`, type: "jpeg", quality: 72, fullPage: full });
for (const [theme, size, viewport] of [["light", "1440", { width: 1440, height: 900 }], ["light", "390", { width: 390, height: 844 }], ["dark", "1440", { width: 1440, height: 900 }], ["dark", "390", { width: 390, height: 844 }], ["light", "320", { width: 320, height: 640 }], ["light", "768", { width: 768, height: 1024 }]]) {
  const ctx = await browser.newContext({ viewport, colorScheme: theme, locale: "bg-BG", timezoneId: "Europe/Sofia", reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.on("console", (m) => m.type() === "error" && console.log(theme, size, "console:", m.text().slice(0, 300)));
  page.on("pageerror", (e) => console.log(theme, size, "uncaught:", e.message.slice(0, 300)));
  const open = new Map();
  page.on("request", (q) => open.set(q, q.url()));
  page.on("requestfinished", (q) => open.delete(q));
  page.on("requestfailed", (q) => open.delete(q));
  const tag = `${size}-${theme}`;
  for (const [id, path] of Object.entries(PAGES)) {
    if ((theme === "dark" || size === "320" || size === "768") && !FEW.includes(id)) continue;
    const t0 = Date.now();
    const r = await page.goto(site + path, { waitUntil: "load", timeout: 60000 });
    const t1 = Date.now();
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => console.log("NOT IDLE", id, [...open.values()].join(" ")));
    if (Date.now() - t0 > 2500) console.log("SLOW", id, tag, "load", t1 - t0, "idle", Date.now() - t0);
    const wide = await page.evaluate(() => document.scrollingElement.scrollWidth - innerWidth);
    console.log(r.status(), id, tag, wide > 0 ? `WIDE ${wide}` : "", (await page.locator("h1").allTextContents()).join("|"));
    await shot(page, `p-${id}-${tag}`, true);
  }
  if (size === "320" || size === "768") { await ctx.close(); continue; }
  const step = async (name, f) => {
    try { await f(); await page.waitForTimeout(700); await shot(page, `${name}-${tag}`, false); }
    catch (e) { console.log("FAILED", name, tag, e.message.split("\n")[0]); await shot(page, `${name}-${tag}-FAILED`, false); }
    await page.unrouteAll({ behavior: "ignoreErrors" });
  };
  const home = async (q) => { await page.goto(site + "/", { waitUntil: "networkidle" }); await page.locator('main form[action="/tarsene"] [name=q]').first().fill(q); };
  const dialog = async (q) => { await page.goto(site + "/aktove", { waitUntil: "networkidle" }); await page.locator('[data-testid="search-open"]').click(); await page.locator("dialog[open] [name=q]").waitFor(); if (q) await page.locator("dialog[open] [name=q]").fill(q); };
  const option = () => page.locator("[role=option]").first().waitFor();
  await step("b-cite", async () => { await home("189з здвп"); await option(); });
  await step("b-words", async () => { await home("погасителна давност"); await option(); });
  await step("b-dict", async () => { await home("заплата"); await option(); await page.keyboard.press("ArrowDown"); });
  await step("b-none", () => home("ксилофонщъх"));
  await step("b-act", async () => { await home("ддс"); await option(); });
  await step("d-empty", () => dialog(""));
  await step("d-cite", async () => { await dialog("чл. 45 ЗЗД"); await option(); });
  await step("d-words", async () => { await dialog("срок за обжалване"); await option(); await page.keyboard.press("ArrowDown"); });
  await step("d-issue", async () => { await dialog("ДВ, бр. 64 от 2025 г."); await option(); });
  await step("d-closest", async () => { await dialog("чл. 9999 ЗЗД"); await option(); });
  await step("d-place", async () => { await dialog("методология"); await option(); });
  await step("d-none", () => dialog("ксилофонщъх"));
  const api = "**/api/v1/search*";
  await step("d-wait", async () => { await page.route(api, async (r) => { await new Promise((x) => setTimeout(x, 6000)); await r.fallback().catch(() => {}); }); await dialog("наем"); });
  await step("d-slow", async () => { await page.route(api, async (r) => { await new Promise((x) => setTimeout(x, 9000)); await r.fallback().catch(() => {}); }); await dialog("наем"); await page.waitForTimeout(5200); });
  await step("d-500", async () => { await page.route(api, (r) => r.fulfill({ status: 500, json: {} })); await dialog("наем"); });
  await step("d-429", async () => { await page.route(api, (r) => r.fulfill({ status: 429, headers: { "Retry-After": "30" }, json: {} })); await dialog("наем"); });
  await step("b-offline", async () => { await page.goto(site + "/", { waitUntil: "networkidle" }); await ctx.setOffline(true); await page.locator('main form[action="/tarsene"] [name=q]').first().fill("наем"); });
  await ctx.setOffline(false);
  await step("b-paste", async () => { await page.goto(site + "/tarsene", { waitUntil: "networkidle" }); await page.locator('main [name=q]').first().evaluate((el) => { el.focus(); const d = new DataTransfer(); d.setData("text/plain", "На 12.03.2024 г. лицето управлява. ".repeat(12)); el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); }); });
  await step("p-select", async () => { await page.goto(site + S("глоба"), { waitUntil: "networkidle" }); if (size === "390") await page.locator('main form[action="/tarsene"]').nth(1).locator("label, summary, button").first().click(); await page.locator('main form[action="/tarsene"]').nth(1).locator("details summary:visible").first().click(); await page.locator('main form[action="/tarsene"]').nth(1).scrollIntoViewIfNeeded(); });
  await step("b-recent", async () => { await page.goto(site + "/", { waitUntil: "networkidle" }); await page.evaluate(() => localStorage.setItem("koigonapisa:recent-searches", JSON.stringify(["чл. 45 ЗЗД", "погасителна давност"]))); await page.reload({ waitUntil: "networkidle" }); await page.locator('main form[action="/tarsene"] [name=q]').first().click(); });
  await ctx.close();
}
await browser.close();
