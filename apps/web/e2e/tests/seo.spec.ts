// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { BASE_URL, withKey } from "../env.ts";
import { ROUTES } from "../routes.ts";
import { expect, test } from "../fixtures.ts";

/** What machines read (docs/SEO.md, docs/DATA-CONTRACT.md): a redesign leaves it as it is. */

const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const local = (url: string) => {
  const u = new URL(url, BASE_URL);
  return u.pathname + u.search;
};

test("seo/contract: the API, the Markdown twins and MCP keep the data contract", async () => {
  test.setTimeout(180_000);
  const run = await promisify(execFile)("node", [path.join(REPO, "scripts/smoke-api.mjs"), BASE_URL], { maxBuffer: 2 ** 24 }).catch((e: { stdout: string; stderr: string }) => e);
  const failed = run.stdout.split("\n").filter((l) => l.startsWith("FAIL"));
  expect(failed).toEqual([]);
  expect(run.stdout, run.stderr).toContain("every check passed");
});

test("seo/sitemap: lists every indexable page and problem once, and nothing else of ours", async ({ request, site }) => {
  test.setTimeout(180_000);
  const index = await (await request.get("/sitemap.xml")).text();
  const parts = [...index.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);
  expect(parts.length).toBeGreaterThan(0);
  const urls: string[] = [];
  for (const p of parts) {
    const res = await request.get(local(p));
    expect(res.status(), p).toBe(200);
    for (const m of (await res.text()).matchAll(/<loc>([^<]+)<\/loc>/g)) urls.push(local(m[1]!.replace(/&amp;/g, "&")));
  }
  const all = new Set(urls);
  expect(all.size, "each address once").toBe(urls.length);
  const here = ROUTES.filter((r) => r.when?.(site) !== false && r.status !== 404);
  for (const r of here) {
    const p = r.path(site);
    // the forum is indexable but its lists change by the hour: not in the sitemap by design
    if (r.canonical === "noindex") expect(all.has(p.split("?")[0]!) && !here.some((x) => x.path(site) === p.split("?")[0] && x.canonical !== "noindex"), `${p} is noindex`).toBe(false);
    else if (!p.includes("?") && !r.page.startsWith("forum")) expect(all.has(p), p).toBe(true);
  }
  const { total } = (await (await request.get("/api/v1/findings?limit=1")).json()) as { total: number };
  expect(urls.filter((u) => u.startsWith("/nahodka/")).length).toBe(total);
  // a sample from end to end answers directly
  for (let i = 0; i < 20; i++) {
    const u = urls[Math.floor((i * urls.length) / 20)]!;
    expect((await request.get(u, { maxRedirects: 0 })).status(), u).toBe(200);
  }
});

test("seo/sitemap.support: the support page is in the sitemap where it is switched on", async ({ request, site }) => {
  test.skip(!site.features.support, "switched off here");
  const index = await (await request.get("/sitemap.xml")).text();
  const parts = await Promise.all([...index.matchAll(/<loc>([^<]+)<\/loc>/g)].map(async (m) => (await request.get(local(m[1]!))).text()));
  expect(parts.some((x) => x.includes("/podkrepa</loc>"))).toBe(true);
});

test("seo/robots: search engines are welcome, training crawlers are not, and the sitemap is named", async ({ request }) => {
  const res = await request.get("/robots.txt");
  expect(res.status()).toBe(200);
  const hidden = /noindex/.test((await request.get("/")).headers()["x-robots-tag"] ?? "");
  const body = await res.text();
  if (hidden) expect(body).toContain("Disallow: /");
  else {
    expect(body).toMatch(/Sitemap: https?:\/\/\S+\/sitemap\.xml/);
    expect(body).toMatch(/^User-Agent: \*\nAllow: \/$/m);
    expect(body).toMatch(/^User-Agent: GPTBot$/m);
    expect((await request.get("/", { headers: { "User-Agent": "Mozilla/5.0 (compatible; GPTBot/1.2)" } })).status()).toBe(403);
    expect((await request.get("/robots.txt", { headers: { "User-Agent": "GPTBot/1.2" } })).status()).toBe(200);
  }
});

