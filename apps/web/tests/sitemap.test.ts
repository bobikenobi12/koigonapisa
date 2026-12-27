// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it, vi } from "vitest";
import { MERGED } from "@/lib/redirects";
import { SITEMAP_PART, lastChange, pageEntries, partLastmods, sitemapEntries, sitemapIndexXml, sitemapPartXml, sitemapParts } from "@/lib/sitemap";

describe("sitemap", () => {
  const entries = [{ path: "/", lastmod: "2026-12-19" }, ...Array.from({ length: SITEMAP_PART + 5 }, (_, i) => ({ path: `/akt/x/chl-${i}`, lastmod: i === SITEMAP_PART + 1 ? "2026-12-20" : "2020-01-01" }))];

  it("splits past the protocol's 50 000 URLs per file, every path in exactly one part", () => {
    expect(SITEMAP_PART).toBeLessThanOrEqual(50_000);
    expect(sitemapParts(entries.length)).toBe(2);
    expect(sitemapParts(0)).toBe(1);
    const urls = [0, 1].flatMap((i) => [...sitemapPartXml("https://k.bg", entries, i)!.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]));
    expect(urls).toHaveLength(entries.length);
    expect(urls[0]).toBe("https://k.bg");
    expect(new Set(urls).size).toBe(entries.length);
    expect(sitemapPartXml("https://k.bg", entries, 2)).toBeUndefined();
    expect(sitemapPartXml("https://k.bg", entries, 0)).toContain("<url><loc>https://k.bg</loc><lastmod>2026-12-19</lastmod></url>");
  });

  it("indexes the parts, each with the latest lastmod of its pages", () => {
    expect(partLastmods(entries)).toEqual(["2026-12-19", "2026-12-20"]);
    const xml = sitemapIndexXml("https://k.bg", "2026-12-18", partLastmods(entries));
    expect(xml).toContain("<sitemap><loc>https://k.bg/sitemap/0.xml</loc><lastmod>2026-12-19</lastmod></sitemap>");
    expect(xml).toContain("<sitemap><loc>https://k.bg/sitemap/pages.xml</loc><lastmod>2026-12-18</lastmod></sitemap>");
    expect(xml).toContain("<loc>https://k.bg/sitemap/1.xml</loc>");
    expect(xml).not.toContain("sitemap/2.xml");
  });

  it("dates a provision by its last text change on or before the data's day", () => {
    const v = (from: string) => ({ span: { from } });
    expect(lastChange([v("2006-07-12"), v("2019-10-10"), v("2030-01-01")], "2026-12-19", "x")).toBe("2019-10-10");
    expect(lastChange([], "2026-12-19", "2026-12-19")).toBe("2026-12-19");
  });

  const all = [...pageEntries(), ...sitemapEntries()];

  it("lists every page once, in one canonical form, with a lastmod from the data", () => {
    expect(all.length).toBeGreaterThan(0);
    expect(new Set(all.map((e) => e.path)).size).toBe(all.length);
    for (const e of all) {
      // canonical form: lowercase ASCII, no trailing slash, nothing to percent-encode
      expect(e.path === "/" || !e.path.endsWith("/"), e.path).toBe(true);
      expect(e.path, e.path).toMatch(/^\/[a-z0-9._/-]*$/);
      expect(e.lastmod, e.path).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("leaves out redirected, removed and noindex pages", () => {
    const paths = new Set(all.map((e) => e.path));
    for (const gone of [...Object.keys(MERGED), "/profil", "/vhod", "/vklyuchete-se", "/prinos", "/labirint", "/pregled", "/tarsene"]) expect(paths.has(gone), gone).toBe(false);
    expect([...paths].some((p) => p.startsWith("/en"))).toBe(false);
  });

  it("has /podkrepa exactly while it is switched on", () => {
    const has = () => pageEntries().some((e) => e.path === "/podkrepa");
    vi.stubEnv("SUPPORT_GITHUB_SPONSORS", "1");
    expect(has()).toBe(true);
    vi.unstubAllEnvs();
    expect(has()).toBe(false);
  });
});
