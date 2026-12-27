// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The address of a search (/tarsene): the words, the filters and the page. The names are those of
 * /api/v1/search, so an address and an API call differ only in their beginning. Pure, and small: the
 * search box sends it to every reader (reading an address back is in parse.ts, on the server).
 */

import type { ActSummary } from "@murtvi/schema";

export const RESULTS = "/tarsene";
/** Longest query searched (lib/search-query.ts QUERY_MAX). */
export const QUERY_LENGTH = 200;

type ActKind = ActSummary["kind"];

export const STATUSES = ["in-force", "historic"] as const;

export interface SearchFilters {
  /** Slugs of acts. */
  act: string[];
  kind: ActKind[];
  status?: (typeof STATUSES)[number];
  /** Only articles with a problem in them or pointing at them. */
  problems: boolean;
  /** Search the texts in force on this day. */
  den?: string;
}

export const NO_FILTERS: SearchFilters = { act: [], kind: [], problems: false };

/** How many filters are on. */
export const countFilters = (f: SearchFilters) => f.act.length + f.kind.length + (f.status ? 1 : 0) + (f.problems ? 1 : 0) + (f.den ? 1 : 0);

/** The filters as form fields and address parts, those that are on. */
export function filterPairs(f: SearchFilters): [string, string][] {
  return [
    ...(f.act.length ? [["act", f.act.join(",")] as [string, string]] : []),
    ...(f.kind.length ? [["kind", f.kind.join(",")] as [string, string]] : []),
    ...(f.status ? [["status", f.status] as [string, string]] : []),
    ...(f.problems ? [["problems", "1"] as [string, string]] : []),
    ...(f.den ? [["den", f.den] as [string, string]] : []),
  ];
}

/** The results page for a query; page 1 is not written. */
export function searchHref(q: string, filters: SearchFilters = NO_FILTERS, page = 1): string {
  const s = new URLSearchParams([["q", q.trim()], ...filterPairs(filters), ...(page > 1 ? [["page", String(page)]] : [])]);
  return `${RESULTS}?${s.toString().replace(/%2C/g, ",")}`;
}

/**
 * The query without the act it was limited to („ЗДвП глоба“, „неустойка Търговски закон“); undefined
 * when the act was named in a way that cannot be cut out.
 */
export function withoutAct(q: string, act: { short: string; title: string }): string | undefined {
  const low = q.toLocaleLowerCase("bg");
  for (const name of [act.title, act.short].map((s) => s.toLocaleLowerCase("bg"))) {
    const start = low.startsWith(`${name} `);
    if (!start && !low.endsWith(` ${name}`)) continue;
    const rest = (start ? q.slice(name.length) : q.slice(0, -name.length)).trim();
    // „давност в ЗЗД“: the preposition goes with the name
    return rest.replace(/[\s,]+(?:в|във|от|на|по|съгласно|според)$/iu, "") || undefined;
  }
  return undefined;
}

const onDay = (href: string, day?: string) => (day ? `${href}?den=${day}` : href);
/** An act, or a provision of it, on the day the query names. */
export const lawHref = (act: string, slug?: string, day?: string): string => onDay(`/akt/${act}${slug ? `/${slug}` : ""}`, day);
/** What an issue of ДВ changed in an act. */
export const issueHref = (act: string, issue: { year: number; number: number }): string => `/akt/${act}/izmenenia/${issue.year}-${issue.number}`;
/** The article a provision is in: „chl-5/al-2“ → „chl-5“, „pzr/par-3/al-1“ → „pzr/par-3“. */
export const articleSlug = (slug: string): string => /^(?:[a-z]+\/)?(?:chl|par)-[^/]+/.exec(slug)?.[0] ?? slug;

/**
 * The parts above a provision, outermost first, each under its short name („раздел II“, not „глава
 * трета, раздел II“). A chapter is not inside another one: where the act's tree says so (an old act with
 * chapters „а“, „б“ put in later), only the nearest of a kind is kept.
 */
export function shortTrail<T extends { label: string }>(trail: readonly T[]): (T & { name: string })[] {
  const out: (T & { name: string; kind: string })[] = [];
  let above = "";
  for (const s of trail) {
    const name = above && s.label.startsWith(`${above}, `) ? s.label.slice(above.length + 2) : (s.label.split(", ").pop() ?? s.label);
    above = s.label;
    const kind = name.split(" ")[0]!;
    const same = out.findIndex((x) => x.kind === kind);
    if (same >= 0) out.length = same;
    out.push({ ...s, name, kind });
  }
  return out;
}
