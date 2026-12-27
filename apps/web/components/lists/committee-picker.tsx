// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import { ButtonLink } from "@/components/ui/button";
import { BarList } from "@/components/ui/figure";
import { PageHead } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { EmptyState } from "@/components/ui/states";
import { GlossaryTerm } from "@/components/ui/term";
import { filterCommitteeRows } from "@/lib/committee-list";
import { COMMITTEES } from "@/lib/committees";
import { getIndex } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { hrefWith, isFiltered } from "@/lib/list-query";
import { places } from "@/lib/nav";
import { committeeChips, type CommitteeView } from "./committee-view";
import { AddressNotice, ResultLine, TrustNote } from "./list-parts";

/** Every committee with the number of its problems, the most first; an earlier assembly's at the end. */
export async function CommitteePicker(view: CommitteeView) {
  const { lists, rows, filter, query, unknown, noSuchCommittee, lang } = view;
  const t = await getTranslations("committees");
  const tl = await getTranslations("list");
  // an old address may filter without naming one committee: the numbers follow it and the links keep it
  const matched = filterCommitteeRows(rows, filter);
  const filtered = isFiltered(query);
  const items = lists
    .filter((l) => !filter.komisia.length || filter.komisia.includes(l.id))
    .map((l) => ({ list: l, value: matched.filter((r) => r.committee === l.id).length }))
    .filter((x) => !filtered || x.value > 0)
    .sort((a, b) => Number(b.list.current) - Number(a.list.current) || b.value - a.value || a.list.name.localeCompare(b.list.name, "bg"));

  return (
    <>
      <PageHead title={t("title")} deck={t.rich("deck", { count: rows.length, term: (c) => <GlossaryTerm id="vodeshta-komisia">{c}</GlossaryTerm> })} />
      <div className="mt-6 mb-3 grid grid-cols-1 gap-4">
        <AddressNotice unknown={unknown} asked={1} page={1} extra={noSuchCommittee ? t("unknown") : undefined} />
        {filtered ? <ResultLine chips={await committeeChips(view)} clearHref="/komisii" count={tl("problemsCount", { count: matched.length })} /> : null}
      </div>
      {items.length ? (
        <div data-testid="results" className="max-w-[60rem]">
          <BarList items={items.map(({ list, value }) => ({ key: list.id, label: list.name, value, href: hrefWith("/komisii", query, { komisia: [list.id] }) }))} />
        </div>
      ) : (
        <EmptyState title={tl("empty")} actions={<ButtonLink href="/komisii" variant="primary">{tl("clearFilters")}</ButtonLink>} />
      )}
      <div className="mt-6 grid grid-cols-1 gap-2">
        <TrustNote findings={matched.map((r) => r.finding)} />
        <p className="max-w-[46em] text-small text-ink-2">{t("basis", { assembly: COMMITTEES.assembly, date: formatDate(getIndex().asOf, lang) })}</p>
        {places().some((p) => p.href === "/problemi") ? <p><TextLink look="action" href="/problemi">{t("allProblems")}</TextLink></p> : null}
      </div>
    </>
  );
}
