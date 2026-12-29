// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { MetadataRoute } from "next";
import { ROBOTS_ONLY, TRAINING_CRAWLERS } from "@/lib/crawlers";
import { SITE_URL } from "@/lib/format";

/** Search engines are welcome; crawlers that collect pages for training are not (lib/crawlers.ts). */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/" },
      { userAgent: [...TRAINING_CRAWLERS, ...ROBOTS_ONLY], disallow: "/" },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
