// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import Link from "next/link";
import { KeepPrefs } from "@/components/keep-prefs";
import { SiteMark } from "@/components/site-mark";
import { PLAIN_PAGE_CSS } from "@/lib/ui/plain-page";
import { PREFS_SCRIPT } from "@/lib/ui/prefs";

export const metadata: Metadata = { title: "Няма такава страница · Кой го написа?", robots: { index: false } };

/** Fallback for paths outside any locale (the localized one is app/[locale]/not-found.tsx). */
export default function GlobalNotFound() {
  return (
    <html lang="bg" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREFS_SCRIPT }} />
        <style dangerouslySetInnerHTML={{ __html: PLAIN_PAGE_CSS }} />
      </head>
      <body>
        <KeepPrefs />
        <main>
          <Link className="b" href="/"><SiteMark className="" /><span>Кой го написа?</span></Link>
          <h1>Няма такава страница</h1>
          <p>
            Проверете адреса или <Link href="/tarsene" prefetch={false}>потърсете закона</Link>.
          </p>
        </main>
      </body>
    </html>
  );
}
