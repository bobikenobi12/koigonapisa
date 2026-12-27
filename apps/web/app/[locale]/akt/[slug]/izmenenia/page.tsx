// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { IssueRow } from "@/components/act/issue-row";
import { RangeForm } from "@/components/act/range-form";
import { MissingPage, missingMeta } from "@/components/missing-page";
import { ActName } from "@/components/ui/cite";
import { PageHead, Rows, Section, Wrap } from "@/components/ui/layout";
import { Breadcrumb, Disclosure } from "@/components/ui/navigation";
import { EmptyState } from "@/components/ui/states";
import { getAct, getAllFindings, getIndex, knownFrom } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { issueKey, issueStats, type IssueStat } from "@/lib/legal/changes";
import { firstDay } from "@/lib/legal/day-scope";
import { cardImage, pageMeta } from "@/lib/meta";
import { effectiveDays } from "@/lib/effective-days";

export function generateStaticParams() {
  return [];
}

export const dynamicParams = true;

type Params = Promise<{ locale: string; slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale, slug } = await params;
  const act = getAct(slug);
  if (!act) return missingMeta(locale);
  const t = await getTranslations({ locale, namespace: "changes" });
  const ts = await getTranslations({ locale, namespace: "seo" });
  return pageMeta({ title: t("listTitle", { act: act.summary.short }), description: ts("changes", { short: act.summary.short }), path: `/akt/${slug}/izmenenia`, image: cardImage(`/akt/${slug}`) });
}

/** This many of the newest years stand open. */
const OPEN = 3;

/** How many references, in any act, stopped working with each issue of this one. Signals are not counted: they may work. */
function brokenBy(slug: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const f of getAllFindings()) {
    const dv = f.brokenSince?.cause?.dv;
    if (f.tgt.act !== slug || f.tier === "signal" || !dv) continue;
    out.set(issueKey(dv), (out.get(issueKey(dv)) ?? 0) + 1);
  }
  return out;
}

/** Every ДВ issue that changed the act, newest first, by year; and any two days compared. */
export default async function ChangesList({ params }: { params: Params }) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const act = getAct(slug);
  if (!act) return <MissingPage />;
  const t = await getTranslations("changes");
  const { asOf } = getIndex();
  const { short } = act.summary;
  const stats = [...issueStats(act)].reverse();
  const effective = effectiveDays(act);
  const broke = brokenBy(slug);
  const years = new Map<number, IssueStat[]>();
  for (const s of stats) years.set(s.dv.year, [...(years.get(s.dv.year) ?? []), s]);
  const row = (s: IssueStat) => {
    const key = issueKey(s.dv);
    return <IssueRow key={key} slug={slug} stat={s} from={effective[key] ?? s.dv.date} asOf={asOf} known={knownFrom(slug)} broke={broke.get(key)} />;
  };
  return (
    <Wrap>
      <PageHead
        trail={<Breadcrumb items={[{ href: `/akt/${slug}`, label: <ActName act={act.summary} /> }]} />}
        title={t("listTitle", { act: short })}
        deck={stats.length ? t("listLede", { count: stats.length }) : undefined}
      />
      <div className="grid grid-cols-1 gap-x-9 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Section id="broeve" title={t("eyebrow")}>
          {stats.length ? (
            [...years].map(([year, list], i) => (
              <Disclosure key={year} row open={i < OPEN} summary={year} note={t("years", { count: list.length })}>
                <Rows tight>{list.map(row)}</Rows>
              </Disclosure>
            ))
          ) : (
            <EmptyState title={t("noIssues", { act: short })} />
          )}
        </Section>
        <Section id="sravnete" title={t("betweenHeading")} className="max-lg:order-first">
          <RangeForm action={`/akt/${slug}/izmenenia/mezhdu`} min={knownFrom(slug) ?? firstDay(act) ?? asOf} max={asOf} to={asOf} />
          <p className="mt-3 text-small text-ink-2">{t("knownDays", { from: formatDate(knownFrom(slug) ?? firstDay(act) ?? asOf, "bg"), to: formatDate(asOf, "bg") })}</p>
        </Section>
      </div>
    </Wrap>
  );
}
