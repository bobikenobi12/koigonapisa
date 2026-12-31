// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * What changed in what somebody follows (/sledeni): an act, or one provision with its parts.
 *
 * News comes from the ДВ issue each version names, never from comparing two exports: a new export also
 * corrects our own reading, and that is not news about the law. The pass that builds the site's cache
 * (lib/data.ts) writes for each act a short list without texts, so the page reads a few small files
 * instead of parsing every act somebody follows.
 *
 * Pure. Tested in tests/watch.test.ts. A letter after each issue can be made of {@link newsFor} as it is.
 */

import type { Act, DvIssue, Finding } from "@murtvi/schema";
import { beforeHistory } from "../broken-since";
import type { Skeleton } from "../catalog";
import { byStart, issueKey, stepOf, type ChangeKind } from "./changes";
import { inOrder } from "./doc-order";
import { parsePathSlug, pathLabel, pathSlug, type Seg } from "./path";
import { firstSlug, inSecond } from "./second-unit";
import { sameText } from "./text-table";
import { inSpan } from "./timeline";

export type LineKind = ChangeKind | "renumbered";

/** One provision as one issue left it. */
export interface ChangeLine {
  dv: DvIssue;
  kind: LineKind;
  /** The first day the new text applies. */
  from: string;
  slug: string;
  /** Renumbered: the slug its text had until then. */
  was?: string;
  /** Written, and the day it starts to apply is not known. */
  pending?: true;
}

export interface End {
  act: string;
  slug: string;
  label: string;
}

/** A citation of a repealed or voided provision that an issue took out of the citing text. */
export interface MendLine {
  dv: DvIssue;
  from: string;
  src: End;
  tgt: End;
  /** What the cited provision was. */
  state: "repealed" | "voided";
}

export interface ChangeLog {
  changes: ChangeLine[];
  mended: MendLine[];
}

/** Following began this month: what an older issue renumbered cannot matter to a list. */
const FIRST_FOLLOWED = "2026-12-01";

const yearBefore = (day: string) => `${Number(day.slice(0, 4)) - 1}${day.slice(4).replace(/^-02-29$/, "-02-28")}`;
export const dayBefore = (day: string) => new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);

/** The page shows a year of issues. */
export const newsFrom = yearBefore;
/** The log begins there or at the first follow, whichever is earlier: a provision is followed through every new number. */
export const watchedFrom = (asOf: string) => (yearBefore(asOf) < FIRST_FOLLOWED ? yearBefore(asOf) : FIRST_FOLLOWED);

const within = (slug: string, base: string) => slug === base || slug.startsWith(`${base}/`);
/** Who follows a number follows both texts under it. */
const under = (slug: string, base: string) => within(slug, base) || within(firstSlug(slug), base);

/** What each issue since `since` did to each provision of the act, in the act's own order. */
export function changeLines(act: Pick<Act, "units">, since: string): ChangeLine[] {
  const known = new Set(act.units.map((u) => u.slug));
  const out: ChangeLine[] = [];
  for (const u of inOrder(act)) {
    if (!u.versions.some((v) => v.cause.dv && v.cause.dv.date >= since)) continue;
    const versions = byStart(u);
    const issues = Map.groupBy(
      // the act's own first text is no change to it
      versions.filter((v) => v.cause.dv && v.cause.dv.date >= since && v.cause.type !== "enacted" && v.cause.type !== "seed"),
      (v) => issueKey(v.cause.dv!),
    );
    for (const mine of issues.values()) {
      const step = stepOf(versions, mine);
      if (!step) continue;
      const { version } = step;
      const before = versions.findLast((v) => v.span.from < mine[0]!.span.from && !mine.includes(v));
      const gone = version.status === "repealed" || version.status === "voided";
      if (gone && before?.status === version.status) continue;
      const renumbered = !gone && version.cause.type === "renumbered";
      // the same words again: a heading, or a text we put right
      if (step.kind === "amended" && !renumbered && sameText(step.before, step.after)) continue;
      const was = renumbered && version.cause.from ? pathSlug(version.cause.from as Seg[]) : undefined;
      out.push({
        dv: version.cause.dv!,
        kind: renumbered ? "renumbered" : step.kind,
        from: version.span.from,
        slug: u.slug,
        ...(was && was !== u.slug && known.has(was) ? { was } : {}),
        ...(version.status === "pending" ? { pending: true as const } : {}),
      });
    }
  }
  return out;
}

