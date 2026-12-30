// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ActSummary } from "@murtvi/schema";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { HashToQuery } from "@/components/hash-to-query";
import { CoverageTable, type CoverageEntry } from "@/components/lists/coverage-table";
import { AddressNotice, Fields, NameField } from "@/components/lists/list-parts";
import { ButtonLink } from "@/components/ui/button";
import { FilterBar } from "@/components/ui/filter-bar";
import { ListHead, Section, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { ActiveFilters, Pagination, TabLinks } from "@/components/ui/navigation";
import { EmptyState } from "@/components/ui/states";
import { actFacts } from "@/lib/act-facets";
import { actFilterUi } from "@/lib/act-filter-ui";
import { coveredRow, heldBackRows, lawsCovered } from "@/lib/coverage";
import { isAutomatic, isChecked } from "@/lib/curation";
import { getConsolidation, getIndex } from "@/lib/data";
import { formatDate, localePath } from "@/lib/format";
import { ACT_PARAMS, ACT_VID, PAGE_SIZE, actFilterQuery, facetCounts, filterActsBy, hrefWith, isFiltered, listCanonical, matchesName, one, pageParam, paginate, parseActFilter, unknownParams, type ActVid, type RawQuery } from "@/lib/list-query";
import { staticPageMeta } from "@/lib/meta";
import type { Lang } from "@/lib/trust";
import { num } from "@/lib/ui/num";

type Params = Promise<{ locale: string }>;

/** The acts we know of and do not show (`index.heldBack`), as a value of `vid`. */
const HELD = "zadarzhani";
const CONTACT = "mailto:inquiry@koigonapisa.bg";

export async function generateMetadata({ searchParams }: { searchParams: Promise<RawQuery> }): Promise<Metadata> {
  const index = getIndex();
  return staticPageMeta("pokritie", listCanonical("/pokritie", await searchParams, Math.ceil((index.acts.length + (index.heldBack?.length ?? 0)) / PAGE_SIZE)));
}

/**
 * „Какво проверяваме“: one table of every act we know, where its text comes from and how complete it
 * is; the laws in force we do not show yet are rows of the same table, with the reason.
 */
export default async function CoveragePage({ params, searchParams }: { params: Params; searchParams: Promise<RawQuery> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const lang = locale as Lang;
  const raw = await searchParams;
  const t = await getTranslations("coverage");
  const tl = await getTranslations("list");
  const index = getIndex();
  const all = index.acts;
  const facts = actFacts();

  const onlyHeld = one(raw.vid) === HELD;
  const filter = parseActFilter(raw);
  const scope = onlyHeld ? HELD : filter.vid.length === 1 ? filter.vid[0]! : "vsichki";
  const vid = scope === "vsichki" ? undefined : scope;
  const query = { ...actFilterQuery(filter), vid };

  const byShort = (a: { short: string }, b: { short: string }) => a.short.localeCompare(b.short, "bg");
  const place = (a: ActSummary) => (isChecked(a.slug) ? 0 : isAutomatic(a) ? 2 : 1);
  const acts = onlyHeld ? [] : filterActsBy(all, filter, facts).sort((a, b) => place(a) - place(b) || byShort(a, b));
  // of a law we do not show we know only its name: any other filter leaves it out
  const byNameOnly = !isFiltered(actFilterQuery(filter), ["q", "vid"]);
  const held = byNameOnly ? heldBackRows(index.heldBack).filter((h) => matchesName({ ...h, slug: h.short }, filter.q)) : [];
  const entries: CoverageEntry[] = [...acts.map((act) => ({ act })), ...(scope === "vsichki" || onlyHeld ? held.map((h) => ({ held: h })) : [])];
  const paged = paginate(entries, pageParam(raw));

  const ui = await actFilterUi(all, filter, facts, "/pokritie", query, ["tip", "komisia", "izvor"]);
  const clearHref = hrefWith("/pokritie", { vid }, {});
  const counts = facetCounts(all, filter, "vid", ACT_VID, facts);
  const tabs = [
    { key: "vsichki", count: counts.kurirani + counts.avtomatichni + held.length },
    { key: "provereni", count: counts.provereni },
    { key: "kurirani", count: counts.kurirani },
    { key: "avtomatichni", count: counts.avtomatichni },
    ...(index.heldBack?.length ? [{ key: HELD, count: held.length }] : []),
  ];
  const covered = lawsCovered(index);
  const nowhere = Boolean(filter.q) && byNameOnly && !entries.length && scope === "vsichki";

  return (
    <Wrap className="pb-16">
      <HashToQuery
        rules={[
          { hash: "denominators", param: "izgled", value: "znamenateli" },
          { hash: "deliberate", param: "izgled", value: "umishleni" },
          { hash: "held-back", param: "vid", value: HELD },
        ]}
        path={localePath(lang, "/pokritie")}
      />
      <ListHead title={t("title")} count={tl("actsCount", { count: entries.length })} active={<ActiveFilters items={ui.chips} clearHref={clearHref} />}>
        <FilterBar action={localePath(lang, "/pokritie")} label={tl("filters")} count={ui.chips.filter((c) => c.key !== "q").length} lead={<NameField value={filter.q} />}>
          <Fields facets={ui.facets} hidden={{ vid, ot: filter.ot === undefined ? undefined : String(filter.ot), do: filter.do === undefined ? undefined : String(filter.do) }} q={filter.q} />
        </FilterBar>
        <TabLinks label={t("scope.label")} current={scope} items={tabs.map((x) => ({ ...x, href: hrefWith("/pokritie", query, { vid: x.key === "vsichki" ? undefined : (x.key as ActVid) }), label: t(`scope.${x.key}`) }))} />
      </ListHead>
      <div className="mb-3 empty:hidden">
        <AddressNotice unknown={unknownParams(raw, { ...ACT_PARAMS, vid: (s) => s === HELD || ACT_PARAMS.vid!(s) })} asked={pageParam(raw)} page={paged.page} />
      </div>
      {entries.length ? (
        <>
          <CoverageTable rows={paged.rows.map((e) => ("act" in e ? { ...e, row: coveredRow(e.act, getConsolidation(e.act.slug)) } : e))} lang={lang} />
          <div className="mt-6 grid grid-cols-1 gap-6">
            <Pagination paged={paged} href={(p) => hrefWith("/pokritie", query, { str: p })} />
            <div className="grid max-w-[46em] grid-cols-1 gap-2 text-small text-ink-2">
              <p>{t("deck", { shown: num(covered.shown), known: num(covered.known), other: covered.other })} {t("asOf", { date: formatDate(index.asOf, lang) })}.</p>
              <p>{t("completeNote")}</p>
            </div>
          </div>
        </>
      ) : (
        <EmptyState
          title={nowhere ? t("notCovered") : tl("empty")}
          actions={
            <>
              {isFiltered(query, ["vid"]) ? <ButtonLink href={clearHref} variant="primary" scroll={false}>{tl("clearFilters")}</ButtonLink> : <ButtonLink href="/pokritie" variant="primary">{t("showAll")}</ButtonLink>}
              {nowhere ? <TextLink look="action" href={CONTACT}>{t("suggest")}</TextLink> : null}
            </>
          }
        >
          {nowhere ? t("outsideText") : null}
        </EmptyState>
      )}
      {nowhere ? null : (
        <Section title={t("outside")} id="izvan">
          <p className="max-w-[46em] text-ink-2">{t("outsideText")}</p>
          <p className="mt-2.5"><TextLink look="action" href={CONTACT}>{t("suggest")}</TextLink></p>
        </Section>
      )}
    </Wrap>
  );
}
