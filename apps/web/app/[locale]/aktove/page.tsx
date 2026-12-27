// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ActsTable } from "@/components/lists/acts-table";
import { AddressNotice, Fields, NameField, TrustNote } from "@/components/lists/list-parts";
import { ButtonLink } from "@/components/ui/button";
import { FilterBar } from "@/components/ui/filter-bar";
import { ListHead, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { ActiveFilters, Pagination, TabLinks } from "@/components/ui/navigation";
import { EmptyState } from "@/components/ui/states";
import { GlossaryTerm } from "@/components/ui/term";
import { actFacts } from "@/lib/act-facets";
import { actFilterUi } from "@/lib/act-filter-ui";
import { indexHeadline } from "@/lib/buckets";
import { getActLight, getIndex } from "@/lib/data";
import { localePath } from "@/lib/format";
import { actColumns, sortActs, type ActCol } from "@/lib/leaderboard";
import { ACT_PARAMS, ALL_ACTS, PAGE_SIZE, actFilterQuery, actScope, facetCounts, filterActsBy, hrefWith, isFiltered, listCanonical, one, pageParam, paginate, parseActFilter, promulgationYears, unknownParams, type CurationParam, type RawQuery } from "@/lib/list-query";
import { pageMeta } from "@/lib/meta";
import type { Lang } from "@/lib/trust";
import { num } from "@/lib/ui/num";

type Params = Promise<{ locale: string }>;

export async function generateMetadata({ params, searchParams }: { params: Params; searchParams: Promise<RawQuery> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "acts" });
  const { totals } = getIndex();
  return pageMeta({ title: t("title"), description: t("description", { count: totals.acts }), path: listCanonical("/aktove", await searchParams, Math.ceil(totals.acts / PAGE_SIZE)) });
}

/** What the table shows; Λ and the completeness of the text are on /danni and /pokritie. */
const SHOWN: ActCol[] = ["act", "proven", "probable", "signal", "references", "lastDv"];
const SCOPES: Record<string, CurationParam[]> = { kurirani: ["kurirani"], avtomatichni: ["avtomatichni"], vsichki: ALL_ACTS };

/**
 * The acts: the curated ones unless the address says otherwise, filtered, sorted and paged by the
 * query (docs/DESIGN.md „Page templates“).
 */
export default async function ActsPage({ params, searchParams }: { params: Params; searchParams: Promise<RawQuery> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const lang = locale as Lang;
  const raw = await searchParams;
  const t = await getTranslations("acts");
  const tl = await getTranslations("list");
  const index = getIndex();
  const all = index.acts;
  const known = actColumns(all);
  const facts = actFacts();

  const asked = parseActFilter(raw);
  const filter = { ...asked, vid: actScope(asked) };
  const scope = filter.vid.length > 1 ? "vsichki" : filter.vid[0]!;
  const podredba = one(raw.podredba);
  const col: ActCol = (known as string[]).includes(podredba) ? (podredba as ActCol) : "probable";
  const red = one(raw.red);
  const dir: 1 | -1 = red === "asc" ? 1 : red === "desc" ? -1 : col === "act" ? 1 : -1;
  const sortQ = (c: ActCol, d: 1 | -1) => (c === "probable" && d === -1 ? { podredba: undefined, red: undefined } : { podredba: c, red: d === 1 ? "asc" : "desc" });
  const scopeQ = (k: string) => (k === "kurirani" ? undefined : SCOPES[k]);
  const sorted = sortQ(col, dir);
  const query = { ...actFilterQuery(filter), vid: scopeQ(scope), ...sorted };

  const matched = sortActs(filterActsBy(all, filter, facts), col, dir);
  const paged = paginate(matched, pageParam(raw));
  const ui = await actFilterUi(all, filter, facts, "/aktove", query);
  const clearHref = hrefWith("/aktove", { vid: scopeQ(scope), ...sorted }, {});
  const inScope = facetCounts(all, filter, "vid", ALL_ACTS, facts);
  const head = indexHeadline(index);
  const elsewhere = scope === "kurirani" ? inScope.avtomatichni : scope === "avtomatichni" ? inScope.kurirani : 0;
  const search = filter.q ? <TextLink look="action" className="text-small" href={`/tarsene?${new URLSearchParams({ q: filter.q })}`}>{tl("searchText", { q: filter.q })}</TextLink> : null;

  return (
    <Wrap className="pb-16">
      <ListHead title={t("title")} count={tl("actsCount", { count: matched.length })} active={<ActiveFilters items={ui.chips} clearHref={clearHref} />} aside={matched.length ? search : null}>
        <FilterBar action={localePath(lang, "/aktove")} label={tl("filters")} count={ui.chips.filter((c) => c.key !== "q").length} lead={<NameField value={filter.q} />}>
          <Fields
            facets={ui.facets}
            years={{ label: tl("godina"), list: promulgationYears(all), ot: filter.ot, do: filter.do }}
            hidden={{ vid: scopeQ(scope)?.join(","), podredba: sorted.podredba, red: sorted.red }}
            q={filter.q}
          />
        </FilterBar>
        <TabLinks
          label={t("scope.label")}
          current={scope}
          items={Object.keys(SCOPES).map((k) => ({ key: k, href: hrefWith("/aktove", query, { vid: scopeQ(k) }), label: t(`scope.${k}`), count: SCOPES[k]!.reduce((n, v) => n + inScope[v], 0) }))}
        />
      </ListHead>
      <div className="mb-3 grid grid-cols-1 gap-3 empty:hidden">
        <AddressNotice unknown={unknownParams(raw, { ...ACT_PARAMS, podredba: (s) => (known as string[]).includes(s), red: (s) => s === "asc" || s === "desc" })} asked={pageParam(raw)} page={paged.page} />
        {scope === "kurirani" ? null : (
          <p className="max-w-[46em] text-small text-ink-2">{t.rich("automaticNote", { term: (c) => <GlossaryTerm id="avtomatichen-akt">{c}</GlossaryTerm> })}</p>
        )}
      </div>
      {matched.length ? (
        <>
          <ActsTable
            rows={paged.rows}
            matched={matched}
            cols={SHOWN.filter((c) => known.includes(c))}
            sort={{ col, dir }}
            sortHref={(c, d) => hrefWith("/aktove", query, sortQ(c, d))}
            lang={lang}
          />
          <div className="mt-6 grid grid-cols-1 gap-6">
            <Pagination paged={paged} href={(p) => hrefWith("/aktove", query, { str: p })} />
            <div className="grid grid-cols-1 gap-2">
              <p className="max-w-[46em] text-small text-ink-2">{t.rich("deck", { acts: index.totals.acts, problems: head.defects, term: (c) => <GlossaryTerm id="kuriran-akt">{c}</GlossaryTerm> })}</p>
              <TrustNote findings={matched.flatMap((a) => getActLight(a.slug)?.findings ?? [])} />
            </div>
          </div>
        </>
      ) : (
        <EmptyState
          title={tl("empty")}
          actions={
            <>
              {isFiltered(query, ["vid", "podredba", "red"]) ? <ButtonLink href={clearHref} variant="primary" scroll={false}>{tl("clearFilters")}</ButtonLink> : null}
              {elsewhere ? <TextLink look="action" href={hrefWith("/aktove", query, { vid: ALL_ACTS })}>{t(scope === "kurirani" ? "elsewhereAutomatic" : "elsewhereCurated", { n: num(elsewhere) })}</TextLink> : null}
              {search}
            </>
          }
        />
      )}
    </Wrap>
  );
}
