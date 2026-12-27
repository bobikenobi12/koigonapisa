// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { cx } from "./cx";
import { LawText } from "./law-text";

/** Who wrote a line: the issue of ДВ and the act that changed it. */
export interface Blame {
  /** „ДВ, бр. 86/2020“ */
  issue: string;
  /** The amending act or „първоначален текст“. */
  by?: ReactNode;
  /** What the issue changed; the changes page of that issue. */
  href?: string;
  /** 1–4, lib/ui/blame.ts. */
  age?: 1 | 2 | 3 | 4;
  /** Written by the same issue as the line above: only the stripe goes on. */
  same?: boolean;
  /** The line was repealed or voided by it. */
  dead?: boolean;
}

export interface ProvisionRow {
  /** The anchor: „al-2“. A link to #al-2 marks the row. */
  id?: string;
  /** „(1)“ of an алинея; the words of the law start after it. */
  marker?: string;
  /** The words of the law, with CiteLink, RedRing or Strike inside. */
  text: ReactNode;
  /** The text holds a table (./law-text.tsx). */
  block?: boolean;
  /** The точки: marker „1.“ and text. */
  items?: { marker: string; text: ReactNode }[];
  blame?: Blame;
  /** Our note in the margin: on wide screens beside the line, on a phone under it. */
  note?: ReactNode;
  /** This is the line the page is about. */
  target?: boolean;
}

/** One cell of the blame column. */
export function BlameCell({ issue, by, href, age, same, dead }: Blame) {
  const t = useTranslations("ui.law");
  const body = (
    <>
      <span className="sr-only">{t("wrote")} </span>
      <b>{issue}</b>
      {by ? <span>{by}</span> : null}
    </>
  );
  const rest = { className: "k-blame", "data-age": age, "data-tone": dead ? "dead" : undefined, "data-same": same || undefined };
  if (same) return <div {...rest} aria-hidden="true" />;
  return href ? <Link href={href} prefetch={false} {...rest}>{body}</Link> : <div {...rest}>{body}</div>;
}

/**
 * The text of a provision, one row per алинея, in the reading serif. With `blame` on the rows it
 * gets the „Кой го написа“ column on the left; with `note`, our margin on the right. Everything in
 * `text` is the law's own words: nothing there is explained, expanded or shortened.
 */
export function ProvisionText({ rows, small, className }: { rows: ProvisionRow[]; /** For long texts and side by side. */ small?: boolean; className?: string }) {
  const blame = rows.some((r) => r.blame);
  const notes = rows.some((r) => r.note);
  return (
    <div data-testid="provision-text" className={cx("k-prov", blame && "k-prov--blame", notes && "k-prov--notes", className)}>
      {rows.map((r, i) => (
        <div key={r.id ?? i} id={r.id} className="k-prov__row" data-target={r.target || undefined}>
          {blame ? r.blame ? <BlameCell {...r.blame} /> : <div /> : null}
          <div className={cx("k-prov__text k-law", small && "k-law--sm")}>
            <RowText block={r.block}>
              {r.marker ? <span className="k-prov__mark">{r.marker}</span> : null}
              {r.text}
            </RowText>
            {r.items?.map((it) => (
              <div key={it.marker} className="k-prov__item">
                <span className="k-prov__mark">{it.marker}</span>
                <div>{it.text}</div>
              </div>
            ))}
          </div>
          {notes ? r.note ? <aside className="k-prov__note">{r.note}</aside> : <div className="max-lg:hidden" /> : null}
        </div>
      ))}
    </div>
  );
}

/** A table cannot stand in a paragraph. */
const RowText = ({ block, children }: { block?: boolean; children: ReactNode }) => (block ? <div>{children}</div> : <p>{children}</p>);

/** A quoted piece of the law on its own, on the page or in a card. A plain text shows the tables in it, named by `label`. */
export function LawQuote({ children, small, label, className }: { children: ReactNode; small?: boolean; label?: string; className?: string }) {
  return <div className={cx("k-law whitespace-pre-line", small && "k-law--sm", className)}>{typeof children === "string" ? <LawText text={children} label={label} /> : children}</div>;
}
