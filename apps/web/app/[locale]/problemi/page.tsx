// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ProblemRows } from "@/components/problem/problem-rows";
import { ButtonLink } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { FilterBar, MultiSelect } from "@/components/ui/filter-bar";
import { PageHead, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { ActiveFilters, Pagination } from "@/components/ui/navigation";
import { EmptyState } from "@/components/ui/states";
import { indexHeadline } from "@/lib/buckets";
import { getActsLight, getIndex } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { CURATION, DEFECT_KINDS, committeeOf, committeeOptions, hrefWith, hrefWithout, listCanonical, pageParam, paginate, queryString, type CurationParam, type Query, type RawQuery } from "@/lib/list-query";
import { staticPageMeta } from "@/lib/meta";
import { PROBLEM_ORDERS, TIER_PARAM, allProblems, filterProblems, oneRowPerRange, parseOrder, parseProblemFilter, sortProblems, tierParam, vidOf, type ProblemFacet, type ProblemRow, type TierParam } from "@/lib/problem-list";

const PATH = "/problemi";

export async function generateMetadata({ searchParams }: { searchParams: Promise<RawQuery> }): Promise<Metadata> {
  return staticPageMeta("problemi", listCanonical(PATH, await searchParams));
}

/**
 * Every problem of every act, one row each and a range once, filtered by the address and by the
 * same rules as /api/v1/findings (lib/problem-list.ts). Without a choice it lists the curated acts;
 * asking for an act by name shows it whichever kind it is.
 */
export default async function ProblemsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<RawQuery> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const raw = await searchParams;
  const t = await getTranslations("problems");
  const tt = await getTranslations("tier");
  const tk = await getTranslations("kind");

  const index = getIndex();
  const acts = getActsLight();
  const all = allProblems(acts);
  const asked = parseProblemFilter(raw, acts);
  const curatedByDefault = !asked.vid.length && !asked.akt.length;
  const filter = curatedByDefault ? { ...asked, vid: ["kurirani" as const] } : asked;
  const order = parseOrder(raw, "novi");
  const query: Query = { akt: asked.akt, defekt: asked.defekt, problemi: asked.problemi, vid: asked.vid, komisia: asked.komisia, ot: asked.ot, do: asked.do, podredba: order === "novi" ? undefined : order };

  const rows = oneRowPerRange(sortProblems(filterProblems(all, filter), order));
  const paged = paginate(rows, pageParam(raw));

  /** How many rows each value would list, given the other filters. */
  const counts = (facet: ProblemFacet, key: (r: ProblemRow) => string | undefined) => {
    const n = new Map<string, number>();
    for (const r of oneRowPerRange(filterProblems(all, filter, facet))) {
      const k = key(r);
      if (k) n.set(k, (n.get(k) ?? 0) + 1);
    }
    return n;
  };
  const byAct = counts("akt", (r) => r.act.slug);
  const byKind = counts("defekt", (r) => r.finding.kind);
  const byTier = counts("problemi", (r) => tierParam(r.finding));
  const byVid = counts("vid", (r) => vidOf(r.act));
  const byCommittee = counts("komisia", (r) => committeeOf(r.act.slug));

  const facets = [
    {
      name: "akt",
      selected: asked.akt,
      options: acts
        .filter((a) => byAct.has(a.summary.slug) || asked.akt.includes(a.summary.slug))
        .map((a) => ({ value: a.summary.slug, label: a.summary.short, count: byAct.get(a.summary.slug) ?? 0 }))
        .sort((x, y) => x.label.localeCompare(y.label, "bg")),
    },
    { name: "defekt", selected: asked.defekt, options: DEFECT_KINDS.filter((k) => byKind.has(k) || asked.defekt.includes(k)).map((k) => ({ value: k as string, label: tk(k), count: byKind.get(k) ?? 0 })) },
    { name: "problemi", selected: asked.problemi, options: (Object.keys(TIER_PARAM) as TierParam[]).filter((p) => byTier.has(p) || asked.problemi.includes(p)).map((p) => ({ value: p as string, label: tt(TIER_PARAM[p]), count: byTier.get(p) ?? 0 })) },
    { name: "komisia", selected: asked.komisia, options: committeeOptions(acts.map((a) => a.summary.slug)).filter((c) => byCommittee.has(c.id) || asked.komisia.includes(c.id)).map((c) => ({ value: c.id, label: c.name, count: byCommittee.get(c.id) ?? 0 })) },
    { name: "vid", selected: filter.vid, options: (Object.keys(CURATION) as CurationParam[]).map((v) => ({ value: v as string, label: t(v), count: byVid.get(v) ?? 0 })) },
  ] as const;

  const chips = facets
    .flatMap((x) => (x.name === "vid" && curatedByDefault ? [] : x.selected.map((v) => ({ key: `${x.name}=${v}`, label: x.options.find((o) => o.value === v)?.label ?? v, href: hrefWithout(PATH, query, x.name, v) }))));
  if (asked.ot !== undefined) chips.push({ key: "ot", label: t("yearFrom", { year: String(asked.ot) }), href: hrefWith(PATH, query, { ot: undefined }) });
  if (asked.do !== undefined) chips.push({ key: "do", label: t("yearTo", { year: String(asked.do) }), href: hrefWith(PATH, query, { do: undefined }) });

  const years = [...new Set(all.map((r) => r.finding.brokenSince?.date.slice(0, 4)).filter((y): y is string => Boolean(y)))].sort().reverse();
  const head = indexHeadline(index);
  const apiQuery = queryString({ ...query, vid: filter.vid, podredba: order });

  return (
    <Wrap className="pb-16">
      <PageHead title={t("title")} deck={t("deck", { defects: head.defects, signals: head.signals, acts: index.totals.acts, date: formatDate(index.asOf, "bg") })} />

      <div className="mt-6 grid grid-cols-1 gap-4">
        <FilterBar key={queryString(query)} action={PATH} label={t("filters")} count={chips.length}>
          {facets.map((x) => <MultiSelect key={x.name} name={x.name} label={t(x.name)} options={[...x.options]} selected={[...x.selected]} />)}
          {(["ot", "do"] as const).map((k) => (
            <Select key={k} name={k} aria-label={t(k)} defaultValue={asked[k] ? String(asked[k]) : ""} className="sm:!w-auto">
              <option value="">{t(k === "ot" ? "anyFrom" : "anyTo")}</option>
              {years.map((y) => <option key={y} value={y}>{t(k === "ot" ? "yearFrom" : "yearTo", { year: y })}</option>)}
            </Select>
          ))}
          <Select name="podredba" aria-label={t("podredba")} defaultValue={order === "novi" ? "" : order} className="sm:!w-auto">
            {PROBLEM_ORDERS.map((o) => <option key={o} value={o === "novi" ? "" : o}>{t(`order.${o}`)}</option>)}
          </Select>
        </FilterBar>
        <ActiveFilters items={chips} clearHref={PATH} />
      </div>

      {chips.length && rows.length ? <p className="mt-5 font-semibold" role="status">{t("found", { count: rows.length })}</p> : null}
      <div className="mt-3">
        {rows.length ? (
          <ProblemRows testId="results" items={paged.rows.map((r) => ({ finding: r.finding, more: r.more, automatic: vidOf(r.act) === "avtomatichni" }))} />
        ) : (
          <EmptyState
            title={t("empty")}
            actions={
              <>
                <ButtonLink href={PATH}>{t("clear")}</ButtonLink>
                {curatedByDefault && byVid.get("avtomatichni") ? <TextLink look="action" href={hrefWith(PATH, query, { vid: ["kurirani", "avtomatichni"] })}>{t("withAutomatic")}</TextLink> : null}
              </>
            }
          />
        )}
      </div>
      <Pagination paged={paged} href={(p) => hrefWith(PATH, query, { str: p })} />
      {rows.length ? <p className="mt-10"><ButtonLink variant="quiet" size="sm" icon="download" href={`/api/v1/findings?${apiQuery}`}>{t("json")}</ButtonLink></p> : null}
    </Wrap>
  );
}
