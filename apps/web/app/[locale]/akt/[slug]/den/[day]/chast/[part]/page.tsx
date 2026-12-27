// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { MissingPage } from "@/components/missing-page";
import { routeDay } from "@/lib/act-day";
import { partParam } from "@/lib/act-part";
import { ActPage, actMetadata } from "../../../../act-page";

/** A part of the act's text on another day: `/akt/{slug}?den={day}&chast={part}` (lib/act-part.ts). */
export function generateStaticParams() {
  return [];
}

export const dynamicParams = true;

type Params = Promise<{ locale: string; slug: string; day: string; part: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale, slug } = await params;
  return actMetadata(locale, slug);
}

export default async function ActDayPartPage({ params }: { params: Params }) {
  const { locale, slug, day, part } = await params;
  const asked = routeDay(day);
  const n = partParam(part);
  return asked && n ? <ActPage locale={locale} slug={slug} day={asked.day} badDay={asked.bad} part={n} /> : <MissingPage />;
}
