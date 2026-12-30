// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { LeadProblem } from "@/components/home/lead-problem";
import { MoreProblems } from "@/components/home/more-problems";
import { JsonLd } from "@/components/json-ld";
import { HomeSearch } from "@/components/search/home-search";
import { EntryTile } from "@/components/ui/card";
import { Figure, Figures } from "@/components/ui/figure";
import { Columns, PageHead, Section, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { RefMap } from "@/components/ui/ref-map";
import { Explained } from "@/components/ui/term";
import { indexHeadline } from "@/lib/buckets";
import { checkedCount } from "@/lib/curation";
import { curatedFindings, findReference, getAct, getIndex } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { websiteLd } from "@/lib/jsonld";
import { pageMeta } from "@/lib/meta";
import { places } from "@/lib/nav";
import { problemView } from "@/lib/problem";
import { pickLead, pickMore } from "@/lib/striking";
import { curatedMap } from "@/lib/ui/ref-map-data";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "home" });
  const m = await getTranslations({ locale, namespace: "meta" });
  const index = getIndex();
  const head = indexHeadline(index);
  return {
    ...pageMeta({ title: m("tagline"), description: t("description", { defects: head.defects, acts: head.acts }), path: "/" }),
    title: { absolute: m("title") },
  };
}

/**
 * The home page (docs/DESIGN.md „Pages“): what the site is in one line, the search, the three questions
 * people come with, the four figures; under them one problem shown whole, a few more, and the map.
 * Prerendered: it reads the export once, at build time.
 */
export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("home");
  const ts = await getTranslations("search");
  const index = getIndex();
  const head = indexHeadline(index);
  const checked = checkedCount(index.acts);
  const acts = new Map(index.acts.map((a) => [a.slug, a]));
  const findings = curatedFindings();
  const lead = pickLead(findings, (f) => problemView(f, findReference(f.reference), getAct(f.src.act), getAct(f.tgt.act)));
  const more = pickMore(findings, acts, lead?.finding);
  const map = curatedMap();
  // the list of all problems, once its page is there (lib/nav.ts); until then the list by committee
  const all = places((p) => p.key === "problems")[0]?.href ?? "/komisii";

  return (
    <Wrap>
      <JsonLd data={websiteLd()} />
      <PageHead title={t("title")} deck={<Explained text={t("deck")} />}>
        <HomeSearch label={ts("title")} placeholder={t("searchPlaceholder")} submit={ts("submit")} />
      </PageHead>

      <nav aria-label={t("start")} className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-3">
        <EntryTile href="/proveri/np" icon="doc" title={t("fine")}>{t("fineDo")}</EntryTile>
        <EntryTile href="/proveri" icon="quote" title={t("cite")}>{t("citeDo")}</EntryTile>
        <EntryTile href="/aktove" icon="clock" title={t("then")}>{t("thenDo")}</EntryTile>
      </nav>

      <Figures className="mt-7">
        {head.confirmed ? <Figure value={head.confirmed} tone="dead" href={`${all}?problemi=yurist`}>{t("confirmed", { count: head.confirmed })}</Figure> : null}
        <Figure value={head.probable} tone="dead" href={`${all}?problemi=veroyatno`}>{t("probable", { count: head.probable })}</Figure>
        <Figure value={head.signals} href={`${all}?problemi=za-proverka`}>{t("check")}</Figure>
        <Figure value={head.references} href="#karta">{t("references", { count: head.references })}</Figure>
        <Figure value={checked} href="/aktove?vid=provereni">{t("acts", { count: checked })}</Figure>
      </Figures>
      <p className="mt-3 flex flex-wrap gap-x-4 text-small text-ink-2">
        <span>{t("asOf", { date: formatDate(index.asOf, "bg") })}</span>
        <TextLink href="/metodologia">{t("ctaMethod")}</TextLink>
        <TextLink href="/danni#broene">{t("ctaCount")}</TextLink>
      </p>

      {lead ? (
        <Columns className="mt-10">
          <LeadProblem finding={lead.finding} view={lead.view} acts={acts} />
          {more.length ? <MoreProblems findings={more} acts={acts} all={all} /> : null}
        </Columns>
      ) : null}

      {map.length ? (
        <Section id="karta" title={t("map")}>
          <RefMap acts={map} />
        </Section>
      ) : null}
    </Wrap>
  );
}
