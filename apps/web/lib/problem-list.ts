// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The list of problems behind /problemi and /api/v1/findings: one filter and one order for both, so
 * an address that filters the page filters the API the same way. Pure over the light acts.
 */

import type { Act, ActSummary, Finding } from "@murtvi/schema";
import { COMMITTEES } from "./committees";
import { CURATION, DEFECT_KINDS, committeeOf, inRange, many, one, yearRange, type CurationParam, type RawQuery } from "./list-query";

export const TIER_PARAM = { yurist: "proven", veroyatno: "probable", "za-proverka": "signal" } as const;
export type TierParam = keyof typeof TIER_PARAM;
const TIERS = Object.keys(TIER_PARAM) as TierParam[];
const VID = Object.keys(CURATION) as CurationParam[];

/** `?podredba=`: the reference that stopped working last, first (those from before our oldest text at the end); the oldest first; by act. */
export const PROBLEM_ORDERS = ["novi", "stari", "akt"] as const;
export type ProblemOrder = (typeof PROBLEM_ORDERS)[number];

export interface ProblemFilter {
  akt: string[];
  komisia: string[];
  vid: CurationParam[];
  problemi: TierParam[];
  defekt: Finding["kind"][];
  /** The year the reference stopped working, inclusive. */
  ot?: number;
  do?: number;
}

export interface ProblemRow {
  act: ActSummary;
  finding: Finding;
}

type Acts = readonly Pick<Act, "summary" | "findings">[];

/** Only values we know; an unknown one is as if it were not there. */
export function parseProblemFilter(raw: RawQuery, acts: Acts): ProblemFilter {
  const slugs = new Set(acts.map((a) => a.summary.slug));
  return {
    akt: many(raw.akt, (s) => slugs.has(s)),
    komisia: many(raw.komisia, Object.keys(COMMITTEES.committees)),
    vid: many(raw.vid, VID),
    problemi: many(raw.problemi, TIERS),
    defekt: many(raw.defekt, DEFECT_KINDS),
    ...yearRange(raw),
  };
}

export function parseOrder(raw: RawQuery, fallback: ProblemOrder): ProblemOrder {
  const v = one(raw.podredba) as ProblemOrder;
  return PROBLEM_ORDERS.includes(v) ? v : fallback;
}

export const allProblems = (acts: Acts): ProblemRow[] => acts.flatMap((a) => a.findings.map((finding) => ({ act: a.summary, finding })));

export type ProblemFacet = "akt" | "komisia" | "vid" | "problemi" | "defekt" | "godini";

export const vidOf = (a: Pick<ActSummary, "curation">): CurationParam => (a.curation === "automatic" ? "avtomatichni" : "kurirani");
export const tierParam = (f: Pick<Finding, "tier">): TierParam => TIERS.find((p) => TIER_PARAM[p] === f.tier)!;
const brokenYear = (f: Finding) => (f.brokenSince ? Number(f.brokenSince.date.slice(0, 4)) : undefined);

/** OR within a filter, AND across; `except` leaves one out, for its options' counts. */
export function filterProblems(rows: readonly ProblemRow[], f: ProblemFilter, except?: ProblemFacet): ProblemRow[] {
  const has = <T>(facet: ProblemFacet, list: readonly T[], v: T | undefined) => facet === except || !list.length || (v !== undefined && list.includes(v));
  return rows.filter(
    ({ act, finding }) =>
      has("akt", f.akt, act.slug) &&
      has("komisia", f.komisia, committeeOf(act.slug)) &&
      has("vid", f.vid, vidOf(act)) &&
      has("problemi", f.problemi, tierParam(finding)) &&
      has("defekt", f.defekt, finding.kind) &&
      (except === "godini" || inRange(brokenYear(finding), f)),
  );
}

export function sortProblems(rows: readonly ProblemRow[], order: ProblemOrder): ProblemRow[] {
  // a reference broken before our oldest text did not break on that text's day: it is not „new“
  const known = (r: ProblemRow) => (r.finding.timing?.case === "before-coverage" ? undefined : r.finding.brokenSince?.date);
  const id = (x: ProblemRow, y: ProblemRow) => x.finding.id.localeCompare(y.finding.id);
  return [...rows].sort((x, y) => {
    if (order === "akt") return x.act.short.localeCompare(y.act.short, "bg") || x.finding.id.localeCompare(y.finding.id, "en", { numeric: true });
    return (order === "novi" ? (known(y) ?? "").localeCompare(known(x) ?? "") : (x.finding.brokenSince?.date ?? "9999").localeCompare(y.finding.brokenSince?.date ?? "9999")) || id(x, y);
  });
}

/** A range („чл. 5 – 9“) is one row: its first problem in the list, with how many more it holds. */
export function oneRowPerRange(rows: readonly ProblemRow[]): (ProblemRow & { more: number })[] {
  const out: (ProblemRow & { more: number })[] = [];
  const at = new Map<string, number>();
  for (const r of rows) {
    const key = r.finding.range ? `${r.act.slug}|${r.finding.range}` : undefined;
    const i = key ? at.get(key) : undefined;
    if (i !== undefined) {
      out[i]!.more++;
      continue;
    }
    if (key) at.set(key, out.length);
    out.push({ ...r, more: 0 });
  }
  return out;
}
