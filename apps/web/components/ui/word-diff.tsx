// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import type { DiffRun } from "@/lib/legal/diff";
import { textDiff, type DiffBlock } from "@/lib/legal/text-diff";
import { cx } from "./cx";
import { LawTable } from "./law-text";

function Runs({ list }: { list: DiffRun[] }) {
  const t = useTranslations("ui.diff");
  return list.map((r, i) => {
    if (r.op === "same") return <span key={i}>{r.text}</span>;
    const T = r.op === "del" ? "del" : "ins";
    // the space after the words stays outside the mark
    const end = r.text.length - r.text.trimEnd().length;
    const words = end ? r.text.slice(0, -end) : r.text;
    return (
      <span key={i}>
        <T>
          <span className="sr-only">{t(r.op)} </span>
          {words}
        </T>
        {/* words put in the place of others stand apart from them */}
        {end ? r.text.slice(-end) : r.op === "del" && list[i + 1]?.op === "ins" ? " " : ""}
      </span>
    );
  });
}

/** Two wordings of one text, word by word: struck red was taken out, underlined blue was put in. Said aloud too. In a table the change is marked in its cell. */
export function WordDiff({ before, after, blocks, small, label, className }: { before?: string; after?: string; /** Ready, when the server has counted them. */ blocks?: DiffBlock[]; small?: boolean; /** The provision, for the name of a table in the text. */ label?: string; className?: string }) {
  const list = blocks ?? textDiff(before ?? "", after ?? "");
  const cls = cx("k-diff k-law whitespace-pre-line", small && "k-law--sm", className);
  const [only] = list;
  if (list.length === 1 && only && "runs" in only) return <p className={cls}><Runs list={only.runs} /></p>;
  return (
    <div className={cls}>
      {list.map((b, i) => ("runs" in b ? <p key={i}><Runs list={b.runs} /></p> : <LawTable key={i} head={b.head} words={b.rows.map((r) => r.map((c) => c.map((x) => x.text).join(" ")))} full={b.full} label={label} rows={b.rows.map((r) => r.map((c, k) => <Runs key={k} list={c} />))} />))}
    </div>
  );
}

/** What the two colours mean, once above the first difference. */
export function DiffLegend() {
  const t = useTranslations("ui.diff");
  return (
    <p className="k-diff flex gap-4 text-small" aria-hidden="true">
      <del>{t("out")}</del>
      <ins>{t("in")}</ins>
    </p>
  );
}
