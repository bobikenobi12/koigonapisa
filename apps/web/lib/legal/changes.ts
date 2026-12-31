// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * „Какво промени бр. N“ (#44): every provision one ДВ issue changed in an act, with the text
 * before and after and a word-level diff. A version belongs to the issue when its cause names
 * that issue; "before" is the version in force just before the first of them.
 */

import type { Act, DvIssue, Unit, Version } from "@murtvi/schema";
import { wordDiff, type DiffRun } from "./diff";
import { inOrder } from "./doc-order";
import { latinLookalikes } from "./homoglyph";
import { historiesOf, withoutIssue } from "./second-unit";
import { plainBars, sameText, versionText } from "./text-table";
import { isIsoDate, versionAt } from "./timeline";

export type ChangeKind = "inserted" | "amended" | "repealed" | "voided" | "other";

export interface UnitChange {
  unit: Pick<Unit, "slug" | "label" | "path">;
  kind: ChangeKind;
  /** First day the new text applies. */
  from: string;
  before?: string;
  after?: string;
  diff: DiffRun[];
  /** The amending provision, e.g. „§ 6 от ЗИД на ЗМед (ДВ, бр. 11 от 2023 г.)“. */
  by?: string;
}

export interface IssueChanges {
  dv: DvIssue;
  change?: string;
  changes: UnitChange[];
}

export const issueKey = (dv: Pick<DvIssue, "year" | "number">) => `${dv.year}-${dv.number}`;

export function parseIssueKey(key: string): { year: number; number: number } | null {
  const m = /^(\d{4})-(\d{1,3})$/.exec(key);
  return m ? { year: Number(m[1]), number: Number(m[2]) } : null;
}

const fromIssue = (v: Version, dv: Pick<DvIssue, "year" | "number">) => v.cause.dv?.year === dv.year && v.cause.dv.number === dv.number;

function kindOf(v: Version, before: Version | undefined): ChangeKind {
  if (v.status === "repealed") return "repealed";
  if (v.status === "voided") return "voided";
  if (!before || before.status === "repealed" || !before.text) return "inserted";
  return v.text !== undefined ? "amended" : "other";
}

/**
 * The act's timeline with each ДВ issue once. An issue that changed the act through several laws
 * (ДВ, бр. 16 от 2026 г. and ЗДвП) has an entry per law; what they did is joined, in order.
 */
export function issuesOf(timeline: Act["timeline"]): Act["timeline"] {
  const byIssue = new Map<string, Act["timeline"][number]>();
  for (const e of timeline) {
    const k = issueKey(e.dv);
    const seen = byIssue.get(k);
    if (!seen) byIssue.set(k, e);
    else if (!seen.change.split("; ").includes(e.change)) byIssue.set(k, { ...seen, change: `${seen.change}; ${e.change}` });
  }
  return [...byIssue.values()];
}

/** What one issue did to one provision, before the words are compared. */
export interface Step {
  kind: ChangeKind;
  version: Version;
  before?: string;
  after?: string;
}

/** `versions` oldest first, `mine` those of the issue. Undefined when the reader would see nothing change. */
export function stepOf(versions: Version[], mine: Version[]): Step | undefined {
  const first = mine[0]!;
  const dv = first.cause.dv!;
  const before = versions.findLast((v) => v.span.from < first.span.from && !fromIssue(v, dv));
  // A change that starts "pending" shows the text that later applies.
  const version = mine.find((x) => x.status !== "pending") ?? first;
  const written = version.status === "live" || version.status === "pending";
  const beforeText = before?.status === "repealed" ? undefined : versionText(before);
  const afterText = written ? versionText(version) : undefined;
  // A heading-only container (an article whose text is in its paragraphs) changes through them.
  if (!beforeText && !afterText && written) return undefined;
  return { kind: kindOf(version, before), version, ...(beforeText ? { before: beforeText } : {}), ...(afterText ? { after: afterText } : {}) };
}

export const byStart = (u: Pick<Unit, "versions">) => [...u.versions].sort((x, y) => x.span.from.localeCompare(y.span.from));

