// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The sitemap, split: a sitemap holds at most 50 000 URLs, and every provision of every act has
 * a page (about 290 000 at 340 acts). /sitemap.xml is the index; /sitemap/<n>.xml are the parts
 * with the acts and the problems, written at build; /sitemap/pages.xml has the pages without data in
 * their path and is answered at run time, because /podkrepa exists only where it is switched on.
 */

import { getActsLight, getAllFindings, getIndex, getSkeleton } from "./data";
import { isSecond } from "./legal/second-unit";
import { supportEnabled } from "./support";

/** URLs per part: under the protocol's 50 000, and a part stays a few MB. */
export const SITEMAP_PART = 40_000;

/** Indexable pages without data in their path. /tarsene (results, noindex) stays out. */
const STATIC = ["/", "/aktove", "/problemi", "/metodologia", "/rechnik", "/danni", "/pokritie", "/komisii", "/proveri", "/proveri/np", "/dobavki", "/za-proekta", "/za-yuristi", "/usloviya", "/poveritelnost"];

/** A page and the day its content last changed (YYYY-MM-DD). */
export interface SitemapEntry {
  path: string;
  lastmod: string;
}

const day = (iso: string) => iso.slice(0, 10);

/** The latest start of a version on or before `asOf`: the day the provision's text last changed. */
export function lastChange(versions: { span: { from: string } }[], asOf: string, fallback: string): string {
  let last = "";
  for (const v of versions) if (v.span.from <= asOf && v.span.from > last) last = v.span.from;
  return last || fallback;
}

/** The pages of /sitemap/pages.xml, dated by the export's day. */
export function pageEntries(): SitemapEntry[] {
  const { asOf } = getIndex();
  return [...STATIC, ...(supportEnabled() ? ["/podkrepa"] : [])].map((path) => ({ path, lastmod: asOf }));
}

/**
 * The page of every act and problem with its lastmod, in a stable order: act by act, then the
 * problems. lastmod comes from the data, not the deploy: the day the act was last checked for its
 * pages, the ДВ issue's day for an amendment's page, the day a provision's text last changed, the
 * problem's own day. Each path once: one ДВ issue can carry several amendments of the same act, but
 * it has one /izmenenia/<year>-<number> page.
 */
export function sitemapEntries(): SitemapEntry[] {
  const index = getIndex();
  const asOf = index.asOf;
  const entries: SitemapEntry[] = [];
  for (const a of getActsLight()) {
    const slug = a.summary.slug;
    const checked = day(a.summary.kernel?.asOf ?? asOf);
    entries.push({ path: `/akt/${slug}`, lastmod: checked }, { path: `/akt/${slug}/izmenenia`, lastmod: checked });
    for (const e of a.timeline) if (e.dv.number) entries.push({ path: `/akt/${slug}/izmenenia/${e.dv.year}-${e.dv.number}`, lastmod: day(e.dv.date) });
    for (const u of getSkeleton(slug)?.units ?? []) if (!isSecond(u.slug)) entries.push({ path: `/akt/${slug}/${u.slug}`, lastmod: lastChange(u.versions, asOf, checked) });
  }
  for (const f of getAllFindings()) entries.push({ path: `/nahodka/${f.id}`, lastmod: day(f.asOf) });
  const seen = new Set<string>();
  return entries.filter((e) => !seen.has(e.path) && Boolean(seen.add(e.path)));
}

/** Every page path, in sitemap order. */
export function sitemapPaths(): string[] {
  return [...pageEntries(), ...sitemapEntries()].map((e) => e.path);
}

export function sitemapParts(total: number): number {
  return Math.max(1, Math.ceil(total / SITEMAP_PART));
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function sitemapIndexXml(site: string, asOf: string, lastmods: string[]): string {
  const items = [["pages", asOf], ...lastmods.map((m, i) => [i, m])].map(([name, m]) => `<sitemap><loc>${esc(`${site}/sitemap/${name}.xml`)}</loc>${m ? `<lastmod>${m}</lastmod>` : ""}</sitemap>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items.join("\n")}\n</sitemapindex>\n`;
}

export function sitemapPartXml(site: string, entries: SitemapEntry[], part: number): string | undefined {
  if (!Number.isInteger(part) || part < 0 || part >= sitemapParts(entries.length)) return undefined;
  const items = entries
    .slice(part * SITEMAP_PART, (part + 1) * SITEMAP_PART)
    .map((e) => `<url><loc>${esc(`${site}${e.path === "/" ? "" : e.path}`)}</loc><lastmod>${e.lastmod}</lastmod></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items.join("\n")}\n</urlset>\n`;
}

/** Each part's lastmod: the latest of its pages. */
export function partLastmods(entries: SitemapEntry[]): string[] {
  return Array.from({ length: sitemapParts(entries.length) }, (_, i) =>
    entries.slice(i * SITEMAP_PART, (i + 1) * SITEMAP_PART).reduce((m, e) => (e.lastmod > m ? e.lastmod : m), ""),
  );
}

export const XML = { "Content-Type": "application/xml; charset=utf-8" };
