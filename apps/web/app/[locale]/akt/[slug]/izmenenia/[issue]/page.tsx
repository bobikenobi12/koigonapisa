// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { IssuePage, issueMetadata } from "./issue-page";

export function generateStaticParams() {
  return [];
}

export const dynamicParams = true;

type Params = Promise<{ locale: string; slug: string; issue: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale, slug, issue } = await params;
  return issueMetadata(locale, slug, issue);
}

export default async function IssueFirstPage({ params }: { params: Params }) {
  const { locale, slug, issue } = await params;
  return <IssuePage locale={locale} slug={slug} issue={issue} />;
}
