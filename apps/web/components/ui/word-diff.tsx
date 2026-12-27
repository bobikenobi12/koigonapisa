// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import { wordDiff, type DiffRun } from "@/lib/legal/diff";
import { cx } from "./cx";

/** Two wordings of one text, word by word: struck red was taken out, underlined blue was put in. Said aloud too. */
export function WordDiff({ before, after, runs, small, className }: { before?: string; after?: string; /** Ready runs, when the server has counted them. */ runs?: DiffRun[]; small?: boolean; className?: string }) {
  const t = useTranslations("ui.diff");
  const list = runs ?? wordDiff(before ?? "", after ?? "");
  return (
    <p className={cx("k-diff k-law whitespace-pre-line", small && "k-law--sm", className)}>
      {list.map((r, i) => {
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
      })}
    </p>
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
