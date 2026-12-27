// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import { Fragment, type ReactNode } from "react";
import { textBlocks, WIDE } from "@/lib/legal/text-table";

/** A table of the law's own text: the first row names the columns, the first cell of each row the row. lib/reader-html.ts draws the same markup as a string. */
export function LawTable({ rows, label }: { rows: ReactNode[][]; /** The provision it is in: „чл. 21, ал. 1 от ЗДвП“. */ label?: string }) {
  const t = useTranslations("ui.law");
  const [head, ...body] = rows;
  const caption = label ? t("tableIn", { label }) : t("table");
  const wide = head!.length >= WIDE;
  return (
    <div className="k-lawt" data-cols={wide ? Math.min(head!.length, 6) : undefined}>
      {wide ? <p className="k-lawt__hint" aria-hidden="true">{t("tableHint")}</p> : null}
      <div className="k-lawt__box" {...(wide ? { role: "group", "aria-label": caption, tabIndex: 0 } : {})}>
        <table className="k-table">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>{head!.map((c, i) => <th key={i} scope="col">{c}</th>)}</tr>
          </thead>
          <tbody>
            {body.map((r, k) => <tr key={k}>{r.map((c, i) => (i ? <td key={i}>{c}</td> : <th key={i} scope="row">{c}</th>))}</tr>)}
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
      <LawTable key={b.start} label={label} rows={b.rows.map((r) => r.map((c) => draw(c.start, c.end)))} />
    ),
  );
}
