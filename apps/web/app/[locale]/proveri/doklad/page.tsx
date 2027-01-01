// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DecreeReportView } from "@/components/check/decree-report";
import { ScopedMessages } from "@/components/scoped-messages";
import { PageHead, Wrap } from "@/components/ui/layout";
import { Breadcrumb } from "@/components/ui/navigation";
import { NoJs } from "@/components/ui/notice";
import { getIndex } from "@/lib/data";
import type { Lang } from "@/lib/trust";

type Params = Promise<{ locale: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "decree" });
  // the check lives in the URL fragment: there is nothing here for a search engine
  return { title: t("document.reportTitle"), robots: { index: false } };
}

/** The check of any other text as a sheet of paper: opened from an answer on /proveri, and by the add-ins (`report.url` of the API). */
export default async function DocumentReportPage({ params }: { params: Params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("decree");
  const tc = await getTranslations("check");
  return (
    <Wrap className="pb-16 print:pb-0">
      <PageHead title={t("document.reportTitle")} trail={<div className="print:hidden"><Breadcrumb items={[{ href: "/proveri", label: tc("tabCitation") }]} /></div>} />
      <div className="mt-6 print:mt-3">
        <NoJs>
          <p>{t("document.reportNoJs")}</p>
          <style>{"#np-report{display:none}"}</style>
        </NoJs>
        <ScopedMessages namespaces={["check", "decree"]}>
          {/* the footer stays where it is while the check is read */}
          <div id="np-report" className="min-h-[44rem] print:min-h-0">
            <DecreeReportView lang={locale as Lang} covered={getIndex().acts.length} kind="document" />
          </div>
        </ScopedMessages>
      </div>
    </Wrap>
  );
}
