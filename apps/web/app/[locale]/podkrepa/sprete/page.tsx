// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { DonateStop, type StopLabels } from "@/components/donate-stop";
import { Container } from "@/components/marks";
import { cancelEnabled } from "@/lib/donate-cancel";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!cancelEnabled()) return {};
  const t = await getTranslations({ locale, namespace: "pages.support.stop" });
  // The mailed link carries a token in its query: no index, and no Referer to anyone.
  return { title: t("title"), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

const KEYS = ["lede", "email", "send", "sending", "sent", "confirmLede", "confirm", "confirming", "done", "expired", "again", "errorEmail", "error"] as const;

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
  const t = await getTranslations("pages.support");
  const raw = (await searchParams).t;
  const token = typeof raw === "string" && raw.length <= 2048 ? raw : null;
  const labels = Object.fromEntries(KEYS.map((k) => [k, t.raw(`stop.${k}`) as string])) as unknown as StopLabels;
  return (
    <Container className="pt-4 pb-16 md:pt-6">
      <h1 className="max-w-3xl t-title">{t("stop.title")}</h1>
      <DonateStop key={token ?? "ask"} token={token} labels={labels} errorBusy={t("errorBusy")} />
    </Container>
  );
}
