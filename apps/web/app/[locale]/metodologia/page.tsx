// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Tier } from "@murtvi/schema";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { OpenOnHash } from "@/components/open-on-hash";
import { Corrections } from "@/components/reading/corrections";
import { DeliberateList } from "@/components/reading/deliberate";
import { MethodSteps } from "@/components/reading/method-steps";
import { ButtonLink } from "@/components/ui/button";
import { Columns, Meta, PageHead, Rows, Section, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { StateMark, TierMark } from "@/components/ui/marks";
import { EmptyState } from "@/components/ui/states";
import { aiChecked, countedOnce, onePerRange, problemCounts } from "@/lib/buckets";
import { CORRECTIONS } from "@/lib/corrections";
import { checkedCount } from "@/lib/curation";
import { automaticActs, curatedFindings, findReference, getAct, getActLight, getActsLight, getAllFindings, getConsolidation, getIndex, knownFrom } from "@/lib/data";
import { REPO_URL, formatDate } from "@/lib/format";
import { getTerm } from "@/lib/glossary";
import { staticPageMeta } from "@/lib/meta";
import { KIND_TERM, exampleOf, kindsOf } from "@/lib/method";
import { num } from "@/lib/ui/num";
import { stateOfKind } from "@/lib/ui/state";

export function generateMetadata(): Metadata {
  return staticPageMeta("metodologia");
}

const TIERS: Tier[] = ["proven", "probable", "signal"];

/** „Как проверяваме“: the method on one real problem, what it does and does not prove, and our own errors. */
export default async function Methodology({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("pages.method");
  const tk = await getTranslations("kind");
  const tc = await getTranslations("corrections");

  const findings = curatedFindings();
  const example = exampleOf(findings);
  const count: Record<Tier, number> = {
    proven: findings.filter((f) => f.tier === "proven").length,
    probable: findings.filter((f) => f.tier === "probable").length,
    // a range once, as in every other count of the site
    signal: onePerRange(findings).length,
  };
  const automatic = automaticActs();
  const index = getIndex();
  const byAi = aiChecked(getAllFindings(), automatic);
  // the curated acts whose text starts from an official consolidated one, the latest start first
  const seeded = getActsLight()
    .filter((a) => !automatic.has(a.summary.slug) && getConsolidation(a.summary.slug)?.seed)
    .map((a) => ({ short: a.summary.short, from: knownFrom(a.summary.slug)! }))
    .sort((a, b) => b.from.localeCompare(a.from) || a.short.localeCompare(b.short, "bg"));
  const deliberate = getActsLight().filter((a) => !automatic.has(a.summary.slug)).flatMap((a) => a.deliberate ?? []);
  const summary = (slug: string) => getActLight(slug)?.summary;

  return (
    <Wrap className="pb-16">
      <OpenOnHash />
      <PageHead title={t("title")} deck={t("deck")} />

      <div className="mt-8" id="stapki">
        <h2 className="sr-only">{t("steps")}</h2>
        <MethodSteps
          finding={example}
          reference={example && findReference(example.reference)}
          act={example && getAct(example.src.act)}
          target={example && getAct(example.tgt.act)}
          asOf={index.asOf}
        />
      </div>

      <Section id="niva" title={t("sure")}>
        <Rows>
          {TIERS.map((tier) => (
            <li key={tier} className="grid grid-cols-1 gap-x-8 gap-y-1.5 md:grid-cols-[14rem_minmax(0,1fr)]">
              <div>
                <TierMark tier={tier} />
                <p className="mt-0.5 text-small text-ink-2">{t("now", { count: count[tier] })}</p>
              </div>
              <p className="max-w-[42em]">{t(tier)}</p>
            </li>
          ))}
          {byAi.all ? (
            <li id="ii" className="grid grid-cols-1 gap-x-8 gap-y-1.5 md:grid-cols-[14rem_minmax(0,1fr)]">
              <p className="font-semibold">{t("ai")}</p>
              <p className="max-w-[42em]">{t("aiText", { count: byAi.all, total: num(problemCounts(index).total), curated: num(byAi.curated) })}</p>
            </li>
          ) : null}
        </Rows>
        <div id="istoria" className="mt-3 max-w-[46em] space-y-2 text-ink-2">
          <p>{t("curated", { count: checkedCount(index.acts) })} {automatic.size ? t("automatic") : null}</p>
          {seeded.length ? <p>{t("seeded", { count: seeded.length, list: seeded.map((s) => `${s.short} (${formatDate(s.from, "bg")})`).join(", ") })} <TextLink href="/pokritie">{t("sourcesLink")}</TextLink></p> : null}
        </div>
      </Section>

      <Section id="dokazano" title={t("boundary")}>
        <Columns split="half">
          {(["machine", "notMachine"] as const).map((k) => (
            <div key={k}>
              <h3 className="text-item">{t(k)}</h3>
              <Rows tight className="mt-1.5">
                {([1, 2, 3] as const).map((n) => <li key={n}>{t(`${k}${n}`)}</li>)}
              </Rows>
            </div>
          ))}
        </Columns>
        <p className="mt-5 max-w-[46em] text-ink-2">{t("boundaryNote")}</p>
      </Section>

      <Section id="yuristi" title={t("lawyers")}>
        <p className="font-semibold">{t("lawyersNow", { count: count.proven })}</p>
        <p className="mt-1.5 max-w-[46em]">{t("lawyersText")}</p>
        <div className="mt-4"><ButtonLink href="/za-yuristi">{t("lawyersLink")}</ButtonLink></div>
      </Section>

      <Section id="vidove" title={t("kinds")}>
        <p className="max-w-[46em] text-ink-2">{t("kindsText")}</p>
        <Rows className="mt-2">
          {kindsOf(countedOnce(findings)).map(({ kind, count: n, example: f }) => (
            <li key={kind} className="grid grid-cols-1 gap-x-8 gap-y-1.5 md:grid-cols-[22rem_minmax(0,1fr)]">
              <div>
                <StateMark state={stateOfKind(kind)}>{tk(kind)}</StateMark>
                <p className="mt-0.5 text-small text-ink-2">{t("now", { count: n })}</p>
              </div>
              <div>
                <p className="max-w-[42em]">{getTerm(KIND_TERM[kind])?.short}</p>
                <Meta className="mt-1"><TextLink href={`/nahodka/${f.id}`}>{t("example", { label: `${f.src.label} → ${f.tgt.label}` })}</TextLink></Meta>
              </div>
            </li>
          ))}
        </Rows>
      </Section>

      <Section id="umishleni" title={t("deliberate")} action={<span className="text-small text-ink-2">{num(deliberate.length)}</span>}>
        <p className="mb-3 max-w-[46em] text-ink-2">{t("deliberateText")}</p>
        {deliberate.length ? <DeliberateList items={deliberate} act={summary} /> : <EmptyState good title={t("deliberateNone")} />}
      </Section>

      <Section id="popravki" title={tc("title")} action={<span className="text-small text-ink-2">{num(CORRECTIONS.length)}</span>}>
        <p className="text-ink-2">{tc("lede")}</p>
        <Corrections items={CORRECTIONS} short={(slug) => summary(slug)?.short} />
        <p className="mt-6 flex flex-wrap items-baseline gap-x-5 gap-y-2">
          <b>{tc("report")}</b>
          <TextLink look="action" href="mailto:inquiry@koigonapisa.bg">{tc("write")}</TextLink>
          <TextLink look="action" href={`${REPO_URL}/issues/new?template=wrong-finding.yml`}>{tc("github")}</TextLink>
        </p>
      </Section>

      <p className="mt-10 border-t border-rule pt-5">
        <TextLink look="action" href={`${REPO_URL}/blob/main/docs/METHODOLOGY.md`}>{t("full")}</TextLink>
      </p>
    </Wrap>
  );
}
