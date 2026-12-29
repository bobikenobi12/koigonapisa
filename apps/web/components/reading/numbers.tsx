// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Index } from "@murtvi/schema";
import { useTranslations } from "next-intl";
import { TextLink } from "@/components/ui/link";
import { Disclosure } from "@/components/ui/navigation";
import { Table } from "@/components/ui/table";
import { indexHeadline, problemCounts } from "@/lib/buckets";
import { denominatorRow } from "@/lib/coverage";
import { formatDate } from "@/lib/format";
import { num } from "@/lib/ui/num";

/**
 * How many references were read, how many were checked and how many were not: what the count of
 * problems is to be read against (docs/METHODOLOGY.md §3b). Curated acts; the sums come from the
 * index, each act's own row under them.
 */
export function Numbers({ index }: { index: Index }) {
  const t = useTranslations("pages.numbers");
  const n = index.totals;
  const h = indexHeadline(index);
  const p = problemCounts(index);
  const v = (x: number | undefined) => (x === undefined ? "–" : num(x));
  const date = formatDate(index.asOf, "bg");
  const facts: [string, string, number | undefined][] = [
    [t("extracted"), t("extractedText"), n.extracted],
    [t("inScope"), t("inScopeText"), n.inScope],
    [t("checked"), t("checkedText", { date }), n.checked],
    [t("outside"), t("outsideText"), n.outside],
    [t("wholeAct"), t("wholeActText"), n.wholeAct],
    [t("spent"), t("spentText"), n.spent],
    [t("steps"), t("stepsText"), n.steps !== undefined ? n.steps - (n.failedSteps ?? 0) : undefined],
    [t("failed"), t("failedText"), n.failedSteps],
    [t("deliberate"), t("deliberateText"), h.deliberate],
  ];
  const rows = index.acts.filter((a) => a.curation !== "automatic").map(denominatorRow);
  return (
    <>
      {p.automatic.problems ? (
        <p data-testid="how-counted" className="mb-5 max-w-[46em]">
          {t("problems", { total: num(p.total), acts: p.acts, confirmed: p.confirmed, probable: num(p.probable), listed: num(p.listed), signals: num(p.signals), automatic: num(p.automatic.problems), automaticActs: p.automatic.acts })}
        </p>
      ) : null}
      <Table
        caption={t("title")}
        columns={[{ key: "what", label: "" }, { key: "text", label: "" }, { key: "n", label: t("number"), num: true }].map((c) => ({ ...c, label: c.label || t(c.key === "what" ? "what" : "meaning") }))}
        rows={facts.map(([what, text, x]) => ({ key: what, cells: [what, <span key="t" className="text-ink-2">{text}</span>, v(x)] }))}
      />
      <div className="mt-4">
        <Disclosure summary={t("byAct")} note={num(rows.length)}>
          <Table
            mobile="scroll"
            caption={`${t("title")}: ${t("byAct")}`}
            columns={[
              { key: "act", label: t("act") },
              ...(["extracted", "inScope", "checked", "outside", "wholeAct", "spent", "failed", "probable", "signals", "deliberate"] as const).map((key) => ({ key, label: t(key), num: true })),
            ]}
            rows={rows.map((r) => ({
              key: r.slug,
              cells: [
                <TextLink key="a" href={`/akt/${r.slug}`}>{r.short}</TextLink>,
                v(r.extracted), v(r.inScope), v(r.checked), v(r.outside), v(r.wholeAct), v(r.spent), v(r.failedSteps), v(r.defects), v(r.signals), v(r.deliberate),
              ],
            }))}
            foot={[t("total"), v(n.extracted), v(n.inScope), v(n.checked), v(n.outside), v(n.wholeAct), v(n.spent), v(n.failedSteps), v(h.defects), v(h.signals), v(h.deliberate)]}
          />
        </Disclosure>
      </div>
    </>
  );
}
