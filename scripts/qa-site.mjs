// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: Apache-2.0
//
// QA pass over a running site (.github/workflows/qa.yml): reads the sitemap, samples pages per
// route (a few acts and findings, not all of them), opens each in headless Chromium at 360 px and
// checks status, <title>, meta description, duplicate ids, images without alt, sideways scroll and
// links (stale repo, removed routes, internal links that do not answer 200 or 308). Screenshots of
// the key pages at 360 and 1280 px go to qa-out/shots. Needs playwright@1 installed next to it.
//   node scripts/qa-site.mjs <base-url>   (QA_SAMPLE per route, default 10; QA_LINKS max, default 1500)
// Writes qa-out/report.json and qa-out/report.md; exits 0 (the report is the result).
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const base = (process.argv[2] || "https://koigonapisa.bg").replace(/\/$/, "");
const SAMPLE = Number(process.env.QA_SAMPLE || 10);
const MAX_LINKS = Number(process.env.QA_LINKS || 1500);
const OUT = "qa-out";
mkdirSync(`${OUT}/shots`, { recursive: true });

const PROD_HOSTS = new Set(["koigonapisa.bg", "www.koigonapisa.bg", new URL(base).host]);
const KEY_PAGES = [
  ["home", "/"],
  ["akt", "/akt/ppzpp2019"],
  ["nahodka", "/nahodka/ppzpp2019-chl-37-al-5--r7"],
  ["pokritie", "/pokritie"],
  ["proveri", "/proveri"],
  ["podkrepa", "/podkrepa"],
  ["za-proekta", "/za-proekta"],
  ["za-yuristi", "/za-yuristi"],
];
// Routes that moved (#227 and earlier): a link to them is a stale link even if it redirects.
const REMOVED = [
  [/^\/(en\/)?profil(\/|$|\?|#)/, "/#profil"],
  [/^\/(en\/)?vhod(\/|$|\?|#)/, "/#profil"],
  [/^\/(en\/)?vklyuchete-se(\/|$|\?|#)/, "/za-proekta#zadachi"],
  [/^\/(en\/)?prinos(\/|$|\?|#)/, "/za-proekta#zadachi"],
  [/^\/(en\/)?za-ai(\/|$|\?|#)/, "/danni#ai"],
  [/^\/(en\/)?labirint(\/|$|\?|#)/, "/akt/… or /nahodka/…"],
];
// /podkrepa answers 404 where no donation link is configured (lib/support.ts), as on staging.
const MAY_404 = new Set(["/podkrepa"]);
const STALE = [/alethialabs-io\/koigonapisa/i, /github\.com\/alethialabs-io\/(murtvi|koigonapisa)/i];

const findings = {
  status: [], // page or internal link not 200/308
  stale_repo: [],
  removed_route: [],
  no_title: [],
  no_description: [],
  duplicate_id: [],
  img_no_alt: [],
  wider_360: [],
  console_error: [],
};
const add = (k, v) => findings[k].push(v);

async function get(url, method = "GET") {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { method, redirect: "manual", signal: AbortSignal.timeout(60000), headers: { "user-agent": "koigonapisa-qa" } });
      return { code: r.status, location: r.headers.get("location"), text: method === "GET" ? await r.text() : "" };
    } catch (e) {
      if (i === 2) return { code: 0, location: null, text: String(e) };
      await new Promise((s) => setTimeout(s, 2000));
    }
  }
}
const local = (u) => {
  try {
    const x = new URL(u, base);
    if (!PROD_HOSTS.has(x.host)) return null;
    return x.pathname + x.search;
  } catch {
    return null;
  }
};

// Wait for a scaled-to-zero staging to wake.
for (let i = 0; i < 40; i++) {
  if ((await get(base + "/", "HEAD")).code === 200) break;
  await new Promise((s) => setTimeout(s, 5000));
}

// 1. Sitemap → sample per route (first two segments for /akt/x/y and /proveri/x).
const locs = [];
const idx = await get(base + "/sitemap.xml");
const children = [...idx.text.matchAll(/<sitemap>\s*<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const docs = children.length ? children : [base + "/sitemap.xml"];
for (const c of docs) {
  const t = children.length ? (await get(base + local(c))).text : idx.text;
  for (const m of t.matchAll(/<url>\s*<loc>([^<]+)<\/loc>/g)) locs.push(local(m[1].replace(/&amp;/g, "&")));
}
const groups = new Map();
for (const p of locs.filter(Boolean)) {
  const segs = p.split("?")[0].split("/").filter(Boolean);
  const en = segs[0] === "en" ? "en/" : "";
  const s = en ? segs.slice(1) : segs;
  const key = en + (s.length === 0 ? "" : s[0]) + ":" + Math.min(s.length, 3);
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(p);
}
const pages = new Set(KEY_PAGES.map(([, p]) => p));
for (const [, list] of groups) {
  if (list.length <= SAMPLE) list.forEach((p) => pages.add(p));
  else for (let i = 0; i < SAMPLE; i++) pages.add(list[Math.floor((i * list.length) / SAMPLE)]);
}
console.log(`sitemap: ${locs.length} urls in ${groups.size} route groups; checking ${pages.size} pages`);

// 2. Pages in a 360 px browser.
const browser = await chromium.launch();
const phone = await browser.newContext({ viewport: { width: 360, height: 780 }, locale: "bg-BG", colorScheme: "dark" });
const links = new Map(); // path -> first page linking it
const page = await phone.newPage();
let errs = [];
page.on("console", (m) => m.type() === "error" && errs.push(m.text().slice(0, 200)));
page.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
for (const p of pages) {
  errs = [];
  let resp;
  try {
    resp = await page.goto(base + p, { waitUntil: "load", timeout: 60000 });
  } catch (e) {
    add("status", { page: p, code: 0, note: String(e).slice(0, 120) });
    continue;
  }
  const code = resp ? resp.status() : 0;
  if (code === 404 && MAY_404.has(p)) {
    console.log(`${p}: 404, donations are off on this deployment`);
    continue;
  }
  if (code !== 200) add("status", { page: p, code, note: "page (after redirects)" });
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => {
    const ids = {};
    document.querySelectorAll("[id]").forEach((e) => (ids[e.id] = (ids[e.id] || 0) + 1));
    const desc = document.querySelector('meta[name="description"]');
    const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
    const wide = [];
    const vw = document.documentElement.clientWidth;
    // An element inside a sideways scroller (overflow-x auto/scroll/hidden) does not widen the page,
    // unless it is absolutely positioned against something outside the scroller (an sr-only span
    // in a table that scrolls does widen it).
    const clipped = (e) => {
      let abs = getComputedStyle(e).position === "absolute";
      for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (abs && cs.position === "static") continue;
        if (cs.overflowX !== "visible") return true;
        abs = cs.position === "absolute";
      }
      return false;
    };
    if (document.documentElement.scrollWidth > vw)
      [...document.querySelectorAll("body *")]
        .map((e) => [e, e.getBoundingClientRect().right])
        .filter(([e, r]) => r > vw + 1 && vis(e) && !clipped(e))
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .forEach(([e, r]) => wide.push(`${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""}${e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/).slice(0, 3).join(".") : ""} "${(e.textContent || "").trim().slice(0, 40)}" →${Math.round(r)}`));
    return {
      title: document.title.trim(),
      desc: desc ? (desc.getAttribute("content") || "").trim() : "",
      dups: Object.entries(ids).filter(([, n]) => n > 1).map(([k, n]) => `${k}×${n}`),
      noalt: [...document.querySelectorAll("img")].filter((i) => !i.hasAttribute("alt")).map((i) => i.getAttribute("src")?.slice(0, 100)),
      over: document.documentElement.scrollWidth - vw,
      wide,
      hrefs: [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")),
    };
  });
  if (!r.title) add("no_title", { page: p });
  if (!r.desc) add("no_description", { page: p });
  if (r.dups.length) add("duplicate_id", { page: p, ids: r.dups.slice(0, 10) });
  if (r.noalt.length) add("img_no_alt", { page: p, src: r.noalt.slice(0, 5) });
  if (r.over > 0) add("wider_360", { page: p, by: r.over, elements: r.wide });
  if (errs.length) add("console_error", { page: p, errors: [...new Set(errs)].slice(0, 3) });
  for (const h of r.hrefs) {
    if (STALE.some((re) => re.test(h))) add("stale_repo", { page: p, href: h });
    const l = local(h);
    if (l === null) continue;
    const rm = REMOVED.find(([re]) => re.test(l));
    if (rm) add("removed_route", { page: p, href: h, should_be: rm[1] });
    const key = l.split("#")[0] || "/";
    if (!links.has(key)) links.set(key, p);
  }
}

// 3. Internal links (deduplicated, capped), 8 at a time, without following redirects.
const todo = [...links.keys()].filter((l) => !pages.has(l)).slice(0, MAX_LINKS);
let at = 0;
await Promise.all(
  Array.from({ length: 8 }, async () => {
    while (at < todo.length) {
      const l = todo[at++];
      const r = await get(base + l, "HEAD");
      let code = r.code;
      if (code === 405 || code === 0) code = (await get(base + l)).code;
      if (code !== 200 && code !== 308) add("status", { page: links.get(l), link: l, code, location: r.location });
    }
  }),
);
console.log(`links: ${links.size} internal, checked ${todo.length}`);

// 4. Screenshots of the key pages.
for (const [w, h] of [[360, 780], [1280, 900]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: "bg-BG", colorScheme: "dark" });
  const pg = await ctx.newPage();
  for (const [name, p] of KEY_PAGES) {
    try {
      await pg.goto(base + p, { waitUntil: "networkidle", timeout: 60000 });
      await pg.waitForTimeout(500);
      await pg.screenshot({ path: `${OUT}/shots/${name}-${w}.png`, fullPage: true });
    } catch (e) {
      console.log("screenshot failed", name, w, String(e).slice(0, 120));
    }
  }
  await ctx.close();
}
await browser.close();

// 5. Report.
const counts = Object.fromEntries(Object.entries(findings).map(([k, v]) => [k, v.length]));
writeFileSync(`${OUT}/report.json`, JSON.stringify({ base, pages: pages.size, links: todo.length, counts, findings }, null, 2));
let md = `## QA ${base}\n\n${pages.size} pages (sampled from ${locs.length} in the sitemap), ${todo.length} internal links.\n\n| check | count |\n|---|---|\n`;
for (const [k, n] of Object.entries(counts)) md += `| ${k} | ${n} |\n`;
for (const [k, v] of Object.entries(findings)) {
  if (!v.length) continue;
  md += `\n### ${k}\n\n`;
  for (const f of v.slice(0, 40)) md += `- \`${JSON.stringify(f)}\`\n`;
  if (v.length > 40) md += `- … ${v.length - 40} more (report.json)\n`;
}
writeFileSync(`${OUT}/report.md`, md);
console.log(md);
