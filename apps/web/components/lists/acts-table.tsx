// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ActSummary } from "@murtvi/schema";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { TextLink } from "@/components/ui/link";
import { Badge } from "@/components/ui/marks";
import { Table } from "@/components/ui/table";
import { actHeadline } from "@/lib/buckets";
import { isAutomatic } from "@/lib/curation";
import { knownFrom } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { totals, type ActCol } from "@/lib/leaderboard";
import type { Lang } from "@/lib/trust";
import { num } from "@/lib/ui/num";

/** The name of an act in a list: the title in words, its abbreviation, what sets it apart. */
export async function ActCell({ act, href, automatic, from }: { act: Pick<ActSummary, "short" | "title"> & Partial<Pick<ActSummary, "status" | "partial">>; href?: string; automatic?: boolean; /** The first day we have its text, when its history starts late. */ from?: string }) {
  const t = await getTranslations("acts");
  const marks = [act.status === "repealed" ? t("repealedAct") : "", automatic ? t("automatic") : "", act.partial ? t("partialLabel") : "", from ? t("textFrom", { date: formatDate(from, "bg") }) : ""].filter(Boolean);
  return (
    <>
      {href ? <TextLink look="quiet" href={href} className="font-semibold">{act.title}</TextLink> : <span className="font-semibold">{act.title}</span>}{" "}
      <span className="font-normal text-ink-2">{act.short}</span>
      {marks.map((m) => <span key={m} className="font-normal"> <Badge>{m}</Badge></span>)}
    </>
  );
}

/** Enough for the head and the figures; the name of the act has the rest. */
const WIDTH: Partial<Record<ActCol, string>> = { references: "7rem", proven: "7.5rem", probable: "6.75rem", signal: "7.75rem", lastDv: "7.25rem" };

/**
 * The acts of /aktove: one page of rows, sorted by links in the headers, with a last row that adds up
 * every act the filters let through, not only this page.
 */
export async function ActsTable({ rows, matched, cols, sort, sortHref, lang }: { rows: ActSummary[]; matched: ActSummary[]; cols: ActCol[]; sort: { col: ActCol; dir: 1 | -1 }; sortHref: (col: ActCol, dir: 1 | -1) => string; lang: Lang }) {
  const t = await getTranslations("acts");
  const tt = await getTranslations("tier");
  const sum = totals(matched);
  // a total over curated and automatic acts together is not the site's figure: it says so
  const mixed = matched.some((a) => a.curation === "automatic") && matched.some((a) => a.curation !== "automatic");
  const label = (c: ActCol): string => (c === "act" || c === "references" || c === "lastDv" ? t(c) : tt(c as "proven" | "probable" | "signal"));

  const cell = (a: ActSummary, c: ActCol): ReactNode => {
    if (c === "act") return <ActCell act={a} href={`/akt/${a.slug}`} automatic={isAutomatic(a)} from={knownFrom(a.slug)} />;
    if (c === "lastDv") return formatDate(a.lastAmended.date, lang);
    if (c === "references") return num(a.health.references);
    const n = c === "signal" ? actHeadline(a).signals : a.health.findings[c as "proven" | "probable"];
    return n ? <TextLink href={`/akt/${a.slug}#findings`} aria-label={`${label(c)}: ${num(n)}, ${a.short}`}>{num(n)}</TextLink> : <span className="text-ink-3">0</span>;
  };
  const total = (c: ActCol): ReactNode => (c === "act" ? t(mixed ? "totalMixed" : "total") : c === "lastDv" ? "" : num(sum[c as "references" | "proven" | "probable" | "signal"]));

  const next = (c: ActCol): 1 | -1 => (sort.col === c ? (sort.dir === 1 ? -1 : 1) : c === "act" ? 1 : -1);

  return (
    <Table
      caption={t("caption")}
      testId="results"
      columns={cols.map((c) => {
        const on = sort.col === c;
        return { key: c, label: label(c), num: c !== "act" && c !== "lastDv", ...(WIDTH[c] ? { width: WIDTH[c] } : {}), sort: { href: sortHref(c, next(c)), ...(on ? { dir: sort.dir === 1 ? ("asc" as const) : ("desc" as const) } : {}) } };
      })}
      rows={rows.map((a) => ({ key: a.slug, cells: cols.map((c) => cell(a, c)) }))}
      foot={matched.length > 1 ? cols.map(total) : undefined}
    />
  );
}
