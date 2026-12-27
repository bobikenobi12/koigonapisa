// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * „Списък за почистване“ per committee (#70): every open break in the acts a committee leads,
 * oldest first, with where it broke and the ДВ issue that broke it. Pure over the export.
 */

import type { Act, Finding } from "@murtvi/schema";
import { signalRanges } from "./buckets";
import { COMMITTEES, actsOfCommittee, committeeLabel } from "./committees";
import { SITE_URL, formatDate, formatDv, localePath } from "./format";
import { TIER_LABEL, type Lang } from "./trust";

export interface CommitteeList {
  id: string;
  name: string;
  url: string;
  /** A committee of the current National Assembly (#192); past ones are marked in `name` and listed last. */
  current: boolean;
  acts: { slug: string; short: string; title: string; breaks: Finding[]; signals: number }[];
  total: number;
}

const byBroken = (a: Finding, b: Finding) =>
  (a.brokenSince?.date ?? "9999").localeCompare(b.brokenSince?.date ?? "9999") || a.id.localeCompare(b.id);

/** One list per committee, in the registry's order; signals are counted (each range once), not listed. */
export function committeeLists(acts: Pick<Act, "summary" | "findings">[]): CommitteeList[] {
  const lists = Object.entries(COMMITTEES.committees).map(([id, c]) => {
    const mine = actsOfCommittee(id);
    const rows = acts
      .filter((a) => mine.has(a.summary.slug))
      .map((a) => ({
        slug: a.summary.slug,
        short: a.summary.short,
        title: a.summary.title,
        breaks: a.findings.filter((f) => f.tier !== "signal").sort(byBroken),
        signals: signalRanges(a.findings), // each range once
      }))
      .sort((x, y) => y.breaks.length - x.breaks.length || x.short.localeCompare(y.short, "bg"));
    return { id, name: committeeLabel(c), url: c.url, current: c.current, acts: rows, total: rows.reduce((n, r) => n + r.breaks.length, 0) };
  });
  return [...lists.filter((l) => l.current), ...lists.filter((l) => !l.current)];
}

/**
 * The list as Markdown, ready to paste into a letter or a note to a committee. `query` is what the
 * page is filtered by besides the committee, so that the address in the text shows the same list.
 */
export function committeeMarkdown(list: Pick<CommitteeList, "id" | "name" | "acts">, lang: Lang, asOf: string, kind: (k: Finding["kind"]) => string, query = ""): string {
  const L = lang === "bg";
  const url = `${SITE_URL}${localePath(lang, "/komisii")}?komisia=${list.id}${query ? `&${query}` : ""}`;
  const out = [
    `# ${list.name}`,
    "",
    L
      ? `Неработещи препратки в актовете, по които комисията е водеща, към ${formatDate(asOf, lang)}. Източник: ${url}`
      : `Broken references in the acts this committee leads, as of ${formatDate(asOf, lang)}. Source: ${url}`,
  ];
  for (const a of list.acts) {
    if (!a.breaks.length) continue;
    out.push("", `## ${a.title} (${a.short}): ${a.breaks.length}`, "");
    for (const f of a.breaks) {
      const from = f.brokenSince ? sinceWords(f, lang) : "";
      const when = f.brokenSince ? `${from}${f.brokenSince.cause?.dv ? `, ${formatDv(f.brokenSince.cause.dv, lang)}` : ""}` : "";
      out.push(`- ${f.src.label} → ${f.tgt.label}: ${kind(f.kind)} (${TIER_LABEL[f.tier][lang]}${when ? `; ${when}` : ""}) ${SITE_URL}${localePath(lang, `/nahodka/${f.id}`)}`);
    }
  }
  out.push("", L ? "Това е информация, а не правен съвет. „Вероятно“ значи, че двама юристи още не са потвърдили проблема." : "Information, not legal advice. A „probable“ finding has not been confirmed by two lawyers.");
  return out.join("\n");
}

/** Our history of the cited text starts after it had already ended: the date is only „at least since“. */
export const sinceAtLeast = (f: Pick<Finding, "timing">): boolean => f.timing?.case === "before-coverage";

function sinceWords(f: Finding, lang: Lang): string {
  const day = formatDate(f.brokenSince!.date, lang);
  if (lang === "bg") return sinceAtLeast(f) ? `не работи поне от ${day}` : `не работи от ${day}`;
  return sinceAtLeast(f) ? `since ${day} at the latest` : `since ${day}`;
}

/** The problems of a filtered list under their acts: the act with the most first, inside an act the oldest first. */
export function rowsByAct(rows: CommitteeRow[]): { slug: string; short: string; title: string; rows: CommitteeRow[] }[] {
  const acts = new Map<string, { slug: string; short: string; title: string; rows: CommitteeRow[] }>();
  for (const r of rows) {
    const a = acts.get(r.act) ?? { slug: r.act, short: r.short, title: r.title, rows: [] };
    a.rows.push(r);
    acts.set(r.act, a);
  }
  return [...acts.values()].sort((x, y) => y.rows.length - x.rows.length || x.short.localeCompare(y.short, "bg"));
}

/** One row of /komisii: a problem with the committee and act it belongs to. */
export interface CommitteeRow {
  committee: string;
  committeeName: string;
  act: string;
  short: string;
  title: string;
  finding: Finding;
}

/** Every problem in every list, oldest first, as rows to filter and page (docs/DESIGN.md). */
export function committeeRows(lists: CommitteeList[]): CommitteeRow[] {
  return lists
    .flatMap((l) => l.acts.flatMap((a) => a.breaks.map((f) => ({ committee: l.id, committeeName: l.name, act: a.slug, short: a.short, title: a.title, finding: f }))))
    .sort((x, y) => byBroken(x.finding, y.finding));
}

export interface CommitteeRowFilter {
  komisia?: readonly string[];
  akt?: readonly string[];
  tier?: readonly Finding["tier"][];
  defekt?: readonly Finding["kind"][];
  /** The year the reference stopped working, inclusive range. */
  ot?: number;
  do?: number;
}

export type CommitteeFacet = "komisia" | "akt" | "tier" | "defekt" | "godini";

/** OR within a filter, AND across; `except` leaves one out (for its option counts). */
export function filterCommitteeRows(rows: CommitteeRow[], f: CommitteeRowFilter, except?: CommitteeFacet): CommitteeRow[] {
  const year = (r: CommitteeRow) => {
    const y = r.finding.brokenSince?.date.slice(0, 4);
    return y ? Number(y) : undefined;
  };
  return rows.filter(
    (r) =>
      (except === "komisia" || !f.komisia?.length || f.komisia.includes(r.committee)) &&
      (except === "akt" || !f.akt?.length || f.akt.includes(r.act)) &&
      (except === "tier" || !f.tier?.length || f.tier.includes(r.finding.tier)) &&
      (except === "defekt" || !f.defekt?.length || f.defekt.includes(r.finding.kind)) &&
      (except === "godini" || ((f.ot === undefined || (year(r) ?? -1) >= f.ot) && (f.do === undefined || (year(r) ?? 99999) <= f.do))),
  );
}
