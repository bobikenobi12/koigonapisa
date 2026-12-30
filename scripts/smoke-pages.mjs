#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: Apache-2.0
//
// Smoke test of the pages people see, on a running site (scripts/smoke-site.sh runs it after every
// roll; the API and MCP are scripts/smoke-api.mjs's): the home page's figures against the API, the
// lists, a problem's trust boundary, search and the check with an answer, old addresses, 404s,
// sitemap, icons, share cards, canonical, the card form.
//   node scripts/smoke-pages.mjs <base-url> [noindex|indexed]
// SMOKE_REV: the commit /api/version must name. SMOKE_CARD_FROM (indexed only): the day the card form
// opens on production, default 2027-01-01, `off` when it was taken down (docs/runbook-launch.md).
// Reads only; the one POST (/api/donate/intent) has no Origin, so it is refused before Stripe is asked.
// No dependencies (Node ≥ 20).

const base = (process.argv[2] ?? "").replace(/\/$/, "");
const mode = process.argv[3] ?? "";
if (!base) {
  console.error("usage: smoke-pages.mjs <base-url> [noindex|indexed]");
  process.exit(2);
}
const SITE = "https://koigonapisa.bg";
let failures = 0;
const ok = (cond, what, detail = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${what}${!cond && detail !== "" ? ` — ${String(detail).slice(0, 300)}` : ""}`);
  if (!cond) failures++;
};
async function get(p, init = {}) {
  const res = await fetch(base + p, { redirect: "manual", ...init, headers: { "User-Agent": "koigonapisa-smoke", ...(init.headers ?? {}) } });
  return { status: res.status, headers: res.headers, text: await res.text() };
}
const json = async (p) => JSON.parse((await get(p)).text);
/** The page without its scripts: what is in the HTML itself. */
const html = async (p) => {
  const r = await get(p);
  return { ...r, text: r.text.replace(/<script[\s\S]*?<\/script>/g, "") };
};
const words = (s) => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
const number = (s) => Number((s ?? "").replace(/\D/g, "") || NaN);
const q = encodeURIComponent;

// --- the commit ---------------------------------------------------------------------------------
const version = await get("/api/version");
const want = process.env.SMOKE_REV;
if (want) ok(version.text.includes(`"${want}"`), `/api/version names ${want}`, `${version.status} ${version.text}`);
else console.log(`     /api/version: ${version.status} ${version.text.slice(0, 80)}`);

// --- home: the four figures are the API's ---------------------------------------------------------
// index.json needs a key: the same figures from the lists, which do not
const { acts } = await json("/api/v1/acts?limit=500");
const curated = acts.filter((a) => (a.curation ?? "curated") === "curated");
const sum = (f) => curated.reduce((n, a) => n + f(a), 0);
const totals = { acts: curated.length, references: sum((a) => a.health.references), probable: sum((a) => a.health.findings.probable) };
const home = await html("/");
const figure = (href) => number(new RegExp(`<a class="k-fig"[^>]*href="${href.replace(/[?/]/g, "\\$&")}"[^>]*>\\s*<b>([^<]+)</b>`).exec(home.text)?.[1]);
for (const [href, n, what] of [
  ["/problemi?problemi=veroyatno", totals.probable, "probable"],
  ["#karta", totals.references, "references"],
  ["/aktove?vid=provereni", (await json("/api/v1/acts?vid=provereni&limit=1")).total, "checked acts"],
]) ok(figure(href) === n, `home: the figure to ${href} = totals.${what} (${n})`, figure(href));

ok(figure("/problemi?problemi=za-proverka") > 0, "home: the figure to /problemi?problemi=za-proverka is a number", figure("/problemi?problemi=za-proverka"));

// --- lists --------------------------------------------------------------------------------------
const count = (text, noun) => number(new RegExp(`([\\d\\s]+) ${noun}`).exec(words(text.slice(text.indexOf("<h1"))))?.[1]);
const problems = await html("/problemi?vid=kurirani&problemi=veroyatno");
ok(problems.status === 200 && count(problems.text, "проблем") === totals.probable, `/problemi: „Вероятно“ in curated acts = totals.probable (${totals.probable})`, count(problems.text, "проблем"));
const ids = [...problems.text.matchAll(/href="\/nahodka\/([a-z0-9-]+)"/g)].map((m) => m[1]);
ok(ids.length > 0, "/problemi: lists problems");

// --- a problem ----------------------------------------------------------------------------------
if (ids.length) {
  const p = await html(`/nahodka/${ids[0]}`);
  ok(p.status === 200 && p.text.includes('data-testid="trust-boundary"'), `/nahodka/${ids[0]}: the trust boundary is on the page`, p.status);
  ok(words(p.text).includes("Вероятно"), `/nahodka/${ids[0]}: its tier is on the page`);
}

// --- search and the check answer without JavaScript -----------------------------------------------
const found = await html(`/tarsene?q=${q("данък")}`);
ok(found.status === 200 && /data-testid="results"/.test(found.text) && /href="\/akt\//.test(found.text), "/tarsene?q=данък: results", found.status);
const check = await html(`/proveri?q=${q("чл. 45 ЗЗД")}&den=2024-01-01`);
ok(check.status === 200 && check.text.includes('data-testid="trust-boundary"') && words(check.text).includes("е в сила към 01.01.2024"), "/proveri: an answer with its trust boundary", check.status);

// --- old addresses: one 308 to a page that is there -------------------------------------------------
for (const [from, to] of [
  ["/pregled", "/za-yuristi"],
  ["/pregled?target=zdvp/chl-189", "/za-yuristi?akt=zdvp"],
  ["/popravki", "/metodologia#popravki"],
  ["/prinos", "/za-proekta#zadachi"],
  ["/labirint", "/aktove"],
  ["/akt/zdvp/tekst", "/akt/zdvp"],
  ["/en/akt/zdvp", "/akt/zdvp"],
  ["/akt/ZDVP", "/akt/zdvp"],
]) {
  const r = await get(from);
  const at = new URL(r.headers.get("location") ?? "about:blank", base);
  ok(r.status === 308 && at.pathname + at.search + at.hash === to, `${from} → ${to}`, `${r.status} ${at.href}`);
  ok((await get(to.split("#")[0])).status === 200, `${to} is there`);
}

// --- not found ------------------------------------------------------------------------------------
for (const p of ["/no-such-page", "/akt/no-such-act", "/nahodka/no-such-problem", "/akt/zdvp/chl-9999"]) {
  const r = await get(p);
  ok(r.status === 404, `${p}: 404`, r.status);
}

// --- canonical, sitemap, robots, icons, share cards -----------------------------------------------------
const canonical = (text) => /<link rel="canonical" href="([^"]+)"/.exec(text)?.[1];
ok(canonical(home.text) === SITE, `home: canonical is ${SITE}`, canonical(home.text));
const act = await html("/akt/zdvp");
ok(canonical(act.text) === `${SITE}/akt/zdvp`, "/akt/zdvp: canonical on the public address", canonical(act.text));
const sitemap = await get("/sitemap.xml");
const parts = [...sitemap.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
ok(parts.includes(`${SITE}/sitemap/pages.xml`) && parts.length > 1 && parts.every((u) => u.startsWith(`${SITE}/`)), "/sitemap.xml: its parts, on the public address", parts.join(" "));
for (const u of parts) {
  const r = await get(new URL(u).pathname);
  ok(r.status === 200 && r.text.includes(`<loc>${SITE}`), `${new URL(u).pathname}: a part with pages`, r.status);
  if (u.endsWith("/pages.xml")) ok(["/aktove", "/problemi", "/za-yuristi", "/metodologia"].every((p) => r.text.includes(`<loc>${SITE}${p}</loc>`)), "/sitemap/pages.xml: the main pages");
}
if (mode === "indexed") ok((await get("/robots.txt")).text.includes(`Sitemap: ${SITE}/sitemap.xml`), "/robots.txt names the sitemap");
// every kind of page, not only one act: production must never tell a crawler to leave
if (mode) {
  for (const p of ["/", "/problemi", "/aktove", ...(ids.length ? [`/nahodka/${ids[0]}`] : [])]) {
    const r = await html(p);
    const hidden = /noindex/i.test(r.headers.get("x-robots-tag") ?? "") || /<meta name="robots"[^>]*noindex/i.test(r.text);
    ok(hidden === (mode === "noindex"), `${p}: ${mode === "noindex" ? "noindex" : "may be indexed"}`, r.headers.get("x-robots-tag"));
  }
}
const manifest = await get("/manifest.webmanifest");
let icons = [];
try {
  icons = JSON.parse(manifest.text).icons.map((i) => i.src);
} catch {}
ok(manifest.status === 200 && icons.length > 0, "/manifest.webmanifest names icons", manifest.status);
for (const p of [...icons, "/favicon.ico", "/icon.svg", "/apple-icon.png", "/opengraph-image", "/akt/zdvp/opengraph-image", ...(ids.length ? [`/nahodka/${ids[0]}/opengraph-image`] : [])]) {
  const r = await get(p);
  ok(r.status === 200 && (r.headers.get("content-type") ?? "").startsWith("image/"), `${p}: a picture`, `${r.status} ${r.headers.get("content-type")}`);
}
ok(acts.length > 0, "the index has acts");

// --- the forum is off, and no test switch is on ----------------------------------------------------------
ok((await get("/forum")).status === 404, "/forum: off");
ok((await get("/", { headers: { Cookie: "e2e-fault=1" } })).status === 200, "the failure switch of the browser tests is off");

// --- the card form and its API say the same; on production, from its day ------------------------------------
const support = await html("/podkrepa");
const form = support.status === 200 && support.text.includes('data-testid="donate-form"');
// The footer of a page written by the build (lib/support.ts supportInFooter). Where the build was told what
// this server answers (deploy-azure.yml, which also sets SMOKE_REV) the first answer is right; elsewhere
// the server corrects the page after its first visits.
for (const p of ["/", "/metodologia"]) {
  let linked;
  for (let i = 0; i < (want ? 1 : 10); i++) {
    if (i) await new Promise((r) => setTimeout(r, 3000));
    linked = (await html(p)).text.includes('href="/podkrepa"');
    if (linked === (support.status === 200)) break;
  }
  ok(linked === (support.status === 200), `${p}: the footer ${support.status === 200 ? "links to /podkrepa" : "does not link to /podkrepa, which is off"}`, `linked=${linked} /podkrepa=${support.status}`);
}
const intent = await get("/api/donate/intent", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
const on = intent.status === 403 && intent.text.includes('"origin"');
const off = intent.status === 503 && intent.text.includes('"not-configured"');
ok(form ? on : off, `the card form is ${form ? "shown and its API is on" : "hidden and its API is not-configured"}`, `form=${form} api=${intent.status} ${intent.text}`);
if (mode === "indexed") {
  const from = process.env.SMOKE_CARD_FROM || "2027-01-01";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia" }).format(new Date());
  const open = from !== "off" && today >= from;
  ok(form === open, `the card form is ${open ? "shown" : "hidden"} on ${today} (opens ${from})`, `form=${form}`);
}

console.log(failures ? `\n${failures} page check(s) failed against ${base}` : `\nevery page check passed against ${base}`);
process.exit(failures ? 1 : 0);
