// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { MissingPage, missingMeta } from "@/components/missing-page";
import { ActFindings, ActTree, TimelineStrip } from "@/components/act-server";
import { DayLink, DayScope } from "@/components/day";
import { DayGapNotice } from "@/components/day-gap";
import { DayPicker } from "@/components/day-picker";
import { Container, JsonLd, TierMark } from "@/components/marks";
import { Link } from "@/i18n/navigation";
import { DELIBERATE_RULE, actHeadline } from "@/lib/buckets";
import { getAct, getConsolidation, getIndex, knownFrom } from "@/lib/data";
import { SITE_URL, formatDate, formatDv, localePath } from "@/lib/format";
import { SITE_NAME, cardImage, pageMeta } from "@/lib/meta";
import { ACTS_CRUMB, breadcrumbLd, legislationLd } from "@/lib/jsonld";
import { issuesOf } from "@/lib/legal/changes";
import { dayGap, firstDay } from "@/lib/legal/day-scope";
import { kernelVerdictWord, type Lang } from "@/lib/trust";
import { effectiveDays, slimAct } from "@/lib/slim";
import { actTitle, stopsForAct, targetsFor } from "@/lib/view";

/**
 * An act's page for one day: the problems, the tree and the timeline arrive as HTML and the browser
 * gets no copy of the act (docs/DESIGN.md „Performance budget“). Two routes draw it, both kept in
 * Next's page cache (docs/RENDERING.md „The page cache“): `page.tsx` for the export's day and
 * `den/[day]/page.tsx` for any other, which proxy.ts rewrites `?den=` to.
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
    alternates: { "text/markdown": localePath(lang, `/akt/${slug}.md`), "application/json": `/api/v1/acts/${slug}.json` },
    // the day route (den/[day]) has no card file of its own
    image: cardImage(`/akt/${slug}`),
    imageAlt: `${SITE_NAME} · ${s.short}`,
  });
}

export async function ActPage({ locale, slug, day: chosen }: { locale: string; slug: string; /** Unset: the export's day. */ day?: string }) {
  setRequestLocale(locale);
  const act = getAct(slug);
  if (!act) return <MissingPage />;
  const slim = slimAct(act);
  const lang = locale as Lang;
  const t = await getTranslations("act");
  const tt = await getTranslations("tier");
  const tkind = await getTranslations("actKind");
  const tr = await getTranslations("review");
  const index = getIndex();
  const day = chosen ?? index.asOf;
  const gap = dayGap(day, { asOf: index.asOf, knownFrom: knownFrom(slug), first: firstDay(act) });
  const s = act.summary;
  const h = s.health;
  const k = s.kernel;
  const targets = targetsFor(act.findings);
  const head = actHeadline(s);
  const deliberate = act.deliberate ?? [];
  const tk = await getTranslations("kind");
  const stops = stopsForAct(act);
  const statusLabel = s.status === "repealed" ? t("repealed") : s.status === "pending" ? t("pendingAct") : t("inForce");

  const jsonLd = [legislationLd(act, { kindLabel: tkind(s.kind), demo: index.demo }), breadcrumbLd([ACTS_CRUMB, [s.short, `/akt/${slug}`]])];

  const sections = [
    // the summary's numbers are the data's day's: no count beside another day's list
    ...(gap ? [] : [{ id: "findings", label: t("findings"), ...(day === index.asOf && !s.partial ? { count: head.defects + head.signals } : {}) }, { id: "structure", label: t("structure") }]),
    ...(deliberate.length && !gap ? [{ id: "deliberate", label: t("deliberateShort"), count: deliberate.length }] : []),
    ...(act.timeline.length ? [{ id: "timeline", label: t("timeline"), count: issuesOf(act.timeline).length }] : []),
  ];

  return (
    <DayScope asOf={index.asOf} day={day}>
      <JsonLd data={jsonLd} />
      <Container className="pt-4 pb-16 md:pt-6">
        <nav aria-label={t("breadcrumb")} className="t-label text-text-secondary">
          <Link href="/aktove" className="hover:text-text-primary">{t("allActs")}</Link> <span aria-hidden="true">/</span> {s.short}
        </nav>
        <h1 className="mt-1 max-w-4xl t-title text-balance">{actTitle(act, lang)}</h1>
        <p className="mt-1 max-w-4xl t-label text-text-secondary">
          {[tkind(s.kind), statusLabel, `${t("lastAmended").toLowerCase()} ${formatDv(s.lastAmended, lang)}`, s.consolidation === "partial" ? t("partialText") : null]
            .filter(Boolean)
            .join(" · ")}
          {s.curation === "automatic" ? <span className="ui-badge ml-2">{t("automatic")}</span> : null}
          {s.partial ? <span className="ui-badge ml-2">{t("partialLabel")}</span> : null}
        </p>
        {s.partial ? (
          <p role="note" className="mt-3 max-w-3xl border-l-2 border-border-strong pl-3 t-label text-text-secondary">
            {t("partialAct")}
          </p>
        ) : null}
        {getConsolidation(slug)?.annexes === "not-modelled" ? (
          <p role="note" className="mt-3 max-w-3xl border-l-2 border-border-strong pl-3 t-label text-text-secondary">
            {t("annexesNotModelled")}
          </p>
        ) : null}

        <section aria-labelledby="health-h" className="mt-4">
          <h2 id="health-h" className="sr-only">{t("numbers")}</h2>
          <dl className="flex max-w-4xl flex-wrap items-baseline gap-x-6 gap-y-2">
            {(index.totals.proven ? (["proven", "probable", "signal"] as const) : (["probable", "signal"] as const)).map((tier) => (
              <div key={tier} className="flex items-baseline gap-2">
                <dd className="t-figure">{tier === "signal" ? head.signals : h.findings[tier]}</dd>
                <dt><TierMark tier={tier} label={tt(tier)} /></dt>
              </div>
            ))}
            <div className="flex items-baseline gap-2">
              <dd className="t-figure">{h.references.toLocaleString("bg-BG")}</dd>
              <dt className="t-label text-text-secondary">{t("referencesLabel")}</dt>
            </div>
          </dl>
          {day !== index.asOf ? <p className="mt-1 t-label text-text-secondary">{t("numbersAsOf", { asOf: formatDate(index.asOf, lang) })}</p> : null}
          {k ? (
            <details className="group mt-1 t-label text-text-secondary" data-kernel-checked={k.checked}>
              <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 hover:text-text-primary [&::-webkit-details-marker]:hidden">
                <span aria-hidden="true" className="text-text-tertiary transition-transform group-open:rotate-90">›</span>
                {t("kernelSummary")}
              </summary>
              <div className="mt-1 max-w-3xl space-y-1">
                <p>{t("kernel", { checked: k.checked, date: formatDate(k.asOf, lang), ok: k.ok, defect: k.defect, inactive: k.inactive })}</p>
                {k.outOfScope ? <p>{t("kernelScope", { count: k.outOfScope })}</p> : null}
                {k.unchecked ? <p>{t("kernelUnchecked", { count: k.unchecked })}</p> : null}
                {h.findings.signal ? <p>{t("signalRanges", { count: head.signals, members: h.findings.signal })}</p> : null}
                {s.coverage?.aiSteps ? <p>{t("aiSteps", { count: s.coverage.aiSteps })}</p> : null}
                {h.labyrinth ? (
                  <p>{t("labyrinth", { median: h.labyrinth.median ?? 0, p90: h.labyrinth.p90 ?? 0, max: h.labyrinth.maxDepth ?? 0 })}</p>
                ) : null}
              </div>
            </details>
          ) : null}
        </section>

        {/* One sticky row under the bar: the reader's ways in and the day. */}
        <div className="mt-3 border-b border-border py-2 md:sticky md:top-12 md:z-10 md:bg-[color-mix(in_oklch,var(--background)_92%,transparent)] md:backdrop-blur-[10px]">
          <div className="flex max-w-4xl flex-wrap items-center gap-2">
            <DayLink href={`/akt/${slug}/tekst`} className="ui-btn ui-btn--primary">{t("readText")}</DayLink>
            <DayPicker stops={stops} lang={lang} />
            <nav aria-label={t("onPage")} className="flex flex-wrap items-center gap-x-1 t-label md:ml-auto">
              {sections.map((x) => (
                <a key={x.id} href={`#${x.id}`} className="inline-flex min-h-8 items-center rounded-md px-2 text-text-secondary hover:bg-surface-muted hover:text-text-primary">
                  {x.label}
                  {x.count !== undefined ? <span className="ml-1 font-mono text-[11px] tabular text-text-tertiary">{x.count}</span> : null}
                </a>
              ))}
            </nav>
          </div>
        </div>

        {gap ? (
          <div className="mt-6">
            <DayGapNotice gap={gap} day={day} asOf={index.asOf} act={s.short} href={`/akt/${slug}`} lang={lang} />
          </div>
        ) : (
          <>
            <div className="mt-6 max-w-4xl">
              <ActFindings act={slim} targets={targets} lang={lang} day={day} asOf={index.asOf} />
            </div>

            <section id="structure" aria-labelledby="structure-h" className="mt-10 max-w-4xl scroll-mt-24">
              <h2 id="structure-h" className="t-heading">{t("structure")}</h2>
              <div className="mt-2">
                <ActTree act={slim} targets={targets} day={day} asOf={index.asOf} />
              </div>
            </section>
          </>
        )}

        {deliberate.length && !gap ? (
          <section id="deliberate" aria-labelledby="deliberate-h" className="mt-10 max-w-4xl scroll-mt-24">
            <details>
              <summary className="cursor-pointer">
                <h2 id="deliberate-h" className="inline t-heading">{t("deliberate")}</h2>
                <span className="ml-2 font-mono text-[12px] tabular text-text-tertiary">{deliberate.length}</span>
              </summary>
              <p className="mt-1 t-label text-text-secondary">{t("deliberateLede")}</p>
              <ol className="mt-3 divide-y divide-border border-y border-border">
                {deliberate.map((d) => {
                  const verdict = act.references.find((r) => r.id === d.reference)?.kernel?.verdict;
                  return (
                    <li key={d.reference} className="py-3 text-[13.5px]" data-rule={d.rule}>
                      <p>
                        <DayLink href={`/akt/${d.src.act}/${d.src.slug}`} className="mc-link">{d.src.label}</DayLink>
                        <span className="text-text-tertiary"> → </span>
                        {d.tgt.label}
                        <span className="ml-2 text-text-tertiary">„{d.quote}“</span>
                      </p>
                      <p className="mt-1 text-[12.5px] text-text-secondary">
                        {tk(d.kind)} · {DELIBERATE_RULE[d.rule][lang]}
                        {verdict ? <span className="ml-2 font-mono text-[11px] text-text-tertiary">{t("verdict")}: {kernelVerdictWord(verdict, lang)}</span> : null}
                      </p>
                      <p className="mt-1 text-[12.5px] text-text-secondary">{d.reason[lang]}</p>
                    </li>
                  );
                })}
              </ol>
            </details>
          </section>
        ) : null}

        <div className="mt-10 max-w-4xl">
          <TimelineStrip act={slim} effective={effectiveDays(act)} lang={lang} day={day} asOf={index.asOf} />
        </div>
        <p className="mt-10 flex flex-wrap gap-x-4 gap-y-1 border-t border-border pt-3 t-meta text-text-secondary">
          <a className="inline-flex min-h-6 items-center hover:text-text-primary" href={`/api/v1/acts/${slug}.json`}>JSON</a>
          <a className="inline-flex min-h-6 items-center hover:text-text-primary" href={localePath(lang, `/akt/${slug}.md`)}>Markdown</a>
          <a className="inline-flex min-h-6 items-center hover:text-text-primary" href={`/akt/${slug}/opengraph-image`}>{t("card")}</a>
          <Link className="inline-flex min-h-6 items-center hover:text-text-primary" href={`/pregled?target=${slug}`}>{tr("action")}</Link>
          <span className="ml-auto break-all font-mono text-text-tertiary">{SITE_URL.replace(/^https?:\/\//, "")}/akt/{slug}</span>
        </p>
      </Container>
    </DayScope>
  );
}
