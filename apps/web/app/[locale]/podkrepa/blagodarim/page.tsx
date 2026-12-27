// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import { Container } from "@/components/marks";
import { Link } from "@/i18n/navigation";
import { returnedPayment, stripeClient } from "@/lib/stripe-donate";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "pages.support" });
  // The address carries the payment's client secret: no index, and no Referer to anyone.
  return { title: t("title"), robots: { index: false }, referrer: "no-referrer" };
}

/**
 * Where Stripe sends the payer back after 3-D Secure or a redirect-based method (the card form's
 * return_url), with ?payment_intent=…&payment_intent_client_secret=…. What the page says comes from
 * Stripe, never from the address; without a payment it leads back to /podkrepa. It does not depend
 * on the card form being on: the form may be taken down while a payer is at the bank. Card payments
 * without a redirect show the same thanks inline on /podkrepa.
 */
export default async function Thanks({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const query = await searchParams;
  const stripe = stripeClient();
  const outcome = stripe ? await returnedPayment(stripe, query) : null;
  if (!outcome) redirect("/podkrepa");
  const t = await getTranslations("pages.support");
  if (outcome === "unknown") {
    const again = new URLSearchParams({
      payment_intent: String(query.payment_intent),
      payment_intent_client_secret: String(query.payment_intent_client_secret),
    });
    return (
      <Container className="pt-4 pb-16 md:pt-6">
        <h1 className="t-title">{t("unknownTitle")}</h1>
        <p className="mt-3 max-w-2xl text-[17px] text-text-secondary">{t("unknownText")}</p>
        <p className="mt-8 text-[14px]">
          <a href={`?${again}`} className="ui-btn ui-btn--lg">{t("check")}</a>
        </p>
      </Container>
    );
  }
  if (outcome === "unpaid" || outcome === "canceled") {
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
      <p className="mt-3 max-w-2xl text-[17px] text-text-secondary">{outcome === "processing" ? t("processing") : t("doneText")}</p>
      <p className="mt-8 flex gap-6 text-[14px]">
        <Link href="/aktove" className="mc-link">{t("doneActs")}</Link>
        <Link href="/za-proekta#zadachi" className="mc-link">{t("doneJoin")}</Link>
      </p>
    </Container>
  );
}
