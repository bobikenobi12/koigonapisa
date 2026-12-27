// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { DonateReturn } from "@/components/support/donate-return";
import { DONATE_KEYS, pick } from "@/components/support/labels";
import { Wrap } from "@/components/ui/layout";
import { outcomeOf } from "@/lib/donate-outcome";
import { publishableKey, supportEnabled } from "@/lib/support";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!supportEnabled()) return {};
  const t = await getTranslations({ locale, namespace: "pages.support" });
  // the address carries the payment's client secret: no index, and no Referer to anyone
  return { title: t("title"), robots: { index: false }, referrer: "no-referrer" };
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/**
 * Only a return address: Stripe sends the payer here after 3-D Secure (the card form's return_url),
 * with ?redirect_status=succeeded|processing|failed and the payment's client secret. A payment
 * without a redirect ends on /podkrepa itself. Opened by hand, without either, there is nobody to
 * thank: back to /podkrepa.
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
  const sp = await searchParams;
  const status = one(sp.redirect_status);
  const said = status === "failed" || status === "unpaid" ? "unpaid" : outcomeOf(status);
  const given = one(sp.payment_intent_client_secret);
  const secret = given && /^pi_\w+_secret_\w+$/.test(given) ? given : null;
  if (said === "unknown" && !secret) redirect("/podkrepa");
  setRequestLocale(locale);
  const t = await getTranslations("pages.support");
  return (
    <Wrap className="pt-8 pb-16">
      <DonateReturn said={said} secret={secret} publishableKey={publishableKey()} labels={{ ...pick(DONATE_KEYS, (k) => t.raw(k)), stopLink: t("stop.link") }} />
    </Wrap>
  );
}
