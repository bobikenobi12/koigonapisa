// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { pageItems, type Paged } from "@/lib/list-query";
import { num } from "@/lib/ui/num";
import { cx } from "./cx";
import { Icon } from "./icon";

/** Where this page stands: ЗДвП / чл. 45. The page itself is not in it: its name is the h1 below. */
export function Breadcrumb({ items }: { items: { href: string; label: ReactNode }[] }) {
  const t = useTranslations("ui.nav");
  return (
    <nav aria-label={t("trail")}>
      <ol className="k-trail">
        {items.map((i) => (
          <li key={i.href}>
            <Link href={i.href} className="k-link k-link--quiet">{i.label}</Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export interface TabItem {
  key: string;
  href: string;
  label: ReactNode;
  /** After the label, grey: how many there are. */
  count?: number;
}

/**
 * Views of the same thing, each with its own address. They wrap onto a second line on a phone and
 * never scroll sideways: five at most, one or two words each.
 */
export function TabLinks({ items, current, label }: { items: TabItem[]; current: string; label: string }) {
  return (
    <nav aria-label={label} className="k-tabs">
      {items.map((i) => (
        <Link key={i.key} href={i.href} scroll={false} aria-current={i.key === current ? "page" : undefined}>
          {i.label}
          {i.count !== undefined ? <small className="text-small font-normal text-ink-3">{num(i.count)}</small> : null}
        </Link>
      ))}
    </nav>
  );
}

/** Two or three ways to look at one thing, joined: „Текст | Разлики“. */
export function Segmented({ items, current, label }: { items: TabItem[]; current: string; label: string }) {
  return (
    <nav aria-label={label} className="k-seg">
      {items.map((i) => (
        <Link key={i.key} href={i.href} scroll={false} aria-current={i.key === current ? "page" : undefined}>{i.label}</Link>
      ))}
    </nav>
  );
}

/** A ready choice in one tap: an example search, a common filter. */
export function ChipLink({ href, current, count, children }: { href: string; current?: boolean; count?: number; children: ReactNode }) {
  return (
    <Link href={href} scroll={false} className="k-chip" aria-current={current ? "true" : undefined}>
      {children}
      {count !== undefined ? <small>{num(count)}</small> : null}
    </Link>
  );
}

/** What the list is filtered by, each with its ×, and „Изчистете“. Nothing chosen, nothing shown. */
export function ActiveFilters({ items, clearHref }: { items: { key: string; label: string; href: string }[]; clearHref: string }) {
  const t = useTranslations("ui.filters");
  if (!items.length) return null;
  return (
    <ul aria-label={t("active")} className="flex flex-wrap items-center gap-2">
      {items.map((i) => (
        <li key={i.key} className="k-chip k-chip--value">
          {i.label}
          <Link href={i.href} scroll={false} aria-label={t("remove", { name: i.label })}><Icon name="close" /></Link>
        </li>
      ))}
      <li><Link href={clearHref} scroll={false} className="k-link k-link--action ml-1 text-small">{t("clear")}</Link></li>
    </ul>
  );
}

/** Pages of a list, each with its own address. `href` gives the address of page n (lib/list-query hrefWith). */
export function Pagination({ paged, href, label }: { paged: Pick<Paged<unknown>, "page" | "pages" | "total" | "from" | "to">; href: (page: number) => string; label?: string }) {
  const t = useTranslations("ui.pages");
  const { page, pages, total, from, to } = paged;
  if (pages <= 1) return null;
  const step = (n: number, on: boolean, name: "prev" | "next") => {
    const body = name === "prev" ? <><Icon name="left" /><span className="max-sm:sr-only">{t(name)}</span></> : <><span className="max-sm:sr-only">{t(name)}</span><Icon name="right" /></>;
    return on ? <Link href={href(n)} rel={name} className="k-page k-page--step">{body}</Link> : <span aria-disabled="true" className="k-page k-page--step">{body}</span>;
  };
  return (
    <nav aria-label={label ?? t("label")} className="k-pages">
      <p className="text-ink-2">{t("range", { from: num(from), to: num(to), total: num(total) })}</p>
      <div className="flex items-center gap-1">
        {step(page - 1, page > 1, "prev")}
        <ol className="max-sm:hidden">
          {pageItems(page, pages).map((n, i) => (
            <li key={`${n}-${i}`}>
              {n === "gap" ? <span className="k-page text-ink-3">…</span> : <Link href={href(n)} aria-label={t("page", { n })} aria-current={n === page ? "page" : undefined} className="k-page">{n}</Link>}
            </li>
          ))}
        </ol>
        <span className="px-2 sm:hidden">{t("of", { page, pages: num(pages) })}</span>
        {step(page + 1, page < pages, "next")}
      </div>
    </nav>
  );
}

/** A closed part that opens in place, without JavaScript. `row`: one of a list of questions or articles. */
export function Disclosure({ summary, note, row, open, id, children }: { summary: ReactNode; /** At the right end of a row. */ note?: ReactNode; row?: boolean; open?: boolean; id?: string; children: ReactNode }) {
  return (
    <details id={id} open={open} className={cx("k-more", row && "k-more--row")}>
      <summary>
        <Icon name="right" />
        <span>{summary}</span>
        {note ? <small>{note}</small> : null}
      </summary>
      <div className={row ? "pb-5 sm:pl-8" : "pt-2"}>{children}</div>
    </details>
  );
}

/** Machine text to look at or copy: Lean, JSON, an address. The only thing on the site that may scroll sideways, inside itself. */
export function Code({ children, label }: { children: string; label: string }) {
  return <pre className="k-code" tabIndex={0} role="region" aria-label={label}><code>{children}</code></pre>;
}
