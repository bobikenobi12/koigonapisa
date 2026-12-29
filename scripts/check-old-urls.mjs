#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: Apache-2.0
//
// Does every address search engines know from one site still work on another (docs/runbook-launch.md)?
// Reads the old site's sitemap and asks the new one for each path: 200, or one 308 to a 200, is right.
//   node scripts/check-old-urls.mjs <old origin> <new origin> [--sample N] [--shard i/n] [--at-once N]
// --sample N: every address the new sitemap no longer has, every page that is not a provision's or an
//   amendment's, and N of the rest, evenly spread. Without it, all of them (about 320 000: only
//   against a server of your own, .github/workflows/old-urls.yml).
// Reads only, writes nothing. No dependencies (Node ≥ 20).

const [oldSite, newSite, ...rest] = process.argv.slice(2).map((a) => a.replace(/\/$/, ""));
if (!oldSite || !newSite) {
  console.error("usage: check-old-urls.mjs <old origin> <new origin> [--sample N] [--shard i/n] [--at-once N]");
  process.exit(2);
}
const option = (name, or) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : or);
const sample = Number(option("--sample", 0));
const [shard, shards] = option("--shard", "1/1").split("/").map(Number);
const atOnce = Number(option("--at-once", 8));

/** Addresses that were linked or public but never in the sitemap (lib/redirects.ts, docs/DATA-CONTRACT.md). */
const LINKED = ["/pregled", "/pregled?target=zdvp/chl-189", "/popravki", "/prinos", "/vklyuchete-se", "/za-ai", "/profil", "/vhod", "/labirint", "/labirint?from=zzd", "/akt/zdvp/tekst", "/akt/zdvp/tekst?den=2015-01-01", "/akt/zdvp?den=2015-01-01", "/tarsene", "/feed.xml", "/feed-en.xml", "/llms.txt", "/join.txt", "/robots.txt", "/sitemap.xml", "/api/openapi.json", "/.well-known/security.txt", "/en", "/en/akt/zdvp", "/opengraph-image", "/podkrepa"];

const UA = { "User-Agent": "koigonapisa-old-urls" };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** The answer without its body; a dropped connection, 429 or 5xx is asked again. */
async function ask(url) {
  let last;
  for (let i = 0; i < 4; i++) {
    // past the budget of the pages (lib/page-budget.ts) the site says how long to wait
    if (i) await wait(Math.max(1000 * 3 ** i, last.after ?? 0));
    try {
      const res = await fetch(url, { redirect: "manual", headers: UA, signal: AbortSignal.timeout(60_000) });
      last = { status: res.status, to: res.headers.get("location"), after: Math.min(120, Number(res.headers.get("retry-after")) || 0) * 1000 };
      if (res.status !== 429 && res.status < 500) {
        // read to the end, so that a page that breaks halfway is not called whole
        await res.arrayBuffer();
        return last;
      }
      await res.body?.cancel();
    } catch (e) {
      last = { status: 0, to: null, error: String(e.cause?.code ?? e.name) };
    }
  }
  return last;
}

async function sitemap(site) {
  const text = async (p) => {
    const res = await fetch(site + p, { headers: UA });
    if (res.status !== 200) throw new Error(`${site}${p}: ${res.status}`);
    return res.text();
  };
  const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1].replace(/&amp;/g, "&"))).map((u) => u.pathname + u.search);
  const all = new Set();
  for (const part of locs(await text("/sitemap.xml"))) for (const p of locs(await text(part))) all.add(p);
  return all;
}

const before = await sitemap(oldSite);
const now = await sitemap(newSite);
const gone = [...before].filter((p) => !now.has(p));
console.log(`old sitemap: ${before.size} addresses; new: ${now.size}; in the old only: ${gone.length}; in the new only: ${[...now].filter((p) => !before.has(p)).length}`);

let paths = [...before];
if (sample) {
  const must = new Set(paths.filter((p) => !now.has(p) || !/^\/akt\/[^/]+\/./.test(p)));
  const others = paths.filter((p) => !must.has(p));
  const step = Math.max(1, others.length / sample);
  for (let i = 0; i < others.length; i += step) must.add(others[Math.floor(i)]);
  paths = [...must];
}
paths = [...LINKED, ...paths].filter((_, i) => i % shards === shard - 1);

const hosts = new Set([oldSite, newSite].map((s) => new URL(s).host));
const counts = { direct: 0, moved: 0, wrong: 0 };
const wrong = [];
let next = 0;
async function worker() {
  while (next < paths.length) {
    const p = paths[next++];
    if (next % 5000 === 0) console.log(`… ${next} of ${paths.length}, ${counts.wrong} wrong`);
    const r = await ask(newSite + p);
    if (r.status === 200) {
      counts.direct++;
      continue;
    }
    let why = `${r.status}${r.error ? ` ${r.error}` : ""}`;
    if (r.status === 308 && r.to) {
      const to = new URL(r.to, newSite);
      const end = hosts.has(to.host) ? await ask(newSite + to.pathname + to.search) : { status: `another site (${to.host})` };
      if (end.status === 200) {
        counts.moved++;
        continue;
      }
      why = `308 → ${to.pathname}${to.search} → ${end.status}`;
    }
    counts.wrong++;
    wrong.push(`${p}: ${why}`);
  }
}
await Promise.all(Array.from({ length: atOnce }, worker));
console.log(`asked ${paths.length} of ${before.size + LINKED.length} (shard ${shard}/${shards}) on ${newSite}: ${counts.direct} answer 200, ${counts.moved} one 308 to a 200, ${counts.wrong} wrong`);
for (const w of wrong.slice(0, 200)) console.log(`WRONG ${w}`);
if (wrong.length > 200) console.log(`… and ${wrong.length - 200} more`);
process.exit(wrong.length ? 1 : 0);
