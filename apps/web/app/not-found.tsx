// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import Link from "next/link";
import { PLAIN_PAGE_CSS } from "@/lib/ui/plain-page";

export const metadata: Metadata = { title: "Тази страница не води никъде · koigonapisa.bg", robots: { index: false } };

/** Fallback for paths outside any locale (the localized one is app/[locale]/not-found.tsx). */
export default function GlobalNotFound() {
  return (
    <html lang="bg">
      <head>
        <style dangerouslySetInnerHTML={{ __html: PLAIN_PAGE_CSS }} />
      </head>
      <body>
        <main>
          <Link className="b" href="/">Кой го написа<i>?</i></Link>
          <h1>Тази страница не води никъде</h1>
          <p>
            Проверете адреса или <Link href="/tarsene">потърсете закона</Link>.
          </p>
        </main>
      </body>
    </html>
  );
}