const TYPES: Record<string, string[]> = {
  home: ["WebSite"],
  act: ["Legislation", "BreadcrumbList"],
  provision: ["LegislationObject", "BreadcrumbList"],
  problem: ["Claim", "BreadcrumbList"],
  data: ["Dataset"],
};
for (const [id, types] of Object.entries(TYPES)) {
  test(`seo/jsonld-${id}: the structured data parses and names what the page is`, async ({ page, site }) => {
    await page.goto(ROUTES.find((r) => r.id === id)!.path(site));
    const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
    const items = blocks.flatMap((b) => {
      const v = JSON.parse(b) as { "@type"?: string | string[]; "@graph"?: { "@type"?: string | string[] }[] };
      return v["@graph"] ?? (Array.isArray(v) ? (v as { "@type"?: string | string[] }[]) : [v]);
    });
    const have = items.flatMap((x) => x["@type"] ?? []);
    for (const t of types) expect(have).toContain(t);
  });
}

for (const id of ["problem"]) {
  test(`seo/twins-${id}: the JSON and Markdown twins it names answer`, async ({ page, request, site }) => {
    await page.goto(ROUTES.find((r) => r.id === id)!.path(site));
    for (const type of ["application/json", "text/markdown"]) {
      const href = await page.locator(`head link[rel="alternate"][type="${type}"]`).first().getAttribute("href");
      const res = await request.get(local(href!));
      expect(res.status(), href!).toBe(200);
      expect(res.headers()["content-type"]).toContain(type);
    }
  });
}

test("seo/twin-provision: a provision's Markdown twin is closed, and answers who may read it, on a day too", async ({ request, site }) => {
  const p = `/akt/${site.provision.act}/${site.provision.slug}.md`;
  for (const u of [p, `${p}?den=${site.provision.then.day}`]) {
    expect((await request.get(u)).status(), u).toBe(404);
    const res = await request.get(u, { headers: withKey() });
    expect(res.status(), u).toBe(200);
    expect(res.headers()["content-type"]).toContain("text/markdown");
  }
});

for (const id of ["home", "act", "problem"]) {
  test(`seo/card-${id}: has its own share card`, async ({ page, request, site }) => {
    await page.goto(ROUTES.find((r) => r.id === id)!.path(site));
    for (const name of ["og:title", "og:description", "og:url"]) await expect(page.locator(`meta[property="${name}"]`)).toHaveAttribute("content", /\S/);
    const image = await page.locator('meta[property="og:image"]').first().getAttribute("content");
    const res = await request.get(local(image!));
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("image/png");
  });
}

test("seo/feeds: the feeds, the text files and the typeface for the card fields answer", async ({ request }) => {
  for (const [p, has] of [["/feed.xml", "<feed"], ["/llms.txt", "koigonapisa"], ["/feed-en.xml", "<feed"], ["/join.txt", "koigonapisa"], ["/.well-known/security.txt", "Contact:"], ["/api/donate/font/sofia-sans.woff2", "wOF2"]] as const) {
    const res = await request.get(p);
    expect(res.status(), p).toBe(200);
    expect(await res.text(), p).toContain(has);
  }
});

test("seo/icons: the tab, the home screen and the manifest have their pictures", async ({ request }) => {
  const html = await (await request.get("/")).text();
  const links = [...html.matchAll(/<link [^>]*rel="(icon|apple-touch-icon|manifest)"[^>]*>/g)].map((m) => ({ rel: m[1]!, href: m[0].match(/href="([^"]+)"/)![1]!.replace(/&amp;/g, "&") }));
  expect(new Set(links.map((l) => l.rel))).toEqual(new Set(["icon", "apple-touch-icon", "manifest"]));
  const manifest = (await (await request.get("/manifest.webmanifest")).json()) as { name: string; icons: { src: string }[] };
  expect(manifest.name).toBe("Кой го написа?");
  for (const href of [...links.filter((l) => l.rel !== "manifest").map((l) => l.href), ...manifest.icons.map((i) => i.src), "/favicon.ico", "/icon.svg"]) {
    const res = await request.get(href);
    expect(res.status(), href).toBe(200);
    expect(res.headers()["content-type"], href).toMatch(/^image\//);
  }
});
