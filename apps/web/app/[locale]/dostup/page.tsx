// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AccessPanel } from "@/components/account/access-panel";
import { ScopedMessages } from "@/components/scoped-messages";
import { PageHead, Wrap } from "@/components/ui/layout";
import { NoJs } from "@/components/ui/notice";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("access");
  return { title: t("title"), robots: { index: false } };
}

/** An invite code gives the signed-in account access (docs/ACCESS.md). */
export default async function AccessPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("access");
  const ta = await getTranslations("account");
  return (
    <Wrap className="pb-16">
      <PageHead title={t("title")} />
      <div className="mt-7 max-w-[28rem]">
        <NoJs>{ta("nojs")}</NoJs>
        <ScopedMessages namespaces={["access"]}>
          <div data-js=""><AccessPanel /></div>
        </ScopedMessages>
      </div>
    </Wrap>
  );
}
