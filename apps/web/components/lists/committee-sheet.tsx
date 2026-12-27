// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Finding } from "@murtvi/schema";
import { getTranslations } from "next-intl/server";
import { ButtonLink } from "@/components/ui/button";
import { CiteText } from "@/components/ui/cite";
import { CopyButton, ShareButton } from "@/components/ui/copy-button";
import { FilterBar } from "@/components/ui/filter-bar";
import { Meta, PageHead, Rows, Section } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { TierMark } from "@/components/ui/marks";
import { Breadcrumb, Pagination } from "@/components/ui/navigation";
import { NoJs } from "@/components/ui/notice";
import { EmptyState } from "@/components/ui/states";
import { GlossaryTerm } from "@/components/ui/term";
import { brokenAge } from "@/lib/broken-age";
import { committeeMarkdown, filterCommitteeRows, rowsByAct, sinceAtLeast, type CommitteeList } from "@/lib/committee-list";
import { COMMITTEES } from "@/lib/committees";
import { getActLight, getIndex } from "@/lib/data";
import { formatDate, localePath } from "@/lib/format";
import { hrefWith, pageParam, paginate, queryString } from "@/lib/list-query";
import { committeeChips, committeeFacets, type CommitteeView } from "./committee-view";
import { AddressNotice, Fields, ResultLine, TrustNote } from "./list-parts";

/** From this many problems on, a middle value says something. */
const ENOUGH = 5;

