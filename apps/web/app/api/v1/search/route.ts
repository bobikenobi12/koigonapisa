// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getIndex, searchEverything } from "@/lib/data";
import { firstSlug, unitHref } from "@/lib/legal/second-unit";
import { isIsoDate } from "@/lib/legal/timeline";
import { plainBars } from "@/lib/legal/text-table";
import { SITE_URL } from "@/lib/format";
import { QUERY_MAX } from "@/lib/search-query";
import { LIMITS, limited } from "@/lib/rate-limit";
import { hitHref } from "@/lib/search";
import { logSearched } from "@/lib/search-log";

export const dynamic = "force-dynamic";

/** `?act=zdvp&act=nk` or `?act=zdvp,nk`. */
const many = (p: URLSearchParams, name: string) => [...new Set(p.getAll(name).flatMap((v) => v.split(",")).map((v) => v.trim().toLowerCase()).filter(Boolean))].slice(0, 50);

const int = (v: string | null, fallback: number) => (v !== null && /^\d{1,7}$/.test(v) ? Number(v) : fallback);

/**
 * GET /api/v1/search?q=…&limit=20&offset=0&mode=instant — the site's one search engine
 * (docs/SEARCH.md): a citation jump, acts, problems and full-text hits over every version of every
 * provision. `mode=instant` completes the last word (as a search box does while typing) and keeps
 * the groups short. `page` (from 1) may stand for `offset`; one past the last is the last.
 * Filters of the hits: `act`, `kind` (each may repeat), `status=in-force|historic`, `problems=1`;
 * `den=2015-01-01` searches the texts in force on that day; `group=article` gives one hit per article.
 */
export const GET = limited(LIMITS.search, async (req: Request) => {
  const t0 = performance.now();
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").slice(0, 20 * QUERY_MAX);
  const instant = url.searchParams.get("mode") === "instant";
  const limit = Math.min(100, Math.max(1, int(url.searchParams.get("limit"), instant ? 5 : 20)));
  let page = int(url.searchParams.get("page"), 0);
  let offset = page > 0 ? (page - 1) * limit : Math.max(0, int(url.searchParams.get("offset"), 0));
  const index = getIndex();
  const status = url.searchParams.get("status");
  const day = url.searchParams.get("den");
  const acts = many(url.searchParams, "act");
  const kinds = many(url.searchParams, "kind");
  const opts = {
    limit,
    prefix: instant,
    ...(acts.length ? { acts } : {}),
    ...(kinds.length ? { kinds } : {}),
    ...(status === "in-force" ? { live: true } : status === "historic" ? { live: false } : {}),
    ...(isIsoDate(day) ? { day } : {}),
    ...(url.searchParams.get("problems") === "1" ? { problems: true } : {}),
    ...(url.searchParams.get("group") === "article" ? { group: "article" as const } : {}),
  };
  let r = searchEverything(q, { ...opts, offset });
  const pages = Math.max(1, Math.ceil(r.total / limit));
  if (page > pages) {
    page = pages;
    offset = (page - 1) * limit;
    r = searchEverything(q, { ...opts, offset });
  }
  if (!instant && !offset) logSearched(q, r, performance.now() - t0);
  const at = (p: string, day?: string) => `${SITE_URL}${p}${day ? `?den=${day}` : ""}`;
  const body = {
    demo: index.demo,
    asOf: index.asOf,
    query: r.query,
    ...(r.understood ? { understood: r.understood } : {}),
    ...(r.layout ? { layout: true } : {}),
    ...(r.day ? { day: r.day } : {}),
    ...(r.top ? { top: r.top } : {}),
    ...(r.jump ? { jump: { ...r.jump, url: at(`/akt/${r.jump.act}/${r.jump.slug}`, r.day) } } : {}),
    ...(r.issue ? { issue: { ...r.issue, acts: r.issue.acts.map((a) => ({ ...a, url: at(`/akt/${a.slug}/izmenenia/${r.issue!.year}-${r.issue!.number}`) })) } } : {}),
    ...(r.outside ? { outside: r.outside } : {}),
    ...(r.within ? { within: r.within } : {}),
    acts: r.acts.map((a) => ({ ...a, url: at(`/akt/${a.slug}`, r.day) })),
    provisions: r.provisions.map((p) => ({ ...p, url: `${SITE_URL}${unitHref(p.act, p.slug, r.day ? `?den=${r.day}` : "")}` })),
    findings: r.findings.map((f) => ({ ...f, url: at(`/nahodka/${f.id}`) })),
    ...(r.findingsTotal ? { findingsTotal: r.findingsTotal } : {}),
    total: r.total,
    limit,
    offset,
    page: Math.floor(offset / limit) + 1,
    pages,
    ...(r.inActs ? { inActs: r.inActs } : {}),
    ...(r.also ? { also: r.also } : {}),
    ...(r.alsoHits ? { alsoHits: r.alsoHits.map((h) => ({ ...h, url: at(hitHref(h)) })) } : {}),
    ...(r.later ? { later: r.later } : {}),
    ...(r.partial ? { partial: true } : {}),
    ...(r.suggestion ? { suggestion: r.suggestion } : {}),
    hits: r.hits.map((h) => ({ ...h, url: at(hitHref(h)) })),
  };
  const ms = performance.now() - t0;
  // A table's bars and the slugs go out as the export has them; the site's own box asks for the bars that tell
  // the column names (versionText) and for the slug of the second unit under a number.
  const own = url.searchParams.get("tables") === "1";
  const json = JSON.stringify(body, own ? undefined : (k, v: unknown) => (k === "slug" && typeof v === "string" ? firstSlug(v) : v));
  return new Response(own ? json : plainBars(json), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300", "Server-Timing": `search;dur=${ms.toFixed(1)}` } });
});
