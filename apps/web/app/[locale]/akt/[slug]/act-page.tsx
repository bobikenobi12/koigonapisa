// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ActProblems } from "@/components/act/act-problems";
import { ActText } from "@/components/act/act-text";
import "@/components/act/act-text.css";
import { IssueRow } from "@/components/act/issue-row";
import { DayScope } from "@/components/day";
import { DayGapNotice } from "@/components/day-gap";
import { JsonLd } from "@/components/json-ld";
import { MissingPage, missingMeta } from "@/components/missing-page";
import { FollowButton } from "@/components/watch/follow-button";
import { Button, ButtonLink } from "@/components/ui/button";
import { CiteText } from "@/components/ui/cite";
import { CopyButton } from "@/components/ui/copy-button";
import { SearchInput } from "@/components/ui/field";
import { Band, Columns, Meta, PageHead, Rows, Section, Wrap } from "@/components/ui/layout";
import { LawLink, PlainLink } from "@/components/act/law-link";
import { TextLink } from "@/components/ui/link";
import { Badge, StateMark } from "@/components/ui/marks";
import { Breadcrumb, Disclosure } from "@/components/ui/navigation";
import { Notice } from "@/components/ui/notice";
import { Explained } from "@/components/ui/term";
import { TimelineScrubber, type TimeStop } from "@/components/ui/timeline-scrubber";
import { contentsHtml, contentsOf } from "@/lib/act-contents";
import { DELIBERATE_RULE, actHeadline } from "@/lib/buckets";
import { isAutomatic } from "@/lib/curation";
import { copyWords, isWhole } from "@/lib/legal/text-basis";
import { getAct, getConsolidation, getCopies, getIndex, knownFrom } from "@/lib/data";
import { formatDate, formatDv } from "@/lib/format";
import { ACTS_CRUMB, breadcrumbLd, legislationLd } from "@/lib/jsonld";
import { issueKey, issueStats, type IssueStat } from "@/lib/legal/changes";
import { dayGap, firstDay, type DayGap } from "@/lib/legal/day-scope";
import { SITE_NAME, cardImage, pageMeta } from "@/lib/meta";
import { shortLabel } from "@/lib/problem";
import { problemsOn, readerLayout } from "@/lib/reader-html";
import { effectiveDays } from "@/lib/effective-days";
import type { Lang } from "@/lib/trust";
import { actTitle } from "@/lib/view";
import { joined } from "@/lib/ui/cite-words";

/**
 * An act on one day: what it is, its problems, the text through the years, the contents, the ДВ issues
 * that changed it and the text itself with who wrote each line. The browser gets HTML and no copy of
 * the act (docs/DESIGN.md „Performance budget“). Four routes draw it, all kept in Next's page cache
 * (docs/RENDERING.md „The page cache“): `page.tsx`, `chast/[part]` for a part of a long text, and the
 * same two under `den/[day]` for another day. proxy.ts rewrites `?den=` and `?chast=` to them.
 */
export async function actMetadata(locale: string, slug: string): Promise<Metadata> {
  const act = getAct(slug);
  if (!act) return missingMeta(locale);
  const lang = locale as Lang;
  const s = act.summary;
  const head = actHeadline(s);
  const t = await getTranslations({ locale, namespace: "seo" });
  return pageMeta({
    title: `${s.short} – ${actTitle(act, lang)}`,
    description: t("act", { short: s.short, defects: s.health.findings.proven + s.health.findings.probable, signals: head.signals, references: s.health.references }),
    path: `/akt/${slug}`,
    type: "article",
    // the day route (den/[day]) has no card file of its own
    image: cardImage(`/akt/${slug}`),
    imageAlt: `${SITE_NAME} · ${s.short}`,
  });
}

/** How many ДВ issues stand beside the contents; all of them are on /izmenenia. */
const ISSUES_FIRST = 5;

/** The issues as the timeline's bars: one per day on which something changed. The act's first text is the start of the line, not a change. */
function timeStops(stats: IssueStat[], effective: Record<string, string>, from: string, asOf: string): TimeStop[] {
  const days = new Map<string, TimeStop>();
  for (const s of stats) {
    const day = effective[issueKey(s.dv)] ?? s.dv.date;
    if (s.start || !s.total || day <= from || day > asOf) continue;
    const label = `ДВ, бр. ${s.dv.number}/${s.dv.year}`;
    const kept = days.get(day);
    days.set(day, kept ? { day, label: `${kept.label}; ${label}`, changed: kept.changed + s.total } : { day, label, changed: s.total });
  }
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
}

