// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: Apache-2.0
// TEMPORARY: the pictures of provision-shots.yml.
import { readdirSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { AxeBuilder } from "@axe-core/playwright";
const site = "http://localhost:3020";
// one provision with row/col cells, one written by AI, if the data has them
const dir = "../data/export/acts/";
let table, ai;
for (const f of readdirSync(dir)) {
  if (table && ai) break;
  const a = JSON.parse(readFileSync(dir + f, "utf8"));
  const c = !table && a.units.find((u) => u.path.at(-1)?.t === "col" && u.path.length >= 3 && u.versions.at(-1)?.text);
  if (c) table = `/akt/${a.summary.slug}/${c.slug.split("/").slice(0, -2).join("/")}`;
  const x = !ai && a.units.find((u) => u.versions.at(-1)?.consolidation === "ai" && u.path.at(-1)?.t !== "chapter");
  if (x) ai = `/akt/${a.summary.slug}/${x.slug}`;
}
const row = JSON.parse(readFileSync(dir + "zuzso.json", "utf8")).units.filter((u) => u.path.at(-1).t === "row").sort((a, b) => b.label.length - a.label.length)[0];
console.log("table", table, "ai", ai);
const pages = [
  ["189z", "/akt/zdvp/chl-189z"], ["voided", "/akt/zdvp/chl-189/al-13"], ["speed", "/akt/zdvp/chl-21"], ["hollow", "/akt/zann/chl-58g"],
  ["bad", "/akt/zdvp/chl-189e/al-13"], ["many", "/akt/zdds/chl-156"], ["future", "/akt/zkpo/chl-5"], ["then", "/akt/zdvp/chl-189z?den=2021-01-01"], ["notyet", "/akt/zdvp/chl-189z?den=2015-01-01"],
  ["badday", "/akt/zdvp/chl-189z?den=2026-02-31"], ["gap", "/akt/zdvp/chl-189z?den=1950-01-01"], ["chapter", "/akt/zdvp/glava-2"], ["items", "/akt/zdvp/chl-183"], ["annex", "/akt/zop/pril-5"],
  ["row", `/akt/zuzso/${row.slug}`], ...(table ? [["table", table]] : []), ...(ai ? [["ai", ai]] : []),
];
const browser = await chromium.launch();
for (const [size, viewport] of [["d", { width: 1440, height: 900 }], ["p", { width: 390, height: 844 }]]) {
  for (const theme of ["light", "dark"]) {
    const ctx = await browser.newContext({ viewport, colorScheme: theme, reducedMotion: "reduce", hasTouch: size === "p", isMobile: size === "p" });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message.slice(0, 300)));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 300)));
    const shot = (n, o = {}) => page.screenshot({ path: `${n}-${size}-${theme}.jpg`, type: "jpeg", quality: 70, ...o });
    for (const [n, p] of pages) {
      if (theme === "dark" && !["189z", "voided", "many"].includes(n)) continue;
      const r = await page.goto(site + p, { waitUntil: "networkidle" });
      const wide = await page.evaluate((vw) => [...document.querySelectorAll("main *")].filter((e) => e.getBoundingClientRect().right > vw + 1 && !e.closest("thead")).slice(0, 8).map((e) => `${e.tagName}.${e.className} ${Math.round(e.getBoundingClientRect().right)} ${(e.textContent ?? "").slice(0, 40)}`), viewport.width);
      if (size === "p" && wide.length) console.log("WIDE", n, wide.join(" || "));
      const m = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth, document.documentElement.scrollHeight]);
      console.log(r.status(), n, p, size, theme, m.join(" "), m[0] > m[1] ? "OVERFLOW" : "", errors.splice(0).join(" | "));
      await shot(n, { fullPage: true, clip: { x: 0, y: 0, width: viewport.width, height: Math.min(m[2], size === "d" ? 3000 : 3000) } });
      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      for (const v of axe.violations) console.log("AXE", n, v.id, v.nodes.length, v.nodes.slice(0, 3).map((x) => x.target.join(" ") + " :: " + (x.any[0]?.message ?? "")).join(" || ").slice(0, 500));
    }
    const step = async (n, f) => { try { await f(); console.log("ok", n, size, theme, errors.splice(0).join(" | ")); } catch (e) { console.log("FAILED", n, size, theme, e.message.split("\n").slice(0, 3).join(" ")); } };
    await step("inspect", async () => { await page.goto(site + "/akt/zdvp/chl-189z", { waitUntil: "networkidle" }); await page.locator('[data-testid="provision-text"] a.k-cite[data-tone="live"][data-inspect]').first().click(); await page.locator(".k-insp a.k-btn").first().waitFor(); await page.waitForTimeout(400); await shot("i-inspect"); });
    await step("bad", async () => { await page.goto(site + "/akt/zdvp/chl-189e/al-13", { waitUntil: "networkidle" }); await page.locator('[data-testid="provision-text"] a.k-cite:not([data-tone="live"]):not([data-tone="none"])').first().click(); await page.locator(".k-insp a.k-btn").first().waitFor(); await page.waitForTimeout(400); await shot("i-bad"); });
    await step("history", async () => { await page.goto(site + "/akt/zdds/chl-156", { waitUntil: "networkidle" }); await page.locator("#prepratki, #kam-tozi-tekst").first().scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollTo(0, document.querySelector("#kam-tozi-tekst").getBoundingClientRect().top + scrollY - 100)); await shot("i-refs"); await page.evaluate(() => window.scrollTo(0, document.querySelector("#promeni").getBoundingClientRect().top + scrollY - 100)); await shot("i-history"); });
    await step("citing", async () => { await page.goto(site + "/akt/zdds/chl-156", { waitUntil: "networkidle" }); await page.locator('[data-testid="refs-in"] a[data-inspect]').first().click(); await page.locator(".k-insp a.k-btn").first().waitFor(); await page.waitForTimeout(400); await shot("i-citing"); });
    if (theme === "light") {
      await step("compare", async () => { await page.goto(site + "/akt/zdvp/chl-183", { waitUntil: "networkidle" }); await page.getByTestId("compare").scrollIntoViewIfNeeded(); await page.locator('[data-testid="compare"] button[type=submit]').click(); await page.getByTestId("compare-answer").waitFor(); await page.waitForTimeout(300); await shot("i-compare"); });
      await step("error", async () => { await page.route("**/api/inspect**", (r) => r.fulfill({ status: 429, headers: { "Retry-After": "17" }, json: {} })); await page.goto(site + "/akt/zdvp/chl-189z", { waitUntil: "networkidle" }); await page.locator('[data-testid="provision-text"] a[data-inspect]').first().click(); await page.waitForTimeout(500); await shot("i-429"); errors.splice(0); await page.unroute("**/api/inspect**"); });
      await step("words", async () => { await page.evaluate(() => localStorage.setItem("words", "full")); await page.goto(site + "/akt/zdvp/chl-189z", { waitUntil: "networkidle" }); await shot("i-words"); });
      for (const w of [320, 768]) for (const p of ["/akt/zdvp/chl-189z", "/akt/zdds/chl-156", "/akt/zdvp/chl-183", "/akt/zdvp/chl-189/al-13"]) { await page.setViewportSize({ width: w, height: 800 }); await page.goto(site + p, { waitUntil: "networkidle" }); const o = await page.evaluate(() => document.documentElement.scrollWidth); if (o > w) console.log("OVERFLOW", w, p, o); }
    }
    await ctx.close();
  }
}
await browser.close();