/** What `dv` changed in `act`, in document order; null when the act has no such issue. `compare: false` leaves the word diffs out: comparing hundreds of texts is slow, and a page shows some of them. */
export function changesInIssue(act: Act, dv: { year: number; number: number }, compare = true): IssueChanges | null {
  const entry = issuesOf(act.timeline).find((e) => e.dv.year === dv.year && e.dv.number === dv.number);
  const changes: UnitChange[] = [];
  for (const u of historiesOf(inOrder(act))) {
    const versions = byStart(u);
    const mine = versions.filter((v) => fromIssue(v, dv));
    const step = mine.length ? stepOf(versions, mine) : undefined;
    if (!step) continue;
    const before = display(step.before);
    const after = display(step.after);
    changes.push({
      unit: { slug: u.slug, label: u.label, path: u.path },
      kind: step.kind,
      from: step.version.span.from,
      ...(before ? { before } : {}),
      ...(after ? { after } : {}),
      diff: compare ? wordDiff(plainBars(before ?? ""), plainBars(after ?? "")) : [],
      ...(step.version.cause.by?.label ? { by: step.version.cause.by.label } : {}),
    });
  }
  const issue = entry?.dv ?? findDv(act, dv);
  return issue ? { dv: issue, ...(entry?.change ? { change: entry.change } : {}), changes } : null;
}

export interface IssueStat {
  dv: DvIssue;
  /** Provisions, by what happened to them. */
  kinds: Record<ChangeKind, number>;
  total: number;
  /** The issue the text begins with: the act's first publication, or the official text we start from. */
  start?: "enacted" | "seed";
  /** The laws that changed the act in it: „ЗИД на ЗДвП“. */
  by: string[];
}

const stats = new WeakMap<Act, IssueStat[]>();

/** What each ДВ issue did to the act, oldest first: the counts of {@link changesInIssue} without comparing words. Kept per parsed act. */
export function issueStats(act: Act): IssueStat[] {
  const kept = stats.get(act);
  if (kept) return kept;
  const out = new Map<string, IssueStat>();
  const put = (dv: DvIssue) => {
    let s = out.get(issueKey(dv));
    if (!s) out.set(issueKey(dv), (s = { dv, kinds: { inserted: 0, amended: 0, repealed: 0, voided: 0, other: 0 }, total: 0, by: [] }));
    return s;
  };
  for (const e of act.timeline) {
    const s = put(e.dv);
    const by = amenderOf(e.change);
    if (by && !s.by.includes(by)) s.by.push(by);
  }
  for (const u of historiesOf(inOrder(act))) {
    const versions = byStart(u);
    const issues = new Map<string, Version[]>();
    for (const v of versions) {
      if (!v.cause.dv) continue;
      const k = issueKey(v.cause.dv);
      const mine = issues.get(k);
      if (mine) mine.push(v);
      else issues.set(k, [v]);
    }
    for (const mine of issues.values()) {
      const step = stepOf(versions, mine);
      if (!step) continue;
      const s = put(mine[0]!.cause.dv!);
      s.kinds[step.kind]++;
      s.total++;
      const type = step.version.cause.type;
      if (type === "enacted" || type === "seed") s.start ??= type;
    }
  }
  const list = [...out.values()].sort((a, b) => a.dv.date.localeCompare(b.dv.date) || a.dv.number - b.dv.number);
  stats.set(act, list);
  return list;
}

/** „Изменен с ЗИД на ЗНИ: 3 приложени промени“ → „ЗИД на ЗНИ“. The rest of the pipeline's line is not for readers. */
export const amenderOf = (change: string): string | undefined => /^Измен\S* с (.+?)(?:: \d.*)?$/u.exec(change.trim())?.[1];

/** „§ 6 от ЗИД на ЗМед (ДВ, бр. 11 от 2023 г.)“ → „§ 6 от ЗИД на ЗМед“: the issue already stands beside it. */
export const bareAmender = (label: string): string => label.replace(/\s*\(ДВ,[^)]*\)\s*$/u, "");

function findDv(act: Act, dv: { year: number; number: number }): DvIssue | undefined {
  for (const u of act.units) for (const v of u.versions) if (v.cause.dv && fromIssue(v, dv)) return v.cause.dv;
  return undefined;
}

/** The article a changed provision is in: „чл. 5, ал. 2“ → „чл. 5“, „§ 1, т. 3 от ДР“ → „§ 1 от ДР“. */
export function articleOf(unit: Pick<Unit, "label">): string {
  const [first, ...rest] = unit.label.split(", ");
  const zone = rest.length ? / от (?:ДР|ПР|ЗР|ПЗР|ПДР|ДЗР)$/u.exec(withoutIssue(unit.label))?.[0] : undefined;
  return `${first}${zone ?? ""}`;
}

/** The slug of that article: the anchor its first change answers to. */
export function articleSlug(unit: Pick<Unit, "slug" | "path">): string {
  const at = unit.path.findLastIndex((s) => s.t === "art" || s.t === "sec" || s.t === "annex");
  return at < 0 ? unit.slug : unit.slug.split("/").slice(0, unit.slug.split("/").length - (unit.path.length - 1 - at)).join("/");
}

