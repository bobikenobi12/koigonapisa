// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import { DonateReturn } from "@/components/support/donate-return";
import { DONATE_KEYS, pick } from "@/components/support/labels";
import { Wrap } from "@/components/ui/layout";
import { returnedPayment, stripeClient } from "@/lib/stripe-donate";
import { publishableKey } from "@/lib/support";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "pages.support" });
  // the address carries the payment's client secret: no index, and no Referer to anyone
  return { title: t("title"), robots: { index: false }, referrer: "no-referrer" };
}

/**
 * Only a return address: Stripe sends the payer here after 3-D Secure (the card form's return_url),
 * with the payment and its client secret. A payment without a redirect ends on /podkrepa itself.
 * What the page says comes from Stripe, never from the address (its redirect_status is not read);
 * an address without a payment of ours has nobody to thank: back to /podkrepa. It does not depend on
 * the card form being on: that may be taken down while a payer is at the bank.
 */
export default async function Thanks({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  const query = await searchParams;
  const stripe = stripeClient();
  const said = stripe ? await returnedPayment(stripe, query) : null;
  if (!said) redirect("/podkrepa");
  setRequestLocale(locale);
  const t = await getTranslations("pages.support");
  return (
    <Wrap className="pt-8 pb-16">
      <DonateReturn said={said} secret={String(query.payment_intent_client_secret)} publishableKey={publishableKey()} labels={{ ...pick(DONATE_KEYS, (k) => t.raw(k)), stopLink: t("stop.link") }} />
    </Wrap>
  );
}
