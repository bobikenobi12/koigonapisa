// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import type { ReactNode } from "react";
import { REPO_URL } from "@/lib/format";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Container, TierMark } from "@/components/marks";
import { OpenOnHash } from "@/components/open-on-hash";
import { Link } from "@/i18n/navigation";
import { getIndex } from "@/lib/data";
import { TIER_DEFINITION, trustBoundary, type Lang } from "@/lib/trust";
import { pageMeta } from "@/lib/meta";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "pages.method" });
  return pageMeta({ title: t("title"), description: t("lede"), path: "/metodologia" });
}

export default async function Methodology({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const lang = locale as Lang;
  const t = await getTranslations("pages.method");
  const tt = await getTranslations("tier");
  const tb = trustBoundary("repealed", "proven", lang);
  const deliberate = getIndex().totals.deliberate;
  return (
    <Container className="pt-4 pb-16 md:pt-6">
      <h1 className="sr-only">{t("title")}</h1>
      <div className="vx-prose max-w-3xl">
        <h2 id="s1" className="scroll-mt-20">{t("s1")}</h2>
        <p>{t("p1")}</p>
        <h2 id="s3" className="scroll-mt-20">{t("s3")}</h2>
      </div>
      <ul className="mt-4 grid max-w-4xl gap-4 md:grid-cols-3">
        {(["proven", "probable", "signal"] as const).map((tier) => (
          <li key={tier} className="rounded-lg border border-border bg-surface p-4">
            <TierMark tier={tier} label={tt(tier)} />
            <p className="mt-3 text-[14px] text-text-secondary">{TIER_DEFINITION[tier][lang]}</p>
          </li>
        ))}
      </ul>
      <p className="mt-4 max-w-3xl text-[14.5px] text-text-secondary">{t("automatic")}</p>

      {/* The detail, folded: each section opens on its own (and on a link to its id). */}
      <OpenOnHash />
      <div className="mt-10 max-w-3xl border-t border-border">
        <Fold id="s2" title={t("s2")}><p>{t("p2")}</p></Fold>
        <Fold id="s4" title={t("s4")}>
          <p>{t("p4")}</p>
          <blockquote className="mt-3 rounded-[var(--radius-md)] border border-border-strong bg-surface-sunken p-4">
            <p>{tb.proves}</p>
            <p className="mt-1">{tb.doesNotProve}</p>
          </blockquote>
        </Fold>
        <Fold id="s6" title={t("s6")}><p>{t("p6")}</p></Fold>
        <Fold id="s8" title={t("s8")}><p>{t("p8")}</p></Fold>
        <Fold id="s9" title={t("s9")}><p>{t("p9")}</p></Fold>
        <Fold id="deliberate" title={t("s7")}>
          <p>
            {t("p7")}{" "}
            <Link href="/pokritie?izgled=umishleni" className="mc-link">{t("deliberateLink")}</Link>
            {deliberate !== undefined ? ` (${deliberate}).` : "."}
          </p>
        </Fold>
      </div>

      <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 t-label">
        <li><Link href="/pokritie" className="mc-link">{t("moreSources")}</Link></li>
        <li><Link href="/popravki" className="mc-link">{t("moreCorrections")}</Link></li>
        <li><a href={`${REPO_URL}/blob/main/docs/METHODOLOGY.md`} className="mc-link">{t("moreFull")}</a></li>
      </ul>
    </Container>
  );
}

/** One folded section of the methodology. */
function Fold({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <details id={id} className="scroll-mt-20 border-b border-border">
      <summary className="flex min-h-11 cursor-pointer items-center t-body font-medium hover:text-text-primary">{title}</summary>
      <div className="space-y-2 pb-4 text-[14.5px] text-text-secondary">{children}</div>
    </details>
  );
}
