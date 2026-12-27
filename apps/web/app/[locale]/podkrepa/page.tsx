// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { DonateForm, type DonateLabels } from "@/components/donate-form";
import { Container } from "@/components/marks";
import { Link } from "@/i18n/navigation";
import { cancelEnabled } from "@/lib/donate-cancel";
import { MAX_EUR, MIN_EUR } from "@/lib/donation";
import { GITHUB_SPONSORS_URL, githubSponsors, publishableKey, supportEnabled } from "@/lib/support";
import { staticPageMeta } from "@/lib/meta";

/** Rendered per request so the page follows the env switches (and the Stripe keys, read at runtime). */
export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  if (!supportEnabled()) return {};
  return staticPageMeta("podkrepa");
}

const LABELS = ["once", "monthly", "plan", "amount", "other", "email", "card", "give", "giveMonthly", "busy", "errorEmail", "errorStripe", "errorBusy", "errorLoad", "doneTitle", "doneText", "processing", "again", "unknownTitle", "unknownText", "check", "checking"] as const;

export default async function Support({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!supportEnabled()) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("pages.support");
  const key = publishableKey();
  const github = githubSponsors();
  const labels = Object.fromEntries(LABELS.map((k) => [k, t.raw(k) as string])) as Omit<DonateLabels, "errorAmount">;

  const stop = cancelEnabled() ? (
    <p className="mt-2 text-[13px]">
      <Link href="/podkrepa/sprete" className="mc-link text-text-secondary">
        {t("stop.link")}
      </Link>
    </p>
  ) : null;

  return (
    <Container className="pt-4 pb-16 md:pt-6">
      <h1 className="max-w-3xl t-title">{t("title")}</h1>
      <p className="mt-3 max-w-2xl text-[17px] text-text-secondary">{t("lede")}</p>
      {key ? (
        <div className="mt-8">
          <DonateForm publishableKey={key} labels={{ ...labels, errorAmount: t("errorAmount", { min: MIN_EUR, max: MAX_EUR }) }} />
          <p className="mt-3 max-w-xl text-[13px] text-text-secondary">{t("cardNote")}</p>
          {stop}
        </div>
      ) : null}
      {github ? (
        <div className={key ? "mt-10" : "mt-8"}>
          <a href={GITHUB_SPONSORS_URL} className={`ui-btn ui-btn--lg ${key ? "" : "ui-btn--primary"}`} rel="noopener">
            {t("github")}
          </a>
          <p className="mt-2 text-[13px] text-text-secondary">{t("githubNote")}</p>
          {/* With the card form taken down, monthly donors still need the way out. */}
          {key ? null : stop}
        </div>
      ) : null}
    </Container>
  );
}
