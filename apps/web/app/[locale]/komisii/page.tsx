// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { HashToQuery } from "@/components/hash-to-query";
import { CommitteePicker } from "@/components/lists/committee-picker";
import { CommitteeSheet } from "@/components/lists/committee-sheet";
import { Wrap } from "@/components/ui/layout";
import { committeeLists, committeeRows } from "@/lib/committee-list";
import { COMMITTEES } from "@/lib/committees";
import { getActsLight } from "@/lib/data";
import { localePath } from "@/lib/format";
import { ACT_PARAMS, DEFECT_KINDS, PAGE_PARAMS, listCanonical, many, one, unknownParams, yearRange, type RawQuery } from "@/lib/list-query";
import { pageMeta, staticPageMeta } from "@/lib/meta";
import type { Lang } from "@/lib/trust";

type Params = Promise<{ locale: string }>;

const TIER_PARAM = { yurist: "proven", veroyatno: "probable" } as const;
const TIERS = Object.keys(TIER_PARAM) as (keyof typeof TIER_PARAM)[];

/** The one committee an address asks for, if it asks for one we know. */
const only = (raw: RawQuery) => {
  const ids = many(raw.komisia, Object.keys(COMMITTEES.committees));
  return ids.length === 1 ? ids[0]! : undefined;
};

export async function generateMetadata({ searchParams }: { searchParams: Promise<RawQuery> }): Promise<Metadata> {
  const raw = await searchParams;
  const id = only(raw);
  if (!id) return staticPageMeta("komisii", listCanonical("/komisii", raw));
  // one committee's list is a page of its own: sent to somebody, it must arrive as that committee's
  const t = await getTranslations("committees");
  const list = committeeLists(getActsLight()).find((l) => l.id === id)!;
  const acts = list.acts.filter((a) => a.breaks.length).length;
  return pageMeta({ title: list.name, description: t("sheetDescription", { problems: list.total, acts }), path: `/komisii?komisia=${id}` });
}

/**
 * „Комисии“ (#70): what each committee of the National Assembly could repair. Without a choice, the
 * committees with their numbers; with one, its problems act by act, to copy, send or print.
 */
export default async function CommitteesPage({ params, searchParams }: { params: Params; searchParams: Promise<RawQuery> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const lang = locale as Lang;
  const raw = await searchParams;
  const lists = committeeLists(getActsLight());
  const rows = committeeRows(lists);
  const id = only(raw);
  const tierParams = many(raw.problemi, TIERS);
  const slugs = new Set(rows.map((r) => r.act));
  const filter = {
    komisia: many(raw.komisia, Object.keys(COMMITTEES.committees)),
    akt: many(raw.akt, (s) => slugs.has(s)),
    tier: tierParams.map((p) => TIER_PARAM[p]),
    defekt: many(raw.defekt, DEFECT_KINDS),
    ...yearRange(raw),
  };
  const query = { komisia: filter.komisia, akt: filter.akt, problemi: tierParams, defekt: filter.defekt, ot: filter.ot, do: filter.do };
  const view = {
    lists,
    rows,
    filter,
    query,
    tierParams,
    raw,
    lang,
    unknown: unknownParams(raw, { ...PAGE_PARAMS, defekt: ACT_PARAMS.defekt!, problemi: (s) => (TIERS as string[]).includes(s), akt: (s) => slugs.has(s) }),
    noSuchCommittee: one(raw.komisia) !== "" && !filter.komisia.length,
  };
  return (
    <Wrap className="pb-16">
      <HashToQuery rules={[{ hash: "k-", param: "komisia" }]} path={localePath(lang, "/komisii")} />
      {id ? <CommitteeSheet {...view} list={lists.find((l) => l.id === id)!} /> : <CommitteePicker {...view} />}
    </Wrap>
  );
}
