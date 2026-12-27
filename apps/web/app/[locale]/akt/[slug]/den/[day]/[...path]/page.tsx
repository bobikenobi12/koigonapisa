// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { MissingPage, missingMeta } from "@/components/missing-page";
import { routeDay } from "@/lib/act-day";
import { ProvisionPage, provisionMetadata } from "../../../[...path]/provision-page";

/**
 * A provision on another day. Its public URL is `/akt/{slug}/{unit…}?den={day}`: proxy.ts
 * rewrites that here, so each day is a path Next caches (docs/RENDERING.md „The page cache“).
 */
export function generateStaticParams() {
  return [];
}

export const dynamicParams = true;

type Params = Promise<{ locale: string; slug: string; day: string; path: string[] }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale, slug, day, path } = await params;
  const asked = routeDay(day);
  return asked ? provisionMetadata(locale, slug, path, asked.day) : missingMeta(locale);
}

export default async function ProvisionDayPage({ params }: { params: Params }) {
  const { locale, slug, day, path } = await params;
  const asked = routeDay(day);
  if (!asked) return <MissingPage />;
  return <ProvisionPage locale={locale} slug={slug} path={path} day={asked.day} badDay={asked.bad} />;
}
