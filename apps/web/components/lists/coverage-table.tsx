// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ActSummary } from "@murtvi/schema";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { TextLink } from "@/components/ui/link";
import { Table } from "@/components/ui/table";
import type { CoveredRow, HeldBackRow } from "@/lib/coverage";
import { formatDate } from "@/lib/format";
import type { Lang } from "@/lib/trust";
import { num } from "@/lib/ui/num";
import { ActCell } from "./acts-table";

export type CoverageEntry = { act: ActSummary } | { held: HeldBackRow };
type Drawn = { act: ActSummary; row: CoveredRow } | { held: HeldBackRow };

/** Every act we know: how its history was checked, how complete its text is, where the text comes from. */
export async function CoverageTable({ rows, lang }: { rows: Drawn[]; lang: Lang }) {
  const t = await getTranslations("coverage");
  const dv = (i?: { year: number; number: number }) => (i ? t("dvIssue", { number: i.number, year: i.year }) : t("dvUnknown"));

  /** The words of the source, then what follows from it for the problems of this act. */
  const source = (r: CoveredRow): ReactNode => {
    if (r.source === "unknown") return <div>{t("fromAmendments", { issue: dv(r.unknownFrom) })} <Small>{t("unknownCap")}</Small></div>;
    if (r.source === "dv") return t("fromDv", { issue: dv(r.promulgated) });
    const from = t("fromSeed", { publisher: r.seed?.publisher ?? "", issue: dv(r.seed?.through) });
    return <div>{r.seed?.url ? <TextLink href={r.seed.url}>{from}</TextLink> : from} <Small>{t("seedCap")}</Small></div>;
  };
  // one box per cell: on a phone a cell is a grid of its label and its value
  const text = (r: CoveredRow): ReactNode => (
    <div>
      {r.failedSteps ? t("textMissing", { failed: num(r.failedSteps), steps: num(r.steps) }) : r.completeThrough ? t("textCompleteTo", { date: formatDate(r.completeThrough, lang) }) : r.complete ? t("textComplete") : t("textPartial")}
      {r.annexesNotModelled ? <> <Small>{t("annexesNotModelled")}</Small></> : null}
    </div>
  );

  return (
    <Table
      caption={t("caption")}
      testId="results"
      columns={(["act", "history", "text", "source"] as const).map((k) => ({ key: k, label: t(`col.${k}`) }))}
      rows={rows.map((e) =>
        "held" in e
          ? { key: `held-${e.held.short}-${e.held.title}`, cells: [<ActCell key="a" act={e.held} />, t("history.held"), e.held.reason, <span key="s" className="text-ink-3">{t("none")}</span>] }
          : { key: e.act.slug, cells: [<ActCell key="a" act={e.act} href={`/akt/${e.act.slug}`} />, t(e.row.automatic ? "history.automatic" : "history.curated"), text(e.row), source(e.row)] },
      )}
    />
  );
}

const Small = ({ children }: { children: ReactNode }) => <span className="block text-small text-ink-2">{children}</span>;