/** A changed provision with those under it that were written, or struck out, together with it. */
export type Gathered<C> = C & { /** The change is to the whole of an article that has no words of its own. */ whole?: Pick<Unit, "slug" | "label" | "path">; under: C[] };

/**
 * A new article reads as one text, not as eighteen: what is new under a new provision is gathered
 * with it, and what is repealed under a repealed one. `isNew` says whether the article itself is.
 */
export function gather<C extends { unit: Pick<Unit, "slug" | "label" | "path">; kind: ChangeKind; by?: unknown; from?: string }>(act: Act, changes: C[], isNew: (article: Unit, c: C) => boolean): Gathered<C>[] {
  const units = new Map(act.units.map((u) => [u.slug, u]));
  const out: Gathered<C>[] = [];
  for (const c of changes) {
    const last = out.at(-1);
    const head = (last?.whole ?? last?.unit)?.slug;
    if (last && (c.kind === "inserted" || c.kind === "repealed") && c.kind === last.kind && c.unit.slug.startsWith(`${head}/`) && c.from === last.from && JSON.stringify(c.by) === JSON.stringify(last.by)) {
      last.under.push(c);
      continue;
    }
    const root = c.kind === "inserted" ? units.get(articleSlug(c.unit)) : undefined;
    out.push({ ...c, ...(root && root.slug !== c.unit.slug && isNew(root, c) ? { whole: { slug: root.slug, label: root.label, path: root.path } } : {}), under: [] });
  }
  return out;
}

export interface RangeChange extends Omit<UnitChange, "by" | "from"> {
  /** The ДВ issues whose versions took effect in (from, to], oldest first. */
  by: DvIssue[];
}

/** The text a version gives the reader on its day: nothing once repealed or voided. */
const shown = (v: Version | undefined) => display(v && (v.status === "live" || v.status === "pending") ? versionText(v) : undefined);

/** Latin words un-mixed for display (#117). */
function display(t: string | undefined): string | undefined {
  return t === undefined ? t : latinLookalikes(t);
}

/**
 * Every provision whose text or status differs between two days (#44), with a word-level diff of
 * the text on `from` against the text on `to` and the ДВ issues that changed it in between.
 */
export function changesBetween(act: Act, from: string, to: string, compare = true): RangeChange[] {
  const out: RangeChange[] = [];
  for (const u of inOrder(act)) {
    const a = versionAt(u, from);
    const b = versionAt(u, to);
    if (a === b) continue;
    const before = shown(a);
    const after = shown(b);
    const same = sameText(before, after);
    if (same && (a?.status ?? "none") === (b?.status ?? "none")) continue;
    if (!before && !after && (!b || b.status === "live" || b.status === "pending")) continue;
    const kind: ChangeKind = !after ? (b?.status === "voided" ? "voided" : b?.status === "repealed" ? "repealed" : "other") : !before ? "inserted" : same ? "other" : "amended";
    const seen = new Set<string>();
    const by: DvIssue[] = [];
    for (const v of [...u.versions].sort((x, y) => x.span.from.localeCompare(y.span.from))) {
      if (v.span.from <= from || v.span.from > to || !v.cause.dv) continue;
      const k = issueKey(v.cause.dv);
      if (!seen.has(k)) {
        seen.add(k);
        by.push(v.cause.dv);
      }
    }
    out.push({
      unit: { slug: u.slug, label: u.label, path: u.path },
      kind,
      ...(before ? { before } : {}),
      ...(after ? { after } : {}),
      diff: compare ? wordDiff(plainBars(before ?? ""), plainBars(after ?? "")) : [],
      by,
    });
  }
  return out;
}

/** Those of `changes` in one provision and its parts. */
export const changesUnder = <C extends { unit: Pick<Unit, "slug"> }>(changes: C[], slug: string): C[] =>
  changes.filter((c) => c.unit.slug === slug || c.unit.slug.startsWith(`${slug}/`));

/**
 * The two days to compare, oldest first; defaults to the year before the data's date. Both are
 * kept within the days we know the act on (`knownFrom` to `asOf`): outside them every provision
 * would read as new, or as unchanged.
 */
export function rangeOf(ot: string | undefined, to: string | undefined, asOf: string, knownFrom?: string): [string, string] {
  const known = (d: string) => (d > asOf ? asOf : knownFrom && d < knownFrom ? knownFrom : d);
  const end = isIsoDate(to) ? known(to) : asOf;
  // 29 February has no day a year before; take the 28th.
  const yearBefore = `${Number(end.slice(0, 4)) - 1}${end.slice(4).replace(/^-02-29$/, "-02-28")}`;
  const start = known(isIsoDate(ot) ? ot : yearBefore);
  return start <= end ? [start, end] : [end, start];
}
