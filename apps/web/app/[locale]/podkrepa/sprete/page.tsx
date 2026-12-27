// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { AskStop, ConfirmStop, StopExpired } from "@/components/support/donate-stop";
import { STOP_KEYS, pick } from "@/components/support/labels";
import { PageHead, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { NoJs } from "@/components/ui/notice";
import { cancelEnabled, donationsToStop, readCancelToken } from "@/lib/donate-cancel";
import { stripeClient } from "@/lib/stripe-donate";

export const dynamic = "force-dynamic";

const ADDRESS = "inquiry@koigonapisa.bg";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!cancelEnabled()) return {};
  const t = await getTranslations({ locale, namespace: "pages.support.stop" });
  // The mailed link carries a token in its query: no index, and no Referer to anyone.
  return { title: t("title"), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

/** Stopping a monthly donation on the site (lib/donate-cancel.ts): ask for a link, then use it. */
export default async function Stop({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  if (!cancelEnabled()) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("pages.support.stop");
  const labels = pick(STOP_KEYS, (k) => t.raw(k));
  const token = (await searchParams).t;
  const nojs = <NoJs>{t.rich("nojs", { address: () => <TextLink href={`mailto:${ADDRESS}`}>{ADDRESS}</TextLink> })}</NoJs>;

  if (token !== undefined) {
    const ids = readCancelToken(token);
    const stripe = ids && stripeClient();
    return (
      <Wrap className="pt-8 pb-16">
        {ids && stripe ? (
          <>
            {nojs}
            <ConfirmStop token={token as string} donations={await donationsToStop(stripe, ids)} labels={labels} address={ADDRESS} />
          </>
        ) : (
          <StopExpired labels={labels} />
        )}
      </Wrap>
    );
  }
  return (
    <Wrap className="pb-16">
      <PageHead title={t("title")} deck={t("lede")} />
      <div className="mt-7 grid grid-cols-1 gap-5">
        {nojs}
        <AskStop labels={labels} address={ADDRESS} />
      </div>
    </Wrap>
  );
}
