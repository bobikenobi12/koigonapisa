// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { MissingPage } from "@/components/missing-page";
import { partParam } from "@/lib/act-part";
import { ActPage, actMetadata } from "../../act-page";

/**
 * A part of the act's text. Its public address is `/akt/{slug}?chast={part}`: proxy.ts rewrites that
 * here, so each part is a path Next caches (lib/act-part.ts), and sends this path, when asked for
 * directly, back to it. A part after the last is the last.
 */
export function generateStaticParams() {
  return [];
}

export const dynamicParams = true;

type Params = Promise<{ locale: string; slug: string; part: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale, slug } = await params;
  return actMetadata(locale, slug);
}

export default async function ActPartPage({ params }: { params: Params }) {
  const { locale, slug, part } = await params;
  const n = partParam(part);
  return n ? <ActPage locale={locale} slug={slug} part={n} /> : <MissingPage />;
}
