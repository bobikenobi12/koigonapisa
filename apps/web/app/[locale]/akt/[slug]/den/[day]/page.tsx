// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { routeDay } from "@/lib/act-day";
import { ActPage, actMetadata } from "../../act-page";

/**
 * The act on another day. Its public URL is `/akt/{slug}?den={day}`: proxy.ts rewrites that here,
 * so each day is a path Next caches like any other page (docs/RENDERING.md „The page cache“), and
 * redirects this path, when asked for directly, back to it.
 */
export function generateStaticParams() {
  return [];
}

export const dynamicParams = true;

type Params = Promise<{ locale: string; slug: string; day: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale, slug } = await params;
  return actMetadata(locale, slug);
}

export default async function ActDayPage({ params }: { params: Params }) {
  const { locale, slug, day } = await params;
  const asked = routeDay(day);
  if (!asked) notFound();
  // TODO(act lane): `asked.bad` is „?den=“ that is not a day: say so (`notice`)
  return <ActPage locale={locale} slug={slug} day={asked.day} />;
}
