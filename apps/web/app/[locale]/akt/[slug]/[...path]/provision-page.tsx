// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { MissingPage, missingMeta } from "@/components/missing-page";
import { CiteBox } from "@/components/cite-box";
import { DayScope } from "@/components/day";
import { DayGapNotice } from "@/components/day-gap";
import { DayPicker } from "@/components/day-picker";
import { Inspector } from "@/components/inspector";
import { Container, JsonLd } from "@/components/marks";
import { Link } from "@/i18n/navigation";
import { getAct, getIndex, knownFrom } from "@/lib/data";
import { readerHrefOf } from "@/lib/reader-html";
import { SITE_URL, formatDate, formatDv, localePath } from "@/lib/format";
import { SITE_NAME, cardImage, pageMeta } from "@/lib/meta";
import { ACTS_CRUMB, breadcrumbLd, legislationObjectLd } from "@/lib/jsonld";
import { dayGap, firstDay } from "@/lib/legal/day-scope";
import { versionAt } from "@/lib/legal/timeline";
import { versionWords } from "@/lib/legal/unit-status";
import { slugAlias } from "@/lib/slug-alias";
import type { Lang } from "@/lib/trust";
import { actTitle, findingsUnder, refsUnder, stopsForAct, targetHrefs, targetsFor, unitsUnder } from "@/lib/view";

/**
 * A provision's page for one day, drawn on the server. Two routes draw it, both kept in Next's page
 * cache (docs/RENDERING.md „The page cache“): `page.tsx` for the export's day and
 * `../den/[day]/[...path]` for any other, which proxy.ts rewrites `?den=` to.
 */
export async function provisionMetadata(locale: string, slug: string, path: string[], day?: string): Promise<Metadata> {
  const act = getAct(slug);
  const unitSlug = path.join("/");
  const unit = act?.units.find((u) => u.slug === unitSlug);
  if (!act || !unit) return missingMeta(locale);
  const lang = locale as Lang;
  const text = versionAt(unit, day ?? getIndex().asOf)?.text;
  const t = await getTranslations({ locale, namespace: "seo" });
  return pageMeta({
    title: `${act.summary.short}, ${unit.label}${unit.heading ? ` – ${unit.heading}` : ""}`,
    description: text ? (text.length > 180 ? `${text.slice(0, 177).trimEnd()}…` : text) : t("provision", { label: unit.label, title: actTitle(act, lang) }),
    path: `/akt/${slug}/${unitSlug}`,
    type: "article",
    alternates: { "text/markdown": localePath(lang, `/akt/${slug}/${unitSlug}.md`) },
    image: cardImage(`/akt/${slug}`),
    imageAlt: `${SITE_NAME} · ${act.summary.short}`,
  });
}

