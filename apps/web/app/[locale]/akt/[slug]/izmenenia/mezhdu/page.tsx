// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ChangeContents } from "@/components/act/change-contents";
import { ChangeItem } from "@/components/act/change-item";
import { HashPage } from "@/components/act/hash-page";
import { LawChip, LawLink } from "@/components/act/law-link";
import { RangeForm } from "@/components/act/range-form";
import { ActName } from "@/components/ui/cite";
import { PageHead, Rows, Section, Wrap } from "@/components/ui/layout";
import { Breadcrumb, Pagination } from "@/components/ui/navigation";
import { Notice } from "@/components/ui/notice";
import { EmptyState } from "@/components/ui/states";
import { DiffLegend } from "@/components/ui/word-diff";
import { pageParam } from "@/lib/act-part";
import { getAct, getIndex, knownFrom } from "@/lib/data";
import { formatDate, localePath } from "@/lib/format";
import { articleSlug, changesBetween, changesUnder, gather, issueKey, rangeOf } from "@/lib/legal/changes";
import { firstDay } from "@/lib/legal/day-scope";
import { isIsoDate } from "@/lib/legal/timeline";
import { shortCitation } from "@/lib/ui/cite-words";
import { paginate } from "@/lib/list-query";
import type { Lang } from "@/lib/trust";

/** Rendered per request: the two days come from `?ot=` and `?do=`, one provision from `?tekst=`. */
export const dynamic = "force-dynamic";

type Params = Promise<{ locale: string; slug: string }>;
type Search = Promise<{ ot?: string | string[]; do?: string | string[]; str?: string | string[]; tekst?: string | string[] }>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
const PER_PAGE = 50;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale, slug } = await params;
  const act = getAct(slug);
  if (!act) return {};
  const t = await getTranslations({ locale, namespace: "changes" });
  return {
    title: t("betweenMetaTitle", { act: act.summary.short }),
    alternates: { canonical: localePath(locale as Lang, `/akt/${slug}/izmenenia/mezhdu`) },
    robots: { index: false },
  };
}

const yearsBefore = (day: string, n: number) => `${Number(day.slice(0, 4)) - n}${day.slice(4).replace(/^-02-29$/, "-02-28")}`;

/** What changed in an act, or in one provision of it (`?tekst=chl-183/al-1`), between any two days: provision by provision, word by word. */
export default async function ChangesBetween({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const act = getAct(slug);
  if (!act) notFound();
  const lang = locale as Lang;
  const t = await getTranslations("changes");
  const q = await searchParams;
  const { asOf } = getIndex();
  const { short } = act.summary;
  const first = knownFrom(slug) ?? firstDay(act) ?? asOf;
  const base = `/akt/${slug}/izmenenia/mezhdu`;
  const text = one(q.tekst);
  const unit = text ? act.units.find((u) => u.path.length > 0 && u.slug === text) : undefined;
  const what = unit ? shortCitation(unit.label, short) : short;
  const only = unit ? `&tekst=${unit.slug}` : "";
  const date = (d: string) => formatDate(d, lang);

  const ot = one(q.ot);
  const to_ = one(q.do);
  const badFrom = ot !== undefined && !isIsoDate(ot);
  const badTo = to_ !== undefined && !isIsoDate(to_);
  const bad = badFrom || badTo;
  const [from, to] = rangeOf(ot, to_, asOf, first);
  // both days before what we know, or both after it: there is nothing to compare
  const outside = !bad && ot && to_ && ((ot < first && to_ < first) || (ot > asOf && to_ > asOf));
  const same = !bad && !outside && from === to;
  const all = bad || outside || same ? [] : changesBetween(act, from, to, false);
  const changes = unit ? changesUnder(all, unit.slug) : all;
  const listed = gather(act, changes, (article) => article.versions.every((v) => v.span.from > from));
  const paged = paginate(listed, pageParam(one(q.str)) ?? 1, PER_PAGE);
  const href = (n: number) => `${base}?ot=${from}&do=${to}${only}${n > 1 ? `&str=${n}` : ""}`;

  const known = { from: date(first), to: date(asOf) };
  const notice = bad ? undefined
    : outside ? t("outside", known)
    : same ? t("sameDay")
    : (ot && ot !== from && ot !== to) || (to_ && to_ !== to && to_ !== from) ? t("clamped", known)
    : ot && to_ && ot > to_ ? t("swapped")
    : !ot && !to_ ? t("defaultRange")
    : undefined;
  const presets = [
    { label: t("lastYear"), from: yearsBefore(asOf, 1) },
    { label: t("last5"), from: yearsBefore(asOf, 5) },
    { label: t("all"), from: first },
  ].filter((p, i, all) => p.from >= first && all.findIndex((x) => x.from === p.from) === i);

  return (
    <Wrap>
      <PageHead
        trail={<Breadcrumb items={[{ href: `/akt/${slug}`, label: <ActName act={act.summary} /> }, { href: `/akt/${slug}/izmenenia`, label: t("eyebrow") }]} />}
        title={bad || outside || same ? t("betweenHeading") : t("betweenTitle", { act: what, from: date(from), to: date(to) })}
        deck={changes.length ? t("changed", { count: changes.length }) : undefined}
      >
        <RangeForm key={`${from}${to}${bad}`} action={base} text={unit?.slug} min={first} max={asOf} from={badFrom ? undefined : (ot && !badTo && !outside && !same ? from : (ot ?? from))} to={badTo ? undefined : (to_ && !badFrom && !outside && !same ? to : (to_ ?? to))} errorFrom={badFrom ? t("badDate") : undefined} errorTo={badTo ? t("badDate") : undefined} />
        <nav aria-label={t("presets")} className="mt-4 flex flex-wrap gap-2 print:hidden">
          {presets.map((p) => <LawChip key={p.from} href={`${base}?ot=${p.from}&do=${asOf}${only}`} current={!bad && from === p.from && to === asOf}>{p.label}</LawChip>)}
        </nav>
        {unit && all.length > changes.length ? <p className="mt-4 print:hidden"><LawLink look="action" href={`${base}?ot=${from}&do=${to}`}>{t("wholeAct", { act: short })}</LawLink></p> : null}
        {notice ? <Notice testId="notice" className="mt-5 max-w-[46rem]">{notice}</Notice> : null}
      </PageHead>

      {changes.length ? (
        <Section id="promeni" title={t("contents")}>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <DiffLegend />
            <p className="text-small text-ink-2">{t("legend")}</p>
          </div>
          <ChangeContents changes={listed} perPage={PER_PAGE} page={paged.page} href={href} label={t("jump")} />
          <HashPage />
          <Rows className="mt-4" testId="changes">
            {paged.rows.map((c, i) => (
              <ChangeItem
                key={c.unit.slug}
                change={c}
                first={!i || articleSlug(paged.rows[i - 1]!.unit) !== articleSlug(c.unit)}
                href={(u) => `/akt/${slug}/${u}${to === asOf ? "" : `?den=${to}`}`}
                meta={c.by.map((dv) => <LawLink key={issueKey(dv)} href={`/akt/${slug}/izmenenia/${issueKey(dv)}#${c.unit.slug}`}>{`ДВ, бр. ${dv.number}/${dv.year}`}</LawLink>)}
              />
            ))}
          </Rows>
          <Pagination paged={paged} href={href} label={t("pagesLabel")} />
        </Section>
      ) : !bad && !outside && !same ? (
        <div className="mt-8 max-w-[46rem]"><EmptyState icon="calendar" title={t("noChange", { from: date(from), to: date(to), act: what })} /></div>
      ) : null}
    </Wrap>
  );
}
