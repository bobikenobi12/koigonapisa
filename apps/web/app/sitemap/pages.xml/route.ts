// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { SITE_URL } from "@/lib/format";
import { XML, pageEntries, sitemapPartXml } from "@/lib/sitemap";

/** Per request: /podkrepa follows the switches the server runs with, which the build does not know. */
export const dynamic = "force-dynamic";

export function GET() {
  return new Response(sitemapPartXml(SITE_URL, pageEntries(), 0), { headers: XML });
}
