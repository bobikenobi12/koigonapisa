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
  return { title: t("reportTitle"), robots: { index: false } };
}

/** The report's own on paper; the sheet, its colours and its tables are the design system's (docs/DESIGN.md „Print“). */
const PRINT_CSS = `
@media print {
  .np-report { padding-right: 1px; }
  .np-report footer .font-mono { font-size: 8.5px; }
  .np-report tbody :is(td, th):nth-child(-n + 2) { width: 25%; }
  .np-keep { break-inside: avoid; }
}
`;

/** The check of a decree as a sheet of paper, for a lawyer or a court file. */
export default async function DecreeReportPage({ params }: { params: Params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("decree");
  const tc = await getTranslations("check");
  return (
    <Wrap className="pb-16 print:pb-0">
      <style>{PRINT_CSS}</style>
      <PageHead title={t("reportTitle")} trail={<div className="print:hidden"><Breadcrumb items={[{ href: "/proveri/np", label: tc("tabDecree") }]} /></div>} />
      <div className="mt-6 print:mt-3">
        <NoJs>
          <p>{t("reportNoJs")}</p>
          <style>{"#np-report{display:none}"}</style>
        </NoJs>
        <ScopedMessages namespaces={["check", "decree"]}>
          {/* the footer stays where it is while the check is read */}
          <div id="np-report" className="min-h-[44rem] print:min-h-0">
            <DecreeReportView lang={locale as Lang} covered={getIndex().acts.length} />
          </div>
        </ScopedMessages>
      </div>
    </Wrap>
  );
}
