// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { NextIntlClientProvider } from "next-intl";
import { getMessages, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { OutboxProvider } from "@/components/lawyer/outbox";
import { gatewayOrigin, gatewaySecret } from "@/lib/kep-tls";
import { currentSession } from "@/lib/lawyer-session";

/**
 * The lawyers' pages add their own namespace for the client forms (with `ui`, for the design system's
 * own words), so the root layout does not ship it to every page, and the outbox, which sends an answer while the next problem is already open.
 */
export default async function LawyersLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [all, session] = await Promise.all([getMessages(), currentSession()]);
  return (
    <NextIntlClientProvider locale={locale} messages={{ lawyers: all.lawyers, ui: all.ui }}>
      <OutboxProvider lawyer={session?.id} card={Boolean(gatewayOrigin() && gatewaySecret())}>{children}</OutboxProvider>
    </NextIntlClientProvider>
  );
}
