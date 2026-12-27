// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import { Fragment, type ReactNode } from "react";
import { textBlocks, WIDE } from "@/lib/legal/text-table";

/** A table of the law's own text: the first row names the columns when `head`, the first cell of each row the row. lib/reader-html.ts draws the same markup as a string. */
export function LawTable({ rows, head, label }: { rows: ReactNode[][]; head: boolean; /** The provision it is in: „чл. 21, ал. 1 от ЗДвП“. */ label?: string }) {
  const t = useTranslations("ui.law");
  const cols = rows[0]!.length;
  const caption = label ? t("tableIn", { label }) : t("table");
  const wide = cols >= WIDE;
  return (
    <div className="k-lawt" data-cols={wide ? Math.min(cols, 6) : undefined}>
      {wide ? <p className="k-lawt__hint" aria-hidden="true">{t("tableHint")}</p> : null}
      <div className="k-lawt__box" {...(wide ? { role: "group", "aria-label": caption, tabIndex: 0 } : {})}>
        <table className="k-table">
          <caption className="sr-only">{caption}</caption>
          {head ? (
            <thead>
              <tr>{rows[0]!.map((c, i) => <th key={i} scope="col">{c}</th>)}</tr>
            </thead>
          ) : null}
          <tbody>
            {(head ? rows.slice(1) : rows).map((r, k) => <tr key={k}>{r.map((c, i) => (i ? <td key={i}>{c}</td> : <th key={i} scope="row">{c}</th>))}</tr>)}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * The law's words, with the tables in them as tables (lib/legal/text-table.ts). `draw` draws the part
 * between two offsets: references, marks, a strike. With a table inside it must not stand in a <p>.
 */
export function LawText({ text, draw = (from, to) => text.slice(from, to), label }: { text: string; draw?: (from: number, to: number) => ReactNode; label?: string }) {
  return textBlocks(text).map((b) =>
    b.kind === "prose" ? (
      <Fragment key={b.start}>{draw(b.start, b.end)}</Fragment>
    ) : (
      <LawTable key={b.start} head={b.head} label={label} rows={b.rows.map((r) => r.map((c) => draw(c.start, c.end)))} />
    ),
  );
}
