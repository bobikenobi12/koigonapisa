// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { MissingPage, missingMeta } from "@/components/missing-page";

/** Cached pages, not per-request ones: only those can send a 404 with its text (MissingPage). */
export function generateStaticParams() {
  return [];
}

export const dynamicParams = true;

type Params = Promise<{ locale: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  return missingMeta((await params).locale);
}

/** Unknown paths under a locale render the localized not-found page. */
export default async function CatchAll({ params }: { params: Params }) {
  setRequestLocale((await params).locale);
  return <MissingPage />;
}
