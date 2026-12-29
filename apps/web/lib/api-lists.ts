// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ActSummary } from "@murtvi/schema";
import { actFacts } from "./act-facets";
import { getActsLight, getIndex, knownFrom } from "./data";
import { actColumns, sortActs, type ActCol } from "./leaderboard";
import { committeeOf, filterActsBy, one, parseActFilter, type RawQuery } from "./list-query";
import { TIER_PARAM, allProblems, filterProblems, parseOrder, parseProblemFilter, sortProblems } from "./problem-list";

/**
 * The lists behind /api/v1/acts and /api/v1/findings: the site's own filters (docs/DESIGN.md
 * „Filters and query parameters“), so a URL that filters a page filters the API the same way.
 */

export const API_PAGE = 100;

export function rawOf(params: URLSearchParams): RawQuery {
  const raw: RawQuery = {};
  for (const k of new Set(params.keys())) {
    const all = params.getAll(k);
    raw[k] = all.length > 1 ? all : all[0];
  }
  return raw;
}

/**
 * The pages of an API list as an RFC 8288 `Link` header (first, prev, next, last), each URL the
 * request's own with only `offset` changed; undefined when everything fits on one page.
 */
export function linkHeader(url: URL, total: number, limit: number, offset: number): string | undefined {
  if (total <= limit && offset === 0) return undefined;
  const at = (o: number) => {
    const u = new URL(url);
    if (o > 0) u.searchParams.set("offset", String(o));
    else u.searchParams.delete("offset");
    return `${u.pathname}${u.search}`;
  };
  const last = Math.max(0, Math.floor((total - 1) / limit) * limit);
  const links: [string, number][] = [["first", 0]];
  if (offset > 0) links.push(["prev", offset >= total ? last : Math.max(0, offset - limit)]);
  if (offset + limit < total) links.push(["next", offset + limit]);
  links.push(["last", last]);
  return links.map(([rel, o]) => `<${at(o)}>; rel="${rel}"`).join(", ");
}

function paging(raw: RawQuery): { limit: number; offset: number } {
  const limit = Math.min(500, Math.max(1, Number(one(raw.limit, 4)) || API_PAGE));
  const offset = Math.max(0, Number(one(raw.offset, 7)) || 0);
  return { limit, offset };
}

export function listActs(raw: RawQuery) {
  const index = getIndex();
  const all = index.acts;
  const filter = parseActFilter(raw);
  const cols = actColumns(all);
  const podredba = one(raw.podredba) as ActCol;
  const col: ActCol = cols.includes(podredba) ? podredba : "probable";
  const red = one(raw.red);
  const dir: 1 | -1 = red === "asc" ? 1 : red === "desc" ? -1 : col === "act" ? 1 : -1;
  const facts = actFacts();
  const matched = sortActs(filterActsBy(all, filter, facts), col, dir);
  const { limit, offset } = paging(raw);
  return {
    demo: index.demo,
    asOf: index.asOf,
    filter,
    total: matched.length,
    limit,
    offset,
    acts: matched.slice(offset, offset + limit).map((a: ActSummary) => ({ ...a, committee: committeeOf(a.slug) ?? null, source: facts.sourceOf(a.slug), knownFrom: knownFrom(a.slug) ?? null, url: `/akt/${a.slug}`, json: `/api/v1/acts/${a.slug}.json` })),
  };
}

export function listFindings(raw: RawQuery) {
  const index = getIndex();
  const acts = getActsLight();
  const { akt, komisia, vid, problemi, defekt, ...years } = parseProblemFilter(raw, acts);
  const rows = sortProblems(filterProblems(allProblems(acts), { akt, komisia, vid, problemi, defekt, ...years }), parseOrder(raw, "stari")).map((r) => r.finding);
  const { limit, offset } = paging(raw);
  return {
    demo: index.demo,
    asOf: index.asOf,
    filter: { akt, komisia, vid, problemi: problemi.map((p) => TIER_PARAM[p]), defekt, ...years },
    total: rows.length,
    limit,
    offset,
    findings: rows.slice(offset, offset + limit).map((f) => ({
      id: f.id,
      act: f.act,
      src: f.src.label,
      tgt: f.tgt.label,
      kind: f.kind,
      tier: f.tier,
      asOf: f.asOf,
      brokenSince: f.brokenSince ?? null,
      theorem: f.proof?.theorem ?? null,
      dv: f.anchors.find((x) => x.source === "dv")?.url ?? null,
      url: `/nahodka/${f.id}`,
      json: `/api/v1/findings/${f.id}.json`,
    })),
  };
}
