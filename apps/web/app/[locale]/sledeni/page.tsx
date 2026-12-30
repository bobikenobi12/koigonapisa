// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { LawLink } from "@/components/act/law-link";
import { ActName, CiteText } from "@/components/ui/cite";
import { ButtonLink } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { Columns, PageHead, Rows, Section, Wrap } from "@/components/ui/layout";
import { Pagination } from "@/components/ui/navigation";
import { EmptyState } from "@/components/ui/states";
import { UnfollowButton } from "@/components/watch/follow-button";
import { IssueBlock } from "@/components/watch/issue-block";
import { getActLight, getAllFindings, getIndex } from "@/lib/data";
import { failOnRequest } from "@/lib/e2e-fault";
import { formatDate } from "@/lib/format";
import { newsFor, newsFrom, placeOf, slugLabel, type Follow } from "@/lib/legal/watch";
import { pageParam, paginate, type RawQuery } from "@/lib/list-query";
import { shortCitation } from "@/lib/ui/cite-words";
import { changeLogs, followsOf, watcher, type Watcher } from "@/lib/watches";

/** One account's page: drawn per request, kept nowhere. */
export const dynamic = "force-dynamic";

/** Issues on one page. */
const PER_PAGE = 10;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("watch");
  return { title: t("title"), robots: { index: false } };
}

/** What the account follows, or undefined when the store did not answer. */
async function read(): Promise<{ who: Watcher; items: Follow[] } | undefined> {
  try {
    await failOnRequest();
    const who = await watcher();
    // an act we no longer publish has no page and no news
    return { who, items: who.ok ? (await followsOf(who.id)).filter((f) => getActLight(f.act)) : [] };
  } catch {
    return undefined;
  }
}

/** The acts and provisions somebody follows, and what each issue of ДВ changed in them. */
export default async function FollowedPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<RawQuery> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const got = await read();
  if (got && !got.who.ok) redirect("/dostup");
  const t = await getTranslations("watch");
  if (!got) return <Wrap className="pb-16"><PageHead title={t("title")} /><div className="mt-8"><ErrorState reason="unavailable" retryHref="/sledeni" /></div></Wrap>;
  if (!got.items.length)
    return (
      <Wrap className="pb-16">
        <PageHead title={t("title")} />
        <div className="mt-8"><EmptyState icon="calendar" title={t("empty")} actions={<ButtonLink href="/aktove" variant="primary">{t("toActs")}</ButtonLink>}>{t("emptyHow")}</EmptyState></div>
      </Wrap>
    );
  const { asOf } = getIndex();
  const from = newsFrom(asOf);
  const log = changeLogs();
  const news = newsFor(got.items, { log, findings: getAllFindings(), asOf, from });
  const paged = paginate(news, pageParam(await searchParams), PER_PAGE);
  const list = got.items
    .map((f) => ({ f, act: getActLight(f.act)!.summary, slug: placeOf(f, log(f.act).changes, asOf) }))
    .sort((a, b) => a.act.short.localeCompare(b.act.short, "bg") || a.slug.localeCompare(b.slug, "en", { numeric: true }));
  return (
    <Wrap className="pb-16">
      <PageHead title={t("title")} aside={t("asOf", { date: formatDate(asOf, "bg") })} />
      <Columns className="mt-8">
        <Section id="promeni" title={t("changes")} className="!mt-0">
          {news.length ? (
            <>
              <div data-testid="results">{paged.rows.map((n) => <IssueBlock key={`${n.dv.year}-${n.dv.number}`} news={n} asOf={asOf} />)}</div>
              <Pagination paged={paged} href={(n) => (n > 1 ? `/sledeni?str=${n}` : "/sledeni")} />
            </>
          ) : (
            <div className="mt-4"><EmptyState good title={t("quiet", { date: formatDate(from, "bg") })} /></div>
          )}
        </Section>
        <Section id="spisak" title={t("list")} className="!mt-0">
          <Rows tight testId="followed">
            {list.map(({ f, act, slug }) => (
              <li key={`${f.act}/${f.slug}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <LawLink href={slug ? `/akt/${f.act}/${slug}` : `/akt/${f.act}`}>{slug ? <CiteText label={slugLabel(slug)} act={act} /> : <ActName act={act} />}</LawLink>
                <UnfollowButton act={f.act} unit={slug} name={slug ? shortCitation(slugLabel(slug), act.short) : act.short} />
              </li>
            ))}
          </Rows>
        </Section>
      </Columns>
    </Wrap>
  );
}
