// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getIndex } from "@/lib/data";
import { SITE_URL } from "@/lib/format";
import { XML, partLastmods, sitemapEntries, sitemapIndexXml } from "@/lib/sitemap";

export const dynamic = "force-static";

/** The sitemap index: the parts under /sitemap/<n>.xml, each with its latest lastmod (lib/sitemap.ts). */
export function GET() {
  return new Response(sitemapIndexXml(SITE_URL, getIndex().asOf, partLastmods(sitemapEntries())), { headers: XML });
}
