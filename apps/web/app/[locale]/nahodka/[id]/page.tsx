// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Finding } from "@murtvi/schema";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DayScope } from "@/components/day";
import { JsonLd } from "@/components/json-ld";
import { missingMeta } from "@/components/missing-page";
import { Evidence } from "@/components/problem/evidence";
import { MissingProblem } from "@/components/problem/missing-problem";
import { ProblemCompare } from "@/components/problem/problem-compare";
import { ProblemDay } from "@/components/problem/problem-day";
import { ProblemRows } from "@/components/problem/problem-rows";
import { ButtonLink } from "@/components/ui/button";
import { CiteText, Words } from "@/components/ui/cite";
import { CopyButton, PrintButton, ShareButton } from "@/components/ui/copy-button";
import { Icon } from "@/components/ui/icon";
import { InForceStrip } from "@/components/ui/in-force-strip";
import { Meta, PageHead, Section, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { Breadcrumb, Disclosure } from "@/components/ui/navigation";
import { TrustBoundary } from "@/components/ui/notice";
import { Table } from "@/components/ui/table";
import { GlossaryTerm } from "@/components/ui/term";
import { beforeHistory } from "@/lib/broken-since";
import { timingText } from "@/lib/buckets";
import { COMMITTEES, committeeLabel } from "@/lib/committees";
import { findReference, getAct, getAllFindings, getFinding, getIndex, knownFrom } from "@/lib/data";
import { formatDate, formatDv, localePath } from "@/lib/format";
import { ACTS_CRUMB, breadcrumbLd, claimLd } from "@/lib/jsonld";
import { buildDossier } from "@/lib/lawyer-dossier";
import { citingHistory } from "@/lib/legal/second-unit";
import { sourceWords } from "@/lib/legal/source-words";
import { sentenceStart, unbroken } from "@/lib/legal/unit-noun";
import { committeeOf } from "@/lib/list-query";
import { findingMarkdown, findingUrl } from "@/lib/markdown";
import { SITE_HOST, SITE_NAME, cardImage, pageMeta } from "@/lib/meta";
import { opinionsFor } from "@/lib/opinions";
import { plainFinding } from "@/lib/plain";
import { problemView, shortLabel } from "@/lib/problem";
import { placeInAct, problemStrip, relatives, yearsBetween } from "@/lib/problem-page";
import { prerenderedFindings } from "@/lib/render-budget";
import { TIER_LABEL, trustBoundary, type Lang } from "@/lib/trust";
import { citeWords } from "@/lib/ui/cite-words";
import { num } from "@/lib/ui/num";
import { place as dayPlace } from "@/lib/ui/strip";
import { targetsFor } from "@/lib/view";

/** The dictionary entry behind each word of the page's first line (lib/glossary/terms.json). */
const TIER_TERM = { proven: "potvardeno", probable: "veroyatno", signal: "za-proverka" } as const;
const KIND_TERM: Partial<Record<Finding["kind"], string>> = {
  dangling: "nyama-takava",
  absent: "lipsva",
  repealed: "kam-otmenena",
  "ks-voided": "kam-protivokonstitutsionna",
  misdirected: "druga-razporedba",
  ambiguous: "dvusmislen-nomer",
};
/** Rows of a list of related problems before the rest folds. */
const SHOWN = 5;

export function generateStaticParams() {
  return prerenderedFindings(getAllFindings()).map((f) => ({ id: f.id }));
}

// Findings past the prerender budget render on first request (lib/render-budget.ts).
export const dynamicParams = true;

export async function generateMetadata({ params }: { params: Promise<{ locale: string; id: string }> }): Promise<Metadata> {
  const { locale, id } = await params;
  const f = getFinding(id);
  if (!f) return missingMeta(locale);
  const lang = locale as Lang;
  const plain = plainFinding(f, lang);
  const title = `${f.src.label} → ${f.tgt.label} – ${TIER_LABEL[f.tier].bg}`;
  const description = `${getIndex().demo ? (lang === "bg" ? "ДЕМО (измислени данни). " : "DEMO (fictional data). ") : ""}${plain.what} ${plain.why}`;
  const base = pageMeta({
    title,
    description,
    path: localePath(lang, `/nahodka/${id}`),
    type: "article",
    alternates: { "text/markdown": localePath(lang, `/nahodka/${id}.md`), "application/json": `/api/v1/findings/${id}.json` },
    image: cardImage(`/nahodka/${id}`),
  });
  // the share card leads with the one-sentence problem, not the citation pair
  return {
    ...base,
    openGraph: { ...base.openGraph, title: `${plain.what} · ${SITE_NAME}`, description: plain.why },
    twitter: { ...base.twitter, title: plain.what, description: plain.why },
  };
}

export default async function FindingPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const f = getFinding(id);
  if (!f) return <MissingProblem id={id} />;
  const lang = locale as Lang;
  const index = getIndex();
  const t = await getTranslations("finding");
  const tk = await getTranslations("kind");
  const tt = await getTranslations("tier");
  const tl = await getTranslations("lawyers");
  const act = getAct(f.act)!;
  const tgtAct = f.tgt.act === f.act ? act : getAct(f.tgt.act);
  const { slug, short: actShort } = act.summary;
  const ref = findReference(f.reference);
  const dossier = buildDossier(f);
  const view = problemView(f, ref, act, tgtAct);
  const short = (label: string) => shortLabel(label, actShort);
  const date = (d: string) => formatDate(d, "bg");

  // „Чл. 5 от ЗЗД препраща към чл. 7, но …“: the act is named once when both are in it
  const what = unbroken(plainFinding({ ...f, tgt: { ...f.tgt, label: short(f.tgt.label) } }, lang).what);
  const { why } = plainFinding({ ...f, src: { ...f.src, label: short(f.src.label) } }, lang);
  const timing = timingText(f, lang);
  const tb = trustBoundary(f.kind, f.tier, lang, Boolean(f.proof));
  const cause = f.brokenSince?.cause?.dv;
  const since = f.brokenSince?.date;
  const unknownSince = beforeHistory(f);
  const years = since && !unknownSince ? yearsBetween(since, f.asOf) : 0;

  const dvAnchor = f.anchors.find((a) => a.source === "dv");
  const theorem = f.proof?.theorem ?? ref?.kernel?.theorem;
  const citation = [
    `„${f.src.label} → ${f.tgt.label}“ – ${TIER_LABEL[f.tier].bg}: ${tk(f.kind).toLocaleLowerCase("bg")}.`,
    since ? `${unknownSince ? t("sinceUnknown", { date: date(since) }) : `${t("citeBroken")} ${date(since)}`}${cause ? `, ${formatDv(cause, "bg")}` : ""}.` : null,
    dvAnchor ? `${t("citeDv")}: ${dvAnchor.url}` : null,
    theorem ? `${t("citeLean")}: ${theorem}` : null,
    `${SITE_HOST}, ${t("citeAsOf")} ${date(f.asOf)}: ${findingUrl(lang, f.id)}`,
  ]
    .filter(Boolean)
    .join("\n");

  const strip = problemStrip(f, ref, citingHistory(act.units, { src: f.src, parallel: ref?.parallel }), tgtAct?.units.find((u) => u.slug === f.tgt.slug));
  const markAt = strip?.day && !unknownSince ? dayPlace(strip.day, strip.from, strip.to) : 0;
  const place = placeInAct(act.findings, act.units, f.id);
  const { range, sameTarget } = relatives(f, getAllFindings());
  const committeeId = committeeOf(slug);
  const committee = committeeId ? COMMITTEES.committees[committeeId] : undefined;

  const jsonLd = [
    claimLd(f, act, { demo: index.demo }),
    breadcrumbLd([ACTS_CRUMB, [actShort, `/akt/${slug}`], [`${f.src.label} → ${f.tgt.label}`, `/nahodka/${f.id}`]]),
  ];
  const kind = <span>{tk(f.kind)}</span>;
  const list = (items: Finding[], label?: (l: string) => string) => (
    <>
      <ProblemRows tight short={label} items={items.slice(0, SHOWN).map((finding) => ({ finding }))} />
      {items.length > SHOWN ? (
        <Disclosure summary={t("restOf", { count: items.length - SHOWN })}>
          <ProblemRows tight short={label} items={items.slice(SHOWN).map((finding) => ({ finding }))} />
        </Disclosure>
      ) : null}
    </>
  );

  return (
    <DayScope asOf={index.asOf}>
      <JsonLd data={jsonLd} />
      <Wrap className="pb-16">
        <ProblemDay finding={{ kind: f.kind, brokenSince: f.brokenSince }} reference={ref ? { live: ref.live } : undefined} target={targetsFor([f])[`${f.tgt.act}/${f.tgt.slug}`]} knownFrom={unknownSince ? since : knownFrom(f.act)} />
        <PageHead
          trail={<Breadcrumb items={[{ href: ACTS_CRUMB[1], label: ACTS_CRUMB[0] }, { href: `/akt/${slug}`, label: actShort }]} />}
          title={<span className="max-[22.5rem]:text-item"><Words short={what} full={sentenceStart(citeWords(what))} /></span>}
          deck={<Words short={why} full={citeWords(why)} />}
        >
          <Meta>
            <span className="k-tier"><Icon name={`t-${f.tier}`} /><GlossaryTerm id={TIER_TERM[f.tier]}>{tt(f.tier)}</GlossaryTerm></span>
            {KIND_TERM[f.kind] ? <GlossaryTerm id={KIND_TERM[f.kind]!}>{kind}</GlossaryTerm> : kind}
            {since ? (
              <span>
                {t(unknownSince ? "sinceUnknown" : "since", { date: date(since) })}
                {years > 0 ? ` (${t("years", { years })})` : ""}
              </span>
            ) : null}
          </Meta>
        </PageHead>

        <div className="mt-6 grid grid-cols-1 gap-x-9 gap-y-8 lg:grid-cols-[minmax(0,2.095fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] xl:grid-cols-[minmax(0,1fr)_24.5rem]">
          <div>
            <ProblemCompare f={f} view={view} srcAct={act.summary} tgtAct={tgtAct?.summary} />
          </div>

          <aside className="grid grid-cols-1 content-start gap-6 lg:row-span-2">
            <div className="flex flex-wrap items-start gap-2.5 print:hidden">
              <CopyButton text={citation} variant="primary">{t("copyCitation")}</CopyButton>
              <ShareButton url={`/nahodka/${f.id}`} title={what} text={why} />
            </div>
            <TrustBoundary title={t("trust")}>
              <p>{tb.proves}</p>
              <p className="mt-1.5">{tb.doesNotProve}</p>
            </TrustBoundary>
            <Evidence f={f} reference={ref} opinions={opinionsFor(f.id)} />
          </aside>

          <div>
            {strip ? (
              // the day's label is wider than half a phone: near the middle it is centred
              <div className={markAt > 30 && markAt < 70 ? "max-sm:[&>div>div:last-child>b]:!left-1/2 max-sm:[&>div>div:last-child>b]:!right-auto max-sm:[&>div>div:last-child>b]:-translate-x-1/2" : undefined}>
                <InForceStrip
                  from={strip.from}
                  to={strip.to}
                  mark={strip.day && !unknownSince ? { day: strip.day, label: t("mark", { date: date(strip.day) }) } : undefined}
                  rows={[
                    { key: "src", label: <CiteText label={short(f.src.label)} />, small: t("stripFrom"), spans: strip.citing },
                    { key: "tgt", label: <CiteText label={short(f.tgt.label)} />, small: t("stripTo"), spans: strip.cited },
                  ]}
                />
              </div>
            ) : null}
            {timing ? <p className="mt-4 max-w-[42em]" data-timing={f.timing?.case}>{timing}</p> : null}
            <div className="mt-4 grid grid-cols-1 gap-1">
              <Disclosure summary={t("details")}>
                <p className="max-w-[42em]">{unbroken(sentenceStart(sourceWords(f.explanation[lang], lang)))}</p>
              </Disclosure>
              {dossier.target.rows.length ? (
                <Disclosure summary={t("history", { label: unbroken(short(dossier.target.label)) })}>
                  <Table
                    caption={t("history", { label: short(dossier.target.label) })}
                    columns={[
                      { key: "from", label: tl("historyFrom") },
                      { key: "to", label: tl("historyTo") },
                      { key: "state", label: tl("historyState") },
                      { key: "cause", label: tl("historyCause") },
                    ]}
                    rows={dossier.target.rows.map((r, i) => ({
                      key: String(i),
                      cells: [
                        r.from,
                        r.to ?? t("now"),
                        tl(`versionStatus.${r.status}`),
                        <span key="c">
                          {r.cause}
                          {r.dv ? <>, <TextLink href={r.dv.url}>{unbroken(r.dv.label)}</TextLink></> : null}
                          {r.by ? `, ${unbroken(r.dv ? r.by.replace(` (${r.dv.label})`, "") : r.by)}` : ""}
                        </span>,
                      ],
                    }))}
                  />
                </Disclosure>
              ) : null}
            </div>
            {range.length ? <Section id="diapazon" title={t("rangeTitle")}><p className="mb-2 text-ink-2">{t("rangeText")}</p>{list(range, short)}</Section> : null}
            {sameTarget.length ? <Section id="sashtata" title={t("sameTitle", { label: unbroken(f.tgt.label) })}>{list(sameTarget)}</Section> : null}
          </div>
        </div>


        {place && place.of > 1 ? (
          <nav aria-label={t("placeLabel", { act: actShort })} className="mt-12 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-rule pt-5 print:hidden">
            <p>
              {t.rich("place", { n: num(place.n), of: num(place.of), act: actShort, a: (c) => <TextLink href={`/problemi?akt=${slug}`}>{c}</TextLink> })}
            </p>
            <div className="flex flex-wrap gap-2.5">
              {place.prev ? <ButtonLink href={`/nahodka/${place.prev.id}`} icon="left" rel="prev">{t("prev")}</ButtonLink> : null}
              {place.next ? <ButtonLink href={`/nahodka/${place.next.id}`} icon="right" rel="next" className="flex-row-reverse">{t("next")}</ButtonLink> : null}
            </div>
          </nav>
        ) : null}

        <Meta className="mt-8 border-t border-rule pt-4">
          {committee && committeeId ? <span>{t("committee")} <TextLink href={`/komisii?komisia=${committeeId}`}>{committeeLabel(committee)}</TextLink></span> : null}
          <span>{t("dataOf", { date: date(f.asOf) })}</span>
          <span className="break-all">{t("number", { id: f.id })}</span>
        </Meta>
        <div className="mt-3 flex flex-wrap items-center gap-2.5 print:hidden">
          <CopyButton text={findingMarkdown(f, lang, { demo: index.demo })} variant="quiet" size="sm">{t("copyAi")}</CopyButton>
          <PrintButton variant="quiet" size="sm">{t("print")}</PrintButton>
          {/* a file, not a page: nothing for the router to fetch */}
          <a className="k-btn k-btn--quiet k-btn--sm" href={`/nahodka/${f.id}/opengraph-image`} download={`koigonapisa-${f.id}.png`}><Icon name="download" /><span>{t("downloadCard")}</span></a>
          <ButtonLink variant="quiet" size="sm" href={`/api/v1/findings/${f.id}.json`}>JSON</ButtonLink>
          <ButtonLink variant="quiet" size="sm" href={localePath(lang, `/nahodka/${f.id}.md`)}>Markdown</ButtonLink>
        </div>
      </Wrap>
    </DayScope>
  );
}
