// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Link } from "@/i18n/navigation";

/** What a page that does not exist says: the title, a search field, two ways on. */
export async function NotFoundView() {
  const t = await getTranslations("pages.notFound");
  const nav = await getTranslations("nav");
  return (
    <div className="vx-wrap pt-6 pb-24">
      <h1 className="t-title">
        {t("title")} <span className="font-mono text-[13px] font-normal text-text-tertiary">404</span>
      </h1>
      <p className="mt-1 max-w-prose t-label text-text-secondary">{t("text")}</p>
      <form action="/tarsene" method="get" role="search" className="mt-4 flex max-w-xl gap-2">
        <label className="flex-1">
          <span className="sr-only">{nav("search")}</span>
          <input type="search" name="q" maxLength={200} placeholder={nav("search")} className="ui-input w-full" />
        </label>
        <button type="submit" className="ui-btn ui-btn--primary">{nav("search")}</button>
      </form>
      <p className="mt-4 flex gap-4 t-label">
        <Link href="/" className="mc-link">{nav("home")}</Link>
        <Link href="/aktove" className="mc-link">{nav("acts")}</Link>
      </p>
    </div>
  );
}

async function Throw404(): Promise<never> {
  notFound();
}

/**
 * The 404 of a page kept in Next's page cache; return it instead of calling notFound() there.
 *
 * notFound() above every Suspense boundary fails the whole server render, and Next then answers
 * with an empty <body> and the site's default title, to be filled in by the browser: nothing for a
 * crawler, a reader without JavaScript or a slow phone. Thrown inside a boundary, the same error
 * still makes the status 404 while the boundary's fallback, the page's text, stays in the HTML.
 * It works only for prerendered (ISR) routes: a per-request one has sent its 200 by then.
 * scripts/smoke-api.mjs checks it on the built site.
 */
export function MissingPage() {
  return (
    <Suspense fallback={<NotFoundView />}>
      <Throw404 />
    </Suspense>
  );
}

/** Its title; a crawler should not keep it. */
export async function missingMeta(locale: string): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: "pages.notFound" });
  return { title: t("title"), robots: { index: false } };
}
