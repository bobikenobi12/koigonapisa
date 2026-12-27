// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import { Fragment, type CSSProperties, type ReactNode } from "react";
import { fullRows, headLayout, tableWidth, textBlocks } from "@/lib/legal/text-table";
import { TableHint } from "./table-hint";

/** A table of the law's own text: the first `head` rows name the columns, the first cell of each row the row. `words` are the cells as plain text, for the layout; `full` are the rows merged over the whole width. lib/reader-html.ts draws the same markup as a string. */
export function LawTable({ rows, head, words, full = [], label }: { rows: ReactNode[][]; head: number; words: string[][]; full?: number[]; /** The provision it is in: „чл. 21, ал. 1 от ЗДвП“. */ label?: string }) {
  const t = useTranslations("ui.law");
  const cols = rows[0]!.length;
  const caption = label ? t("tableIn", { label }) : t("table");
  const width = tableWidth(words, head, full);
  const filled = words.map((r) => r.map(Boolean));
  return (
    <div className="k-lawt" data-cols={width ? Math.min(cols, 6) : undefined} style={width ? ({ "--k-lawt-w": `${width}em` } as CSSProperties) : undefined}>
      <TableHint>{t("tableHint")}</TableHint>
      <div className="k-lawt__box" {...(width ? { role: "group", "aria-label": caption, tabIndex: 0 } : {})}>
        <table className="k-table">
          <caption className="sr-only">{caption}</caption>
          {head ? (
            <thead>
              {headLayout(filled.slice(0, head)).map((row, i) => (
                <tr key={i}>
                  {row.map(({ col, cols: wide, rows: deep }) => {
                    const span = { ...(wide > 1 ? { colSpan: wide } : {}), ...(deep > 1 ? { rowSpan: deep } : {}) };
                    // a column without a name has no header
                    return filled[i]![col] ? <th key={col} scope={wide > 1 ? "colgroup" : "col"} {...span}>{rows[i]![col]}</th> : <td key={col} {...span} />;
                  })}
                </tr>
              ))}
            </thead>
          ) : null}
          <tbody>
            {rows.slice(head).map((r, k) => (
              <tr key={k}>
                {full.includes(k + head) ? <th scope="row" colSpan={cols}>{r[0]}</th> : r.map((c, i) => (i ? <td key={i}>{c}</td> : <th key={i} scope="row">{c}</th>))}
              </tr>
            ))}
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
      <LawTable key={b.start} head={b.head} words={b.rows.map((r) => r.map((c) => text.slice(c.start, c.end)))} full={fullRows(b, text)} label={label} rows={b.rows.map((r) => r.map((c) => draw(c.start, c.end)))} />
    ),
  );
}
