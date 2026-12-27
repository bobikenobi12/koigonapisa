// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Тази страница не води никъде · koigonapisa.bg", robots: { index: false } };

/** Fallback for paths outside any locale (the localized one is app/[locale]/not-found.tsx). */
export default function GlobalNotFound() {
  return (
    <html lang="bg">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: 48 }}>
        <h1>Тази страница не води никъде</h1>
        <p>
          <Link href="/">koigonapisa.bg</Link>
        </p>
      </body>
    </html>
  );
}
