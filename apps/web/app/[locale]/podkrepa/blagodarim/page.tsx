// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Container } from "@/components/marks";
import { Link } from "@/i18n/navigation";
import { supportEnabled } from "@/lib/support";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!supportEnabled()) return {};
  const t = await getTranslations({ locale, namespace: "pages.support" });
  return { title: t("doneTitle"), robots: { index: false } };
}

/**
 * Where Stripe sends the payer back after 3-D Secure or a redirect-based method (the card form's
 * return_url), with ?redirect_status=succeeded|processing|failed. Card payments without a
 * redirect show the same thanks inline on /podkrepa.
 */
export default async function Thanks({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  if (!supportEnabled()) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("pages.support");
  const status = (await searchParams).redirect_status;
  if (status === "failed") {
    return (
      <Container className="pt-4 pb-16 md:pt-6">
        <h1 className="t-title">{t("failedTitle")}</h1>
        <p className="mt-8 text-[14px]">
          <Link href="/podkrepa" className="ui-btn ui-btn--primary ui-btn--lg">{t("failedRetry")}</Link>
        </p>
      </Container>
    );
  }
  return (
    <Container className="pt-4 pb-16 md:pt-6">
      <h1 className="t-title">{t("doneTitle")}</h1>
      <p className="mt-3 max-w-2xl text-[17px] text-text-secondary">{status === "processing" ? t("processing") : t("doneText")}</p>
      <p className="mt-8 flex gap-6 text-[14px]">
        <Link href="/aktove" className="mc-link">{t("doneActs")}</Link>
        <Link href="/za-proekta#zadachi" className="mc-link">{t("doneJoin")}</Link>
      </p>
    </Container>
  );
}