export async function ProvisionPage({ locale, slug, path, day }: { locale: string; slug: string; path: string[]; /** Unset: the export's day. */ day?: string }) {
  setRequestLocale(locale);
  const act = getAct(slug);
  const unitSlug = path.join("/");
  const units = act ? unitsUnder(act, unitSlug) : [];
  const unit = units[0];
  if (act && !unit) {
    const alias = slugAlias(new Set(act.units.map((u) => u.slug)), unitSlug);
    if (alias) permanentRedirect(localePath(locale as Lang, `/akt/${slug}/${alias}${day ? `?den=${day}` : ""}`));
  }
  if (!act || !unit) return <MissingPage />;
  const lang = locale as Lang;
  const index = getIndex();
  const on = day ?? index.asOf;
  const gap = dayGap(on, { asOf: index.asOf, knownFrom: knownFrom(slug), first: firstDay(act) });
  const tf = await getTranslations("finding");
  const tr = await getTranslations("review");
  const tread = await getTranslations("reader");
  const references = refsUnder(act, units);
  const findings = findingsUnder(act, units);
  const cited = [...references, ...findings];
  // the version of the chosen day: the subtitle, the citation and the reader link all speak of it
  const current = gap ? undefined : versionAt(unit, on);
  const inForce = current?.cause.dv ? versionWords(current) : undefined;
  const dayQuery = on === index.asOf ? "" : `?den=${on}`;
  const pageUrl = `${SITE_URL}${localePath(lang, `/akt/${slug}/${unitSlug}`)}${dayQuery}`;
  const parent = unit.parent ? act.units.find((u) => u.slug === unit.parent) : undefined;
  const stops = stopsForAct(act);

  const jsonLd = [
    legislationObjectLd(act, unit, index.asOf, { demo: index.demo }),
    breadcrumbLd([
      ACTS_CRUMB,
      [act.summary.short, `/akt/${slug}`],
      ...(parent ? [[parent.label, `/akt/${slug}/${parent.slug}`] as [string, string]] : []),
      [unit.label, `/akt/${slug}/${unitSlug}`],
    ]),
  ];

  return (
    <DayScope asOf={index.asOf} day={on}>
      <JsonLd data={jsonLd} />
      <Container className="pt-4 pb-16 md:pt-6">
        <nav aria-label={tf("breadcrumb")} className="t-label text-text-secondary">
          <Link href={`/akt/${slug}${dayQuery}`} className="hover:text-text-primary">{act.summary.short}</Link>
          {parent ? (
            <>
              {" / "}
              <Link href={`/akt/${slug}/${parent.slug}${dayQuery}`} className="hover:text-text-primary">{parent.label}</Link>
            </>
          ) : null}
          {" / "}
          <span aria-current="page">{unit.label}</span>
        </nav>
        <h1 className="mt-1 t-title text-balance">
          {act.summary.short}, {unit.label}
          {unit.heading ? <span className="text-text-tertiary"> – {unit.heading}</span> : null}
        </h1>
        <p className="mt-1 t-label text-text-secondary">
          {actTitle(act, lang)}
          {inForce && current?.cause.dv ? ` · ${tread(`version.${inForce}`, { issue: formatDv(current.cause.dv, lang), date: formatDate(current.span.from, lang) })}` : ""}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Link className="ui-btn" href={readerHrefOf(act, gap ? gap.nearest : on, unit.slug, index.asOf)}>{tread("inText")}</Link>
          <DayPicker stops={stops} lang={lang} />
        </div>
        <div className="mt-6">
          {gap ? (
            <DayGapNotice gap={gap} day={on} asOf={index.asOf} act={act.summary.short} href={`/akt/${slug}/${unitSlug}`} lang={lang} />
          ) : (
            <Inspector
              lang={lang}
              actSlug={slug}
              units={units}
              references={references}
              findings={findings}
              targets={targetsFor(on === index.asOf && references.every((r) => r.kernel) ? findings : cited)}
              targetHref={targetHrefs(cited)}
              unchecked={act.summary.partial}
            />
          )}
        </div>
        <div className="mt-10 max-w-3xl">
          <CiteBox
            id="cite"
            lines={[
              { label: tf("citeProvision"), value: `${act.summary.short}, ${unit.label}` },
              { label: tf("citeAct"), value: act.summary.title },
              ...(inForce && current?.cause.dv ? [{ label: tf("citeVersion"), value: `${formatDv(current.cause.dv, lang)}, ${tf(`citeOn.${inForce}`, { date: formatDate(current.span.from, lang) })}` }] : []),
              ...(dayQuery && !gap ? [{ label: tf("asOf"), value: formatDate(on, lang) }] : []),
              { label: tf("citeUrl"), value: pageUrl },
            ]}
            text={[
              `${act.summary.short}, ${unit.label}${unit.heading ? ` (${unit.heading})` : ""}`,
              inForce && current?.cause.dv ? `${tf("citeVersion")}: ${formatDv(current.cause.dv, lang)}, ${tf(`citeOn.${inForce}`, { date: formatDate(current.span.from, lang) })}` : null,
              dayQuery && !gap ? `${tf("asOf")}: ${formatDate(on, lang)}` : null,
              pageUrl,
            ]
              .filter(Boolean)
              .join("\n")}
          />
        </div>
        <p className="mt-6 flex flex-wrap gap-x-4 gap-y-1 border-t border-border pt-3 t-meta text-text-secondary">
          <a className="inline-flex min-h-6 items-center hover:text-text-primary" href={localePath(lang, `/akt/${slug}/${unitSlug}.md`)}>Markdown</a>
          <Link className="inline-flex min-h-6 items-center hover:text-text-primary" href={`/pregled?target=${encodeURIComponent(`${slug}/${unitSlug}`)}`}>{tr("action")}</Link>
        </p>
      </Container>
    </DayScope>
  );
}
