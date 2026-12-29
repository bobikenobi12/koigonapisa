// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useLayoutEffect } from "react";
import { SiteMark } from "@/components/site-mark";
import { PLAIN_PAGE_CSS } from "@/lib/ui/plain-page";
import { restoreTheme } from "@/lib/ui/prefs";

/**
 * The shell itself broke (app/[locale]/layout.tsx): no messages, no stylesheet, no router may be
 * counted on, so the words and the style are here and the button loads the address again.
 */
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useLayoutEffect(restoreTheme, []);
  return (
    <html lang="bg" suppressHydrationWarning>
      <head>
        <title>Страницата не се зареди</title>
        <meta name="robots" content="noindex" />
        <style dangerouslySetInnerHTML={{ __html: PLAIN_PAGE_CSS }} />
      </head>
      <body>
        <main data-testid="error-state" role="alert">
          {/* a plain link: the router may be what broke */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className="b" href="/"><SiteMark className="" /><span>Кой го написа?</span></a>
          <h1>Страницата не се зареди</h1>
          <p>Грешката е при нас. Адресът остава същият, така че няма да загубите мястото си.</p>
          <button type="button" data-testid="retry" onClick={() => window.location.reload()}>Опитайте отново</button>
          {error.digest ? <p>Код на грешката: {error.digest}</p> : null}
        </main>
      </body>
    </html>
  );
}
