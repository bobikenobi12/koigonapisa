// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { NextIntlClientProvider, hasLocale } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { DemoBanner } from "@/components/demo-banner";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Toaster } from "@/components/ui/toast";
import { routing } from "@/i18n/routing";
import { getIndex } from "@/lib/data";
import { CLIENT_NAMESPACES } from "@/lib/client-messages";
import { fontVariables } from "@/lib/fonts";
import { SITE_URL } from "@/lib/format";
import { PREFS_SCRIPT } from "@/lib/ui/prefs";

/** The browser's own bar in the colour of the paper (globals.css --paper). */
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafaf8" },
    { media: "(prefers-color-scheme: dark)", color: "#121417" },
  ],
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: `${t("title")} · ${t("tagline")}`, template: `%s · ${t("title")}` },
    description: t("description"),
    applicationName: t("title"),
    openGraph: { title: t("title"), description: t("description"), siteName: t("title"), type: "website", locale: "bg_BG" },
    twitter: { card: "summary_large_image", title: t("title"), description: t("description") },
    alternates: { types: { "text/plain": "/llms.txt", "application/atom+xml": "/feed.xml" } },
  };
}

export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const index = getIndex();
  // Client components only need these namespaces; the long-form page copy stays on the server.
  const all = await getMessages();
  const messages = Object.fromEntries(CLIENT_NAMESPACES.map((k) => [k, all[k]]));
  return (
    <html lang={locale} suppressHydrationWarning className={fontVariables}>
      <head>
        {/* the reader's theme and „Без съкращения“, before the first paint; the page itself is the same for all */}
        <script dangerouslySetInnerHTML={{ __html: PREFS_SCRIPT }} />
      </head>
      <body className="flex min-h-dvh flex-col antialiased">
        <NextIntlClientProvider messages={messages}>
          {index.demo ? <DemoBanner /> : null}
          <SiteHeader />
          <main id="main" tabIndex={-1} className="flex-1 focus:outline-none">{children}</main>
          <SiteFooter />
          <Toaster />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
