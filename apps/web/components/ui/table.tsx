// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { cx } from "./cx";
import { Icon } from "./icon";
import { ChipLink, Disclosure } from "./navigation";

export interface Column {
  key: string;
  label: string;
  /** Right-aligned, figures under each other. */
  num?: boolean;
  /** The header is a link that sorts: `href` is the address after the click, `dir` the present order. */
  sort?: { href: string; dir?: "asc" | "desc" };
  /** Of the column on a wide screen. Once one is given all are kept (`table-layout: fixed`); the rest share what is left. */
  width?: string;
  className?: string;
}

export interface Row {
  key: string;
  /** One per column, in the columns' order; the first names the row. */
  cells: ReactNode[];
}

/**
 * Numbers to compare. On a phone each row becomes a small card (`mobile="stack"`); `scroll` keeps the
 * columns side by side with the first one fixed, only where comparing across is the point. Sorting is
 * in the address, on the server; a stacked table shows no head, so the same links stand above it.
 */
export function Table({ caption, columns, rows, foot, mobile = "stack", showCaption, testId }: { caption: string; columns: Column[]; rows: Row[]; /** „Общо“ and the sums. */ foot?: ReactNode[]; mobile?: "stack" | "scroll"; showCaption?: boolean; testId?: string }) {
  const t = useTranslations("ui.table");
  const cells = (r: ReactNode[]) =>
    r.map((c, i) => {
      const col = columns[i]!;
      return i === 0 ? (
        <th key={col.key} scope="row" className={col.className}>{c}</th>
      ) : (
        <td key={col.key} data-label={col.label} className={cx(col.num && "k-num", col.className)}>{c}</td>
      );
    });
  const table = (
    <table className={cx("k-table", mobile === "stack" && "k-table--stack", columns.some((c) => c.width) && "k-table--fixed")}>
      <caption className={showCaption ? "pb-2 text-small text-ink-2" : "sr-only"}>{caption}</caption>
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c.key} scope="col" aria-sort={c.sort?.dir ? (c.sort.dir === "asc" ? "ascending" : "descending") : undefined} className={cx(c.num && "k-num", c.className)} style={c.width ? { width: c.width } : undefined}>
              {c.sort ? (
                <Link href={c.sort.href} scroll={false} className="k-sort">
                  {c.label}
                  <Icon name={c.sort.dir === "asc" ? "sort-up" : "sort-down"} />
                  <span className="sr-only">{t("sort")}</span>
                </Link>
              ) : (
                c.label
              )}
            </th>
          ))}
        </tr>
      </thead>
      <tbody data-testid={testId}>{rows.map((r) => <tr key={r.key}>{cells(r.cells)}</tr>)}</tbody>
      {foot ? <tfoot><tr>{cells(foot)}</tr></tfoot> : null}
    </table>
  );
  const sorts = columns.filter((c) => c.sort);
  const now = sorts.find((c) => c.sort!.dir);
  if (mobile === "stack" && sorts.length)
    return (
      <>
        <div className="k-table-sort print:hidden">
          <Disclosure summary={now ? t("sortedBy", { col: now.label }) : t("sort")}>
            <div className="flex flex-wrap gap-2">
              {sorts.map((c) => (
                <ChipLink key={c.key} href={c.sort!.href} current={Boolean(c.sort!.dir)}>
                  {c.label}
                  {c.sort!.dir ? <Icon name={c.sort!.dir === "asc" ? "sort-up" : "sort-down"} /> : null}
                </ChipLink>
              ))}
            </div>
          </Disclosure>
        </div>
        {table}
      </>
    );
  return mobile === "scroll" ? <div className="k-table-scroll" role="region" aria-label={caption} tabIndex={0}>{table}</div> : table;
}
