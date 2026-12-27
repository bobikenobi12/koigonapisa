// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { SITE_NAME } from "@/lib/meta";
import { homeCard } from "@/lib/og-card";

export const alt = `${SITE_NAME} · Къде води законът?`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The home page's share card: how many references do not work, and the map with their places. */
export default async function Image({ params }: { params: Promise<{ locale: string }> }) {
  const lang = (await params).locale === "en" ? "en" : "bg";
  return homeCard(lang);
}
