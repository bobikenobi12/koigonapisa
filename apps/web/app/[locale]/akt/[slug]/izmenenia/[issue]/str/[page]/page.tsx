// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { MissingPage } from "@/components/missing-page";
import { pageParam } from "@/lib/act-part";
import { IssuePage, issueMetadata } from "../../issue-page";

/** `/akt/{slug}/izmenenia/{issue}?str={page}`: proxy.ts rewrites it here (lib/act-part.ts). A page after the last is the last. */
export function generateStaticParams() {
  return [];
}

export const dynamicParams = true;

type Params = Promise<{ locale: string; slug: string; issue: string; page: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale, slug, issue } = await params;
  return issueMetadata(locale, slug, issue);
}

export default async function IssueNextPage({ params }: { params: Params }) {
  const { locale, slug, issue, page } = await params;
  const n = pageParam(page);
  return n ? <IssuePage locale={locale} slug={slug} issue={issue} page={n} /> : <MissingPage />;
}
