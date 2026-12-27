// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import Link from "next/link";
import { SiteMark } from "@/components/site-mark";
import { PLAIN_PAGE_CSS } from "@/lib/ui/plain-page";

export const metadata: Metadata = { title: "Тази страница не води никъде · Кой го написа?", robots: { index: false } };

/** Fallback for paths outside any locale (the localized one is app/[locale]/not-found.tsx). */
export default function GlobalNotFound() {
  return (
    <html lang="bg">
      <head>
        <style dangerouslySetInnerHTML={{ __html: PLAIN_PAGE_CSS }} />
      </head>
      <body>
        <main>
          <Link className="b" href="/"><SiteMark className="" /><span>Кой го написа?</span></Link>
          <h1>Тази страница не води никъде</h1>
          <p>
            Проверете адреса или <Link href="/tarsene" prefetch={false}>потърсете закона</Link>.
          </p>
        </main>
      </body>
    </html>
  );
}
