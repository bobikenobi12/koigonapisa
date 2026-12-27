// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only
// Temporary (search3-look.yml): pictures, and why some prefetches never finish.
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";
const B = "http://localhost:3020", out = "e2e/.out/shots";
mkdirSync(out, { recursive: true });
const S = (q, more = {}) => `/tarsene?${new URLSearchParams({ q, ...more })}`;
const jpg = (p, name, full = false) => p.screenshot({ path: `${out}/${name}.jpg`, type: "jpeg", quality: 72, fullPage: full });
const browser = await chromium.launch();
for (const [theme, size, viewport] of [["light", "1440", { width: 1440, height: 900 }], ["dark", "390", { width: 390, height: 844 }], ["light", "390", { width: 390, height: 844 }], ["dark", "1440", { width: 1440, height: 900 }]]) {
  const c = await browser.newContext({ viewport, colorScheme: theme, locale: "bg-BG", timezoneId: "Europe/Sofia" });
  const p = await c.newPage();
  for (const [id, path] of Object.entries({ dict: S("заплата"), which: S("чл. 45"), zdvp: S("ЗДвП") })) { await p.goto(B + path, { waitUntil: "load" }); await jpg(p, `${id}-${size}-${theme}`, true); }
  await p.goto(B + "/", { waitUntil: "load" }); await p.waitForTimeout(800);
  await p.locator('main form[action="/tarsene"] [name=q]').first().fill("чл. 45 ЗЗД"); await p.locator("[role=option]").first().waitFor(); await jpg(p, `box-${size}-${theme}`);
  await p.locator('main form[action="/tarsene"] [name=q]').first().fill("ЕГН 8001014509"); await p.getByText("Това прилича на цял документ").first().waitFor(); await jpg(p, `document-${size}-${theme}`);
  await c.addCookies([{ name: "e2e-fault", value: "1", url: B }]);
  const r = await p.goto(B + S("заплата"), { waitUntil: "load" }); await p.waitForTimeout(1500); console.log("broken", r.status()); await jpg(p, `broken-${size}-${theme}`, true);
  await c.close();
}
// the native date field in a browser whose own language is Bulgarian
{
  const b = await chromium.launch({ channel: "chromium", args: ["--lang=bg"], env: { ...process.env, LANGUAGE: "bg", LANG: "bg_BG.UTF-8", LC_ALL: "bg_BG.UTF-8" } });
  const p = await b.newPage({ viewport: { width: 1440, height: 500 } });
  await p.goto(B + S("заплата", { den: "2020-05-14" }), { waitUntil: "load" }); await jpg(p, "date-bg-browser"); await b.close();
}
// prefetches that stay open
for (const [path, runs] of [["/nyama-takava.html", 2], [S("ксилофонщъх"), 4], [S("чл. 9999 ЗЗД"), 4]]) for (let n = 0; n < runs; n++) {
  const c = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await c.newPage();
  const cdp = await c.newCDPSession(p); await cdp.send("Network.enable");
  const all = new Map();
  cdp.on("Network.requestWillBeSent", (e) => all.set(e.requestId, { url: e.request.url, h: e.request.headers, at: e.timestamp, prio: e.request.initialPriority }));
  cdp.on("Network.responseReceived", (e) => Object.assign(all.get(e.requestId) ?? {}, { status: e.response.status, rh: e.response.headers, cache: e.response.fromDiskCache || e.response.fromPrefetchCache, enc: e.response.encodedDataLength, got: e.timestamp }));
  cdp.on("Network.dataReceived", (e) => { const x = all.get(e.requestId); if (x) x.bytes = (x.bytes ?? 0) + e.dataLength; });
  cdp.on("Network.loadingFinished", (e) => Object.assign(all.get(e.requestId) ?? {}, { done: e.timestamp }));
  cdp.on("Network.loadingFailed", (e) => Object.assign(all.get(e.requestId) ?? {}, { done: e.timestamp, failed: e.errorText }));
  await p.goto(B + path, { waitUntil: "load" }); await p.waitForTimeout(5000);
  const open = [...all.values()].filter((x) => !x.done);
  console.log("PREFETCH", path, "requests", all.size, "open", open.length);
  for (const x of open) {
    console.log("OPEN", JSON.stringify(x));
    const t = Date.now();
    const r = await fetch(x.url, { headers: Object.fromEntries(Object.entries(x.h).filter(([k]) => /rsc|next|accept$/i.test(k))) });
    const text = await r.text();
    console.log("SAME FROM NODE", r.status, text.length, "bytes", Date.now() - t, "ms", JSON.stringify(Object.fromEntries(r.headers)));
  }
  if (!n) for (const x of [...all.values()].filter((x) => /_rsc/.test(x.url)).slice(0, 14)) console.log("RSC", x.url.replace(B, ""), x.h["Next-Router-Segment-Prefetch"] ?? x.h["next-router-segment-prefetch"], x.status, x.bytes, x.done ? "done" : "open");
  await c.close();
}
await browser.close();