/** One committee: what it could repair, act by act, ready to be copied, sent or printed. */
export async function CommitteeSheet({ list, ...view }: CommitteeView & { list: CommitteeList }) {
  const { rows, filter, query, raw, lang, unknown } = view;
  const t = await getTranslations("committees");
  const tl = await getTranslations("list");
  const tk = await getTranslations("kind");
  const { asOf } = getIndex();
  const about = COMMITTEES.committees[list.id]!;
  const home = `/komisii?komisia=${list.id}`;

  const mine = filterCommitteeRows(rows, { komisia: [list.id] });
  const matched = filterCommitteeRows(rows, filter);
  const acts = rowsByAct(matched);
  const paged = paginate(acts.flatMap((a) => a.rows), pageParam(raw));
  const shown = rowsByAct(paged.rows).sort((a, b) => acts.findIndex((x) => x.slug === a.slug) - acts.findIndex((x) => x.slug === b.slug));

  const facets = await committeeFacets(view);
  const chips = await committeeChips(view, facets);
  const rest = queryString({ ...query, komisia: undefined });
  const withProblems = list.acts.filter((a) => a.breaks.length).length;
  const signals = list.acts.reduce((n, a) => n + a.signals, 0);
  const age = brokenAge(mine.map((r) => r.finding), asOf);
  const years = [...new Set(mine.map((r) => Number(r.finding.brokenSince?.date.slice(0, 4))).filter(Boolean))].sort((a, b) => b - a);
  const copy = committeeMarkdown({ id: list.id, name: list.name, acts: acts.map((a) => ({ ...a, breaks: a.rows.map((r) => r.finding), signals: 0 })) }, lang, asOf, (k) => tk(k), rest);

  return (
    <>
      <PageHead
        trail={<Breadcrumb items={[{ href: "/komisii", label: t("title") }]} />}
        title={about.name}
        deck={list.total ? <>{t(withProblems === list.acts.length ? "summaryAll" : "summary", { breaks: list.total, acts: withProblems, all: list.acts.length })}{age && age.count >= ENOUGH && age.median >= 2 ? ` ${t("median", { years: Math.floor(age.median) })}` : ""}</> : undefined}
      >
        {list.total ? (
          <div className="flex flex-wrap items-start gap-2.5">
            {matched.length ? <CopyButton text={copy} variant="primary">{t("copy")}</CopyButton> : null}
            <ShareButton url={rest ? `${home}&${rest}` : home} title={list.name} />
            <ButtonLink icon="download" href={`/api/v1/digest?committee=${list.id}&lang=${lang}`} download={`komisia-${list.id}.md`}>{t("digest")}</ButtonLink>
          </div>
        ) : null}
        <Meta className="mt-3">
          {about.current ? null : <span>{t("past", { assembly: about.assembly })}</span>}
          <TextLink href={list.url}>{t("official")}</TextLink>
        </Meta>
        <div className="mt-3"><NoJs>{t("noJs")}</NoJs></div>
      </PageHead>

      {list.total ? (
        <>
          <div className="mt-6 grid grid-cols-1 gap-4">
            {mine.length > 1 ? (
              <FilterBar action={localePath(lang, "/komisii")} label={tl("filters")} count={chips.length}>
                <Fields facets={facets} years={{ label: tl("godinaBroken"), list: years, ot: filter.ot, do: filter.do }} hidden={{ komisia: list.id }} />
              </FilterBar>
            ) : null}
            <AddressNotice unknown={unknown} asked={pageParam(raw)} page={paged.page} />
            <ResultLine chips={chips} clearHref={home} count={tl("problemsCount", { count: matched.length })} />
          </div>
          {matched.length ? (
            <div data-testid="results">
              {shown.map((a) => {
                const act = getActLight(a.slug)?.summary ?? { short: a.short, title: a.title };
                const all = acts.find((x) => x.slug === a.slug)!.rows.length;
                return (
                  <Section
                    key={a.slug}
                    id={`z-${a.slug}`}
                    className="!mt-8"
                    title={<TextLink look="quiet" href={`/akt/${a.slug}`}>{act.title}</TextLink>}
                    action={<span className="text-small text-ink-2">{tl("problemsCount", { count: all })}</span>}
                  >
                    <Rows tight>
                      {a.rows.map(({ finding: f }) => <li key={f.id}><Problem f={f} since={sinceOf(f)} kind={tk(f.kind)} /></li>)}
                    </Rows>
                  </Section>
                );
              })}
            </div>
          ) : (
            <div className="mt-4"><EmptyState title={tl("empty")} actions={<ButtonLink href={home} variant="primary" scroll={false}>{tl("clearFilters")}</ButtonLink>} /></div>
          )}
        </>
      ) : (
        <div className="mt-6"><EmptyState good title={t("none")} actions={<TextLink look="action" href="/komisii">{t("all")}</TextLink>} /></div>
      )}

      <div className="mt-8 grid grid-cols-1 gap-2">
        {matched.length ? <Pagination paged={paged} href={(p) => hrefWith("/komisii", query, { str: p })} /> : null}
        <TrustNote findings={matched.map((r) => r.finding)} />
        <p className="max-w-[46em] text-small text-ink-2">
          {signals ? `${t("signals", { count: signals })} ` : ""}{t.rich("basis", { assembly: about.assembly, date: formatDate(asOf, lang), term: (c) => <GlossaryTerm id="vodeshta-komisia">{c}</GlossaryTerm> })}
        </p>
      </div>
    </>
  );

  function sinceOf(f: Finding): string {
    if (!f.brokenSince) return t("sinceUnknown");
    return t(sinceAtLeast(f) ? "sinceAtLeast" : "since", { date: formatDate(f.brokenSince.date, lang) });
  }
}

/** One problem in one line and a half: from where to where, what is wrong, since when, how sure. */
function Problem({ f, since, kind }: { f: Finding; since: string; kind: string }) {
  const cite = (u: Finding["src"]) => {
    const act = getActLight(u.act)?.summary;
    return <CiteText label={u.label} act={act} />;
  };
  return (
    <>
      <h3 className="font-sans text-ui font-semibold"><TextLink look="quiet" href={`/nahodka/${f.id}`}>{cite(f.src)} → {cite(f.tgt)}</TextLink></h3>
      <Meta className="mt-1"><TierMark tier={f.tier} /><span>{kind}</span><span>{since}</span></Meta>
    </>
  );
}
