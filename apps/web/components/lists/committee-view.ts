// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import { facetChips, yearsLabel, type Chip, type Facet } from "@/lib/act-filter-ui";
import { filterCommitteeRows, type CommitteeFacet, type CommitteeList, type CommitteeRow, type CommitteeRowFilter } from "@/lib/committee-list";
import { DEFECT_KINDS, hrefWith, type Query, type RawQuery } from "@/lib/list-query";
import type { Lang } from "@/lib/trust";

/** What /komisii read from its address, for both of its views. */
export interface CommitteeView {
  lists: CommitteeList[];
  /** Every problem of every committee, oldest first. */
  rows: CommitteeRow[];
  filter: CommitteeRowFilter & { komisia: string[]; akt: string[]; defekt: string[]; tier: string[] };
  query: Query;
  tierParams: ("yurist" | "veroyatno")[];
  raw: RawQuery;
  lang: Lang;
  unknown: string[];
  noSuchCommittee: boolean;
}

const TIER_OF = { yurist: "proven", veroyatno: "probable" } as const;

/** The filters of one committee's list, each option with the number of problems it would leave. */
export async function committeeFacets({ rows, filter, tierParams }: CommitteeView): Promise<Facet[]> {
  const tl = await getTranslations("list");
  const tk = await getTranslations("kind");
  const tt = await getTranslations("tier");
  const mine = filterCommitteeRows(rows, { komisia: filter.komisia });
  const count = (facet: CommitteeFacet, key: (r: CommitteeRow) => string) => {
    const n = new Map<string, number>();
    for (const r of filterCommitteeRows(rows, filter, facet)) n.set(key(r), (n.get(key(r)) ?? 0) + 1);
    return (v: string) => n.get(v) ?? 0;
  };
  const acts = [...new Map([...mine, ...rows.filter((r) => filter.akt.includes(r.act))].map((r) => [r.act, r])).values()].sort((a, b) => a.short.localeCompare(b.short, "bg"));
  const byAct = count("akt", (r) => r.act);
  const byKind = count("defekt", (r) => r.finding.kind);
  const byTier = count("tier", (r) => r.finding.tier);
  const kinds = DEFECT_KINDS.filter((k) => filter.defekt.includes(k) || mine.some((r) => r.finding.kind === k));
  const tiers = (Object.keys(TIER_OF) as (keyof typeof TIER_OF)[]).filter((p) => tierParams.includes(p) || mine.some((r) => r.finding.tier === TIER_OF[p]));
  return [
    { name: "akt", label: tl("akt"), selected: filter.akt, options: acts.map((a) => ({ value: a.act, label: `${a.short} – ${a.title}`, count: byAct(a.act) })) },
    { name: "defekt", label: tl("defekt"), selected: filter.defekt, options: kinds.map((k) => ({ value: k, label: tk(k), count: byKind(k) })) },
    { name: "problemi", label: tl("tier"), selected: tierParams, options: tiers.map((p) => ({ value: p, label: tt(TIER_OF[p]), count: byTier(TIER_OF[p]) })) },
  ].filter((x) => x.options.length > 1 || x.selected.length);
}

/** What is chosen besides the committee whose page it is; on the list of committees, the committees too. */
export async function committeeChips(view: CommitteeView, facets?: Facet[]): Promise<Chip[]> {
  const tl = await getTranslations("list");
  const { filter, query, lists } = view;
  const all = facets ?? [{ name: "komisia", label: tl("komisia"), selected: filter.komisia, options: lists.map((l) => ({ value: l.id, label: l.name })) }, ...(await committeeFacets(view))];
  const chips = facetChips(all, "/komisii", query);
  if (filter.ot !== undefined || filter.do !== undefined)
    chips.push({ key: "years", label: `${tl("godinaBroken")}: ${yearsLabel(filter, { from: tl("from"), to: tl("to") })}`, href: hrefWith("/komisii", query, { ot: undefined, do: undefined }) });
  return chips;
}
