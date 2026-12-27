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

/**
 * A4, black on white whatever the theme: the tokens are set again for paper, the table keeps its
 * columns (a sheet is narrower than the width at which it stacks on a screen), its header is on
 * every page and no row is split. geometricPrecision: without it Chrome on Linux (and on a screen of
 * 1x) lays the paper out with letters of whole pixels, and small text comes out spaced.
 */
const PRINT_CSS = `
@page { size: A4; margin: 16mm 15mm 18mm; }
@media print {
  html, html[data-theme] { color-scheme: light; --paper: #fff; --sheet: #fff; --news: #fff; --ink: #000; --ink-2: #222; --ink-3: #222; --red: #000; --blue: #000; --amber: #000; --line: #777; --rule: #aaa; font-size: 13px; text-rendering: geometricPrecision; }
  body, body * { text-rendering: inherit; }
  main .wrap { max-width: none; padding: 0; }
  main header { padding-top: 0; }
  main h1 { font-size: 20px; }
  .np-report h2 { font-size: 17px; }
  .np-report { padding-right: 1px; }
  .np-report table { display: table; }
  .np-report thead { display: table-header-group !important; position: static !important; width: auto !important; height: auto !important; clip-path: none !important; }
  .np-report footer .font-mono { font-size: 8.5px; }
  .np-report tr { display: table-row !important; break-inside: avoid; }
  .np-report :is(td, th) { display: table-cell !important; padding: 6px 10px 6px 0 !important; border-bottom: 1px solid var(--rule) !important; }
  .np-report tbody :is(td, th)::before { content: none !important; }
  .np-report tbody :is(td, th):nth-child(1) { width: 25%; }
  .np-report tbody :is(td, th):nth-child(2) { width: 25%; }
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
          <div id="np-report">
            <DecreeReportView lang={locale as Lang} covered={getIndex().acts.length} />
          </div>
        </ScopedMessages>
      </div>
    </Wrap>
  );
}
