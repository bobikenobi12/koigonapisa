// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Container } from "@/components/marks";
import { GITHUB_SPONSORS_URL, githubSponsors, stripeLink, supportEnabled } from "@/lib/support";
import { pageMeta } from "@/lib/meta";

/** Rendered per request so the page follows the env switches. */
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!supportEnabled()) return {};
  const t = await getTranslations({ locale, namespace: "pages.support" });
  return pageMeta({ title: t("title"), description: t("lede"), path: "/podkrepa" });
}

export default async function Support({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!supportEnabled()) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("pages.support");
  const card = stripeLink();

  return (
    <Container className="pt-4 pb-16 md:pt-6">
      <h1 className="max-w-3xl t-title">{t("title")}</h1>
      <p className="mt-3 max-w-2xl text-[17px] text-text-secondary">{t("lede")}</p>
      <div className="mt-8 flex flex-wrap gap-6">
        {card ? (
          <div>
            <a href={card} className="ui-btn ui-btn--primary ui-btn--lg" rel="noopener">
              {t("card")}
            </a>
            <p className="mt-2 text-[13px] text-text-secondary">{t("cardNote")}</p>
          </div>
        ) : null}
        {githubSponsors() ? (
          <div>
            <a href={GITHUB_SPONSORS_URL} className={`ui-btn ui-btn--lg ${card ? "" : "ui-btn--primary"}`} rel="noopener">
              {t("github")}
            </a>
            <p className="mt-2 text-[13px] text-text-secondary">{t("githubNote")}</p>
          </div>
        ) : null}
      </div>
    </Container>
  );
}
