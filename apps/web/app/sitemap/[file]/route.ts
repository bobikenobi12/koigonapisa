// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { SITE_URL } from "@/lib/format";
import { XML, sitemapEntries, sitemapPartXml, sitemapParts } from "@/lib/sitemap";

export const dynamicParams = false;

export function generateStaticParams() {
  return Array.from({ length: sitemapParts(sitemapEntries().length) }, (_, i) => ({ file: `${i}.xml` }));
}

/** One part of the sitemap: /sitemap/<n>.xml. */
export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const m = /^(\d+)\.xml$/.exec(file);
  const xml = m ? sitemapPartXml(SITE_URL, sitemapEntries(), Number(m[1])) : undefined;
  return xml ? new Response(xml, { headers: XML }) : new Response("Not found", { status: 404 });
}
