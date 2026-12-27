// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ActSummary } from "@murtvi/schema";
import { getTranslations } from "next-intl/server";
import type { Option } from "@/components/ui/filter-bar";
import {
  ACT_KINDS,
  DEFECT_KINDS,
  PROBLEMS,
  SOURCES,
  committeeOptions,
  facetCounts,
  hrefWith,
  hrefWithout,
  type ActFacts,
  type ActFilter,
  type Query,
} from "./list-query";

/** One multi-select of a list page. */
export interface Facet {
  name: string;
  label: string;
  options: Option[];
  selected: string[];
}

/** One chosen value, as ActiveFilters draws it: „Комисия: …“, and the address without it. */
export interface Chip {
  key: string;
  label: string;
  href: string;
}

type ActFacetName = "problemi" | "tip" | "komisia" | "defekt" | "izvor";

/** The chips of the chosen values of some facets. */
export function facetChips(facets: Facet[], path: string, query: Query): Chip[] {
  return facets.flatMap((x) =>
    x.selected.map((v) => ({ key: `${x.name}=${v}`, label: `${x.label}: ${x.options.find((o) => o.value === v)?.label ?? v}`, href: hrefWithout(path, query, x.name, v) })),
  );
}

/** „1990 – 2010“, „от 1990“, „до 2010“, or one year. */
export function yearsLabel(r: { ot?: number; do?: number }, words: { from: string; to: string }): string {
  if (r.ot !== undefined && r.do !== undefined) return r.ot === r.do ? String(r.ot) : `${r.ot} – ${r.do}`;
  return r.ot !== undefined ? `${words.from} ${r.ot}` : `${words.to} ${r.do}`;
}

/**
 * The act filters as the list pages draw them (/aktove, /pokritie): each multi-select's options with
 * their counts, and the chips of what is chosen. One place, so the two pages filter alike. `show`
 * leaves the other multi-selects out of the page, unless the address already uses them. Which acts
 * are listed at all (`vid`) is the page's own row of links.
 */
export async function actFilterUi(all: ActSummary[], f: ActFilter, facts: ActFacts, path: string, query: Query, show: readonly ActFacetName[] = ["problemi", "tip", "komisia", "defekt", "izvor"]): Promise<{ facets: Facet[]; chips: Chip[] }> {
  const tl = await getTranslations("list");
  const tk = await getTranslations("kind");
  const tkind = await getTranslations("actKind");
  const proven = all.some((a) => a.health.findings.proven > 0);

  const problemi = PROBLEMS.filter((p) => proven || p !== "yurist" || f.problemi.includes(p));
  const kinds = ACT_KINDS.filter((k) => all.some((a) => a.kind === k));
  const defects = DEFECT_KINDS.filter((k) => all.some((a) => facts.kindsOf(a.slug).has(k)));
  const committees = committeeOptions(all.map((a) => a.slug));

  const facet = <T extends string>(name: ActFacetName, values: readonly T[], label: (v: T) => string): Facet => {
    const n = facetCounts(all, f, name, values, facts);
    return { name, label: tl(name), options: values.map((v) => ({ value: v, label: label(v), count: n[v] })), selected: [...f[name]] };
  };

  const facets = [
    facet("problemi", problemi, (p) => tl(`has.${p}`)),
    facet("tip", kinds, (k) => tkind(k)),
    facet("komisia", committees.map((c) => c.id), (id) => committees.find((c) => c.id === id)!.name),
    facet("defekt", defects, (k) => tk(k)),
    facet("izvor", SOURCES, (s) => tl(`source.${s}`)),
  ].filter((x) => x.selected.length || (x.options.length > 1 && (show as readonly string[]).includes(x.name)));

  const chips: Chip[] = [
    ...(f.q ? [{ key: "q", label: `${tl("name")}: ${f.q}`, href: hrefWith(path, query, { q: undefined }) }] : []),
    ...facetChips(facets, path, query),
  ];
  if (f.ot !== undefined || f.do !== undefined)
    chips.push({ key: "years", label: `${tl("godina")}: ${yearsLabel(f, { from: tl("from"), to: tl("to") })}`, href: hrefWith(path, query, { ot: undefined, do: undefined }) });
  return { facets, chips };
}