/** A citation that is no longer in the text, with the issue that took it out. */
export interface EndedRef {
  dv: DvIssue;
  from: string;
  src: End;
  tgt: End;
}

/**
 * The citations an issue since `since` took out of the act's text: rewritten or repealed. Not those that
 * went on in the same words under another number, nor those the citing text still has.
 */
export function endedRefs(act: Pick<Act, "units" | "references">, since: string): EndedRef[] {
  const ended = act.references.filter((r) => r.live.to && r.live.to >= since && r.tgt.slug && !r.kernel?.scope);
  if (!ended.length) return [];
  const units = new Map(act.units.map((u) => [u.slug, u]));
  const moved = new Set<string>();
  for (const u of act.units) for (const v of u.versions) if (v.cause.type === "renumbered" && v.cause.from) moved.add(`${pathSlug(v.cause.from as Seg[])}|${v.span.from}`);
  const key = (r: Act["references"][number]) => `${r.src.slug}|${r.tgt.act}/${r.tgt.slug}`;
  const same = Map.groupBy(act.references, key);
  const out = new Map<string, EndedRef>();
  for (const r of ended) {
    const from = r.live.to!;
    const unit = units.get(r.src.slug);
    const dv = ((inSecond(r) ? unit?.parallel : undefined) ?? unit?.versions)?.find((v) => v.span.from === from)?.cause.dv;
    if (!dv || dv.date < since || moved.has(`${r.src.slug}|${from}`)) continue;
    if (same.get(key(r))!.some((x) => x.live.from <= from && (!x.live.to || from < x.live.to))) continue;
    const end = ({ act, slug, label }: End): End => ({ act, slug, label });
    out.set(`${key(r)}|${from}`, { dv, from, src: end(r.src), tgt: end(r.tgt) });
  }
  return [...out.values()];
}

/**
 * Of the citations that ended, those that led to a provision already repealed or voided the day before:
 * the reader's problem is over. `units` are of the act they cite.
 */
export function mendsOf(ended: EndedRef[], units: Skeleton["units"]): MendLine[] {
  const by = new Map(units.map((u) => [u.slug, u]));
  return ended.flatMap((r) => {
    const state = by.get(r.tgt.slug)?.versions.find((v) => inSpan(v.span, dayBefore(r.from)))?.status;
    return state === "repealed" || state === "voided" ? [{ ...r, state }] : [];
  });
}

// ------------------------------------------------------------------------------------ one list

/** `slug: ""` follows the whole act. `since`: the day of the data when it was followed, which its number is of. */
export interface Follow {
  act: string;
  slug: string;
  since: string;
}

const isMove = (c: ChangeLine, since: string) => c.was !== undefined && c.from > since;

/** The number a provision has after the renumberings of one day. */
function movedTo(slug: string, day: ChangeLine[]): string {
  const to = day.find((c) => c.was === slug);
  if (to) return to.slug;
  const parent = day.filter((c) => slug.startsWith(`${c.was}/`)).sort((a, b) => b.was!.length - a.was!.length)[0];
  return parent ? parent.slug + slug.slice(parent.was!.length) : slug;
}

const byDay = (lines: ChangeLine[]) => [...Map.groupBy(lines, (c) => c.from)].sort(([a], [b]) => a.localeCompare(b));

/** Where a followed provision stands on `day`: under its new number when an issue gave it one. */
export function placeOf(f: Follow, changes: ChangeLine[], day: string): string {
  if (!f.slug) return "";
  return byDay(changes.filter((c) => isMove(c, f.since) && c.from <= day)).reduce((slug, [, lines]) => movedTo(slug, lines), f.slug);
}

/** The changes that concern a followed provision: its own and its parts', else those of what it is a part of. */
function changesOf(f: Follow, changes: ChangeLine[]): ChangeLine[] {
  if (!f.slug) return changes;
  const out: ChangeLine[] = [];
  let slug = f.slug;
  for (const [, lines] of byDay(changes)) {
    const next = movedTo(slug, lines.filter((c) => isMove(c, f.since)));
    const hit = lines.filter((c) => under(c.slug, next) || (next === slug && under(slug, c.slug)));
    const own = hit.filter((c) => under(c.slug, next));
    out.push(...(own.length ? own : hit));
    slug = next;
  }
  return out;
}

/** A provision's label from its slug: „чл. 45, ал. 2“. Not for chapters, which the law counts in words. */
export const slugLabel = (slug: string): string => pathLabel(parsePathSlug(firstSlug(slug)) ?? []) || slug;

