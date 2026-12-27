// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { pageItems, type Paged } from "@/lib/list-query";

/**
 * From before the redesign: only the pages not redone yet use these. New pages take `Pagination` and
 * `EmptyState` from components/ui; delete this file with its last user.
 */

/** Nothing matches: one line and one way out. */
export async function EmptyState({ clearHref, colSpan, text }: { clearHref?: string; colSpan?: number; text?: string }) {
  const tl = await getTranslations("list");
  const body = (
    <div className="py-12 text-center">
      <p className="t-body text-text-secondary">{text ?? tl("empty")}</p>
      {clearHref ? (
        <Link href={clearHref} className="ui-btn mt-3">{tl("clearFilters")}</Link>
      ) : null}
    </div>
  );
  return colSpan ? (
    <tr className="hover:!bg-transparent">
      <td colSpan={colSpan}>{body}</td>
    </tr>
  ) : (
    body
  );
}

/**
 * Pages of a list (docs/DESIGN.md „List page“): „1–50 от 336“ at the left; at the right „‹ Предишна“,
 * the page numbers (first, last, the current one and its neighbours) and „Следваща ›“. Plain links,
 * so a page can be shared and the back button works; the `prev`/`next` links also go to <head>
 * (React hoists them). On a phone the numbers give way to „стр. 2 от 7“.
 */
export async function Pagination<T>({ paged, href, className = "mt-3" }: { paged: Pick<Paged<T>, "page" | "pages" | "from" | "to" | "total">; href: (page: number) => string; className?: string }) {
  const tl = await getTranslations("list");
  const { page, pages } = paged;
  const prev = page > 1 ? href(page - 1) : undefined;
  const next = page < pages ? href(page + 1) : undefined;
  return (
    <div className={`${className} flex flex-wrap items-center justify-between gap-3 t-label`}>
      <p className="font-mono text-[12px] tabular text-text-tertiary">{tl("range", { from: paged.from, to: paged.to, total: paged.total })}</p>
      {pages > 1 ? (
        <nav aria-label={tl("pages")} className="flex items-center gap-1">
          {prev ? <link rel="prev" href={prev} /> : null}
          {next ? <link rel="next" href={next} /> : null}
          {prev ? (
            <Link href={prev} className="ui-btn ui-btn--ghost">‹ {tl("prev")}</Link>
          ) : (
            <span className="ui-btn ui-btn--ghost" aria-disabled="true">‹ {tl("prev")}</span>
          )}
          <span className="px-2 font-mono text-[12px] tabular text-text-secondary sm:hidden">{tl("page", { page, pages })}</span>
          <ol className="hidden items-center gap-0.5 sm:flex">
            {pageItems(page, pages).map((n, i) =>
              n === "gap" ? (
                <li key={`gap-${i}`} aria-hidden="true" className="w-6 text-center text-text-tertiary">…</li>
              ) : (
                <li key={n}>
                  {n === page ? (
                    <span aria-current="page" className="ui-btn ui-page">{n}</span>
                  ) : (
                    <Link href={href(n)} aria-label={tl("goTo", { page: n })} className="ui-btn ui-btn--ghost ui-page">{n}</Link>
                  )}
                </li>
              ),
            )}
          </ol>
          {next ? (
            <Link href={next} className="ui-btn ui-btn--ghost">{tl("next")} ›</Link>
          ) : (
            <span className="ui-btn ui-btn--ghost" aria-disabled="true">{tl("next")} ›</span>
          )}
        </nav>
      ) : null}
    </div>
  );
}