export async function ActPage({ locale, slug, day: chosen, badDay, part: asked }: { locale: string; slug: string; /** Unset: the export's day. */ day?: string; /** `?den=` was not a date: the export's day is shown and the page says so. */ badDay?: boolean; /** The part of a long text (`?chast=`), from 1, or all of it. */ part?: number | "vsichki" }) {
  setRequestLocale(locale);
  const act = getAct(slug);
  if (!act) return <MissingPage />;
  const lang = locale as Lang;
  const t = await getTranslations("act");
  const tc = await getTranslations("check");
  const tkind = await getTranslations("actKind");
  const { asOf, demo } = getIndex();
  const day = chosen ?? asOf;
  const s = act.summary;
  const known = knownFrom(slug);
  const layout = readerLayout(act, day);

  // published and not yet in force: there are versions, but no text to read
  const firstLive = act.units.reduce<string | undefined>((a, u) => u.versions.reduce((b, v) => (v.status !== "pending" && (!b || v.span.from < b) ? v.span.from : b), a), undefined);
  const early: DayGap | undefined = !layout.shown.length && firstLive && day < firstLive ? { kind: "before-act", nearest: firstLive > asOf ? asOf : firstLive } : undefined;
  const gap = dayGap(day, { asOf, knownFrom: known, first: firstDay(act) }) ?? early;

  const stats = issueStats(act);
  const effective = effectiveDays(act);
  // the text we start from is the last change we know of; the act's first publication is none
  const changes = stats.filter((x) => x.start !== "enacted");
  const from = known ?? firstLive ?? asOf;
  const stops = timeStops(stats, effective, from, asOf);
  const startOf = (x: IssueStat) => effective[issueKey(x.dv)] ?? x.dv.date;
  const soon = changes.filter((x) => startOf(x) > asOf);

  const problems = gap ? new Map<string, never[]>() : problemsOn(act, day);
  const pages = layout.pages.length;
  const part = asked === "vsichki" || pages === 1 ? (pages === 1 ? 1 : "vsichki") : Math.min(asked ?? 1, pages);
  const contents = gap ? [] : contentsOf(layout, problems, (z) => t(`zone.${z}`));

  const deliberate = act.deliberate ?? [];
  const k = s.kernel;
  const head = actHeadline(s);
  const seen = new Set<string>();
  const issued = stats.find((x) => x.start === "enacted")?.dv ?? act.timeline.find((e) => e.change === "Обнародван")?.dv;
  const last = changes.findLast((x) => startOf(x) <= day)?.dv;
  const cite = `${actTitle(act, lang)} (${[
    issued ? t("citation.issued", { issue: formatDv(issued, lang) }) : null,
    last ? t("citation.last", { issue: formatDv(last, lang) }) : null,
    day !== asOf && !gap ? t("citation.onDay", { date: formatDate(day, lang) }) : null,
  ].filter(Boolean).join("; ")})`;
  const copies = getCopies(slug);
  const copy = copies.length ? copyWords({ scope: "act", kind: "copy", sources: copies }) : undefined;
  const notes = [
    // said before a day is chosen; on an earlier day the notice of the day says it
    known && !gap ? t("textFrom", { date: formatDate(known, lang) }) : null,
    copy ? tc("basis", { ...copy, act: s.short }) : null,
    // what an older day lacks may have been written anew since
    s.partial ? t(copy ? "referencesUnread" : "partialAct") : s.consolidation === "partial" && !(day === asOf && isWhole(s)) ? t("partialNote") : null,
    getConsolidation(slug)?.annexes === "not-modelled" ? t("annexesNotModelled") : null,
    isAutomatic(s) ? t("automaticNote") : null,
  ].filter((x): x is string => x !== null);

  return (
    <DayScope asOf={asOf} day={day}>
      <JsonLd data={[legislationLd(act, { kindLabel: tkind(s.kind), demo }), breadcrumbLd([ACTS_CRUMB, [s.short, `/akt/${slug}`]])]} />
      <Wrap>
        <PageHead trail={<Breadcrumb items={[{ href: "/aktove", label: t("allActs") }]} />} title={actTitle(act, lang)}>
          <Columns split="half">
            <div className="min-w-0">
              <Meta>
                <b>{s.short}</b>
                <StateMark state={s.status === "repealed" ? "repealed" : s.status === "pending" ? "pending" : "live"}>{t(s.status === "repealed" ? "repealed" : s.status === "pending" ? "pendingAct" : "inForce")}</StateMark>
                {s.lastAmended.number ? <LawLink href={`/akt/${slug}/izmenenia/${issueKey(s.lastAmended)}`}>{t("lastChange", { issue: formatDv(s.lastAmended, lang) })}</LawLink> : null}
                {isAutomatic(s) ? <Badge>{t("automatic")}</Badge> : null}
              </Meta>
              <form action="/tarsene" method="get" role="search" className="mt-5 max-w-[34rem] print:hidden">
                <input type="hidden" name="act" value={slug} />
                <SearchInput name="q" required label={t("searchLabel", { act: s.short })} placeholder={t("searchLabel", { act: s.short })}>
                  <Button type="submit" size="sm">{t("searchButton")}</Button>
                </SearchInput>
              </form>
              <div className="mt-4 flex flex-wrap items-start gap-2.5 print:hidden">
                {gap ? null : <ButtonLink href="#tekst" variant="primary" icon="down">{t("toText")}</ButtonLink>}
                <CopyButton text={cite}>{t("cite")}</CopyButton>
                <FollowButton act={slug} name={s.short} />
              </div>
              {notes.length ? <Notice className="mt-5">{notes.map((n) => <p key={n} className="not-first:mt-1.5"><Explained text={n} seen={seen} /></p>)}</Notice> : null}
            </div>
            <div className="min-w-0">
              {badDay ? <Notice testId="notice" className="mb-8">{t("badDay", { date: formatDate(asOf, lang) })}</Notice> : null}
              {gap ? <DayGapNotice gap={gap} day={day} asOf={asOf} act={s.short} href={`/akt/${slug}`} lang={lang} /> : <ActProblems act={act} findings={[...problems.values()].flat()} day={day} asOf={asOf} />}
            </div>
          </Columns>
        </PageHead>
      </Wrap>

      {stops.length ? (
        <Band className="mt-10 print:hidden">
          <section aria-labelledby="godini-h" id="godini">
            <h2 id="godini-h" className="sr-only">{t("time")}</h2>
            <TimelineScrubber stops={stops} from={from} asOf={asOf} path={`/akt/${slug}`} day={gap ? (day < from ? from : asOf) : day} />
            {soon.length ? <p className="mt-3">{soon.slice(0, 3).map((x) => <StateMark key={issueKey(x.dv)} state="pending" className="mr-5">{joined(t("upcoming", { date: formatDate(startOf(x), lang), issue: formatDv(x.dv, lang) }))}</StateMark>)}</p> : null}
          </section>
        </Band>
      ) : null}

      <Wrap>
        <Columns split={gap ? "half" : "main"} className="print:hidden">
          {gap ? null : (
            <Section id="sadarzhanie" title={t("structure")}>
              {/* a string for the same reason as the text: hundreds of links (lib/act-contents.ts) */}
              <ol data-contents="" className="at-toc" dangerouslySetInnerHTML={{ __html: contentsHtml(contents, { slug, day, asOf, part, partOf: layout.partOf, problems, labels: { problems: (count) => `${count} ${t("problemCount", { count })}`, articles: t("articles") } }) }} />
            </Section>
          )}
          {changes.length ? (
            <Section id="izmenenia" title={t("timeline")} action={changes.length > ISSUES_FIRST ? <LawLink href={`/akt/${slug}/izmenenia`} look="action">{t("allChanges", { count: changes.length })}</LawLink> : undefined}>
              <Rows tight>{changes.slice(-ISSUES_FIRST).reverse().map((x) => <IssueRow key={issueKey(x.dv)} slug={slug} stat={x} from={startOf(x)} asOf={asOf} known={known} current={day !== asOf && x.dv === last} />)}</Rows>
            </Section>
          ) : null}
        </Columns>

        {gap ? null : <ActText act={act} layout={layout} part={part} day={day} asOf={asOf} lang={lang} />}

        <div className="mt-12 print:hidden">
          {deliberate.length && !gap ? (
            <Disclosure row id="deliberate" summary={t("deliberate")} note={deliberate.length}>
              <p className="max-w-[46em] text-ink-2">{t("deliberateLede")}</p>
              <Rows tight className="mt-3">
                {deliberate.map((d) => (
                  <li key={d.reference} data-rule={d.rule}>
                    <p>
                      <PlainLink href={`/akt/${d.src.act}/${d.src.slug}${day === asOf ? "" : `?den=${day}`}`}><CiteText label={shortLabel(d.src.label, s.short)} /></PlainLink>: <q>{d.quote}</q>
                    </p>
                    <p className="text-small text-ink-2">{DELIBERATE_RULE[d.rule][lang]}. {d.reason[lang]}</p>
                  </li>
                ))}
              </Rows>
            </Disclosure>
          ) : null}
          {k ? (
            <Disclosure row summary={t("how")}>
              <div data-kernel-checked={k.checked} className="max-w-[46em] space-y-1.5 text-small text-ink-2">
                <p>{t("proves")}</p>
                <p>{t("kernel", { checked: k.checked, date: formatDate(k.asOf, lang), ok: k.ok, defect: k.defect, inactive: k.inactive })}</p>
                {k.outOfScope ? <p>{t("kernelScope", { count: k.outOfScope })}</p> : null}
                {k.unchecked ? <p>{t("kernelUnchecked", { count: k.unchecked })}</p> : null}
                {head.signals ? <p>{t("signalRanges", { count: head.signals })}</p> : null}
                {s.coverage?.aiSteps ? <p>{t("aiSteps", { count: s.coverage.aiSteps })}</p> : null}
                <p><TextLink href="/metodologia">{t("howMore")}</TextLink></p>
              </div>
            </Disclosure>
          ) : null}
          <p className="flex flex-wrap gap-x-6 gap-y-2 border-t border-rule pt-4 text-small">
            <TextLink href={`/akt/${slug}/opengraph-image`}>{t("card")}</TextLink>
            <TextLink href="/za-yuristi">{t("lawyers")}</TextLink>
          </p>
        </div>
      </Wrap>
    </DayScope>
  );
}