export type NewsFinding = Pick<Finding, "id" | "src" | "tgt" | "kind" | "tier" | "brokenSince" | "timing">;

export interface FollowNews<F extends NewsFinding = Finding> {
  follow: Follow;
  /** The number it has now, or soon will. */
  slug: string;
  /** One entry per day on which something of it starts to apply. */
  days: { from: string; lines: ChangeLine[] }[];
  /** References into it, or in its own text, that stopped working with the issue. */
  broke: F[];
  /** Problems of the same two kinds that the issue put an end to. */
  mended: MendLine[];
}

export interface IssueNews<F extends NewsFinding = Finding> {
  dv: DvIssue;
  follows: FollowNews<F>[];
}

/**
 * What the issues since `from` did to what is followed, the newest issue first. A problem is told once in an
 * issue, under the most exact of the followed places it touches. „За проверка“ is no news, nor is a problem older
 * than the text we hold: nobody knows which issue made it.
 */
export function newsFor<F extends NewsFinding>(follows: Follow[], data: { log: (act: string) => ChangeLog; findings: F[]; asOf: string; from: string }): IssueNews<F>[] {
  const issues = new Map<string, IssueNews<F>>();
  const logs = new Map<string, ChangeLog>();
  const logOf = (act: string) => {
    if (!logs.has(act)) logs.set(act, data.log(act));
    return logs.get(act)!;
  };
  const broken = data.findings.filter((f) => {
    const dv = f.brokenSince?.cause?.dv;
    return dv && dv.date >= data.from && f.tier !== "signal" && !beforeHistory(f);
  });
  // a break dated before the issue said to have made it is a mistake of ours, unless the issue wrote back to that day
  const dated = (f: F, lines: ChangeLine[]) => {
    const { date, cause } = f.brokenSince!;
    return date >= cause!.dv!.date || lines.some((c) => c.from === date && issueKey(c.dv) === issueKey(cause!.dv!));
  };
  const told = new Set<string>();
  // a point before its article, the act last
  const exact = follows.map((follow, i) => ({ follow, i })).sort((a, b) => b.follow.slug.split("/").length * Number(Boolean(b.follow.slug)) - a.follow.slug.split("/").length * Number(Boolean(a.follow.slug)) || a.i - b.i);
  const found: { i: number; dv: DvIssue; news: FollowNews<F> }[] = [];
  for (const { follow, i } of exact) {
    const log = logOf(follow.act);
    const slug = placeOf(follow, log.changes, data.asOf);
    const mine = new Map<string, FollowNews<F>>();
    const at = (dv: DvIssue) => {
      let n = mine.get(issueKey(dv));
      if (!n) {
        mine.set(issueKey(dv), (n = { follow, slug, days: [], broke: [], mended: [] }));
        found.push({ i, dv, news: n });
      }
      return n;
    };
    for (const c of changesOf(follow, log.changes)) {
      if (c.dv.date < data.from) continue;
      const n = at(c.dv);
      const day = n.days.find((d) => d.from === c.from);
      if (day) day.lines.push(c);
      else n.days.push({ from: c.from, lines: [c] });
    }
    const here = (e: { act: string; slug: string }) => e.act === follow.act && (!follow.slug || under(e.slug, slug));
    // cited by the number it had when it was followed: the reader of that citation is led to another text
    const misled = (f: F) => slug !== follow.slug && f.kind === "misdirected" && f.tgt.act === follow.act && under(f.tgt.slug, follow.slug);
    const once = (id: string) => !told.has(id) && Boolean(told.add(id));
    for (const f of broken) if ((here(f.tgt) || here(f.src) || misled(f)) && dated(f, log.changes) && once(f.id)) at(f.brokenSince!.cause!.dv!).broke.push(f);
    for (const m of log.mended) if (m.dv.date >= data.from && (here(m.tgt) || here(m.src)) && once(`${m.src.act}/${m.src.slug}|${m.tgt.act}/${m.tgt.slug}|${m.from}`)) at(m.dv).mended.push(m);
  }
  for (const { dv, news } of found.sort((a, b) => a.i - b.i)) {
    const k = issueKey(dv);
    const issue = issues.get(k);
    if (issue) issue.follows.push(news);
    else issues.set(k, { dv, follows: [news] });
  }
  return [...issues.values()].sort((a, b) => b.dv.date.localeCompare(a.dv.date) || b.dv.number - a.dv.number);
}
