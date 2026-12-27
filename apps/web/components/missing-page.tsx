// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense, type ReactNode } from "react";
import { Keep404 } from "./keep-404";
import { Button } from "./ui/button";
import { SearchInput } from "./ui/field";
import { TextLink } from "./ui/link";

/** What a page that does not exist says: the title, a search field, two ways on. */
export async function NotFoundView() {
  const t = await getTranslations("pages.notFound");
  const u = await getTranslations("ui.states");
  return (
    <div className="wrap pt-10 lg:pt-16">
      <h1 className="max-w-[16em] text-display">{t("title")}</h1>
      <p className="mt-2.5 text-deck text-ink-2">{u("wrongAddress")}</p>
      <form action="/tarsene" method="get" role="search" className="mt-6 max-w-[46rem]">
        <SearchInput big name="q" label={u("searchLabel")} placeholder={u("searchHint")}>
          <Button type="submit" variant="primary">{u("search")}</Button>
        </SearchInput>
      </form>
      <p className="mt-5 flex flex-wrap gap-x-6 gap-y-2">
        <TextLink look="action" href="/">{u("home")}</TextLink>
        <TextLink look="action" href="/aktove">{u("acts")}</TextLink>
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
 *
 * `children`: the page's own words instead of the general ones („Този проблем вече не е в списъка“). They
 * stay when the browser takes the page over (keep-404.tsx).
 */
export function MissingPage({ children }: { children?: ReactNode }) {
  const words = children ?? <NotFoundView />;
  return (
    <Keep404 page={words}>
      <Suspense fallback={words}>
        <Throw404 />
      </Suspense>
    </Keep404>
  );
}

/** Its title; a crawler should not keep it. */
export async function missingMeta(locale: string): Promise<Metadata> {
  const t = await getTranslations({ locale, namespace: "pages.notFound" });
  return { title: t("title"), robots: { index: false } };
}
