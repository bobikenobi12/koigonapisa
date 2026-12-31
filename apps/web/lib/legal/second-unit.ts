// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Two provisions under one number: two laws each created „ал. 6“ of чл. 21 ЗЕС, and no later one
 * renumbered either. The export keeps the second one's history on the first (`Unit.parallel`,
 * docs/DATA-CONTRACT.md). When an act is read (lib/data.ts):
 *
 * - while both exist, the second is a unit of its own beside the first and its parts, so the text,
 *   search and lists have it as they have any other;
 * - once the first is gone and only the second is left (чл. 6, ал. 3, т. 2 ЗАП), it is the unit under
 *   the number: its versions go on after those of the first ({@link succession}).
 *
 * What tells how a text came to be must not take the second for a change of the first: {@link historiesOf}.
 *
 * Its slug, `chl-21/al-6--2`, is the site's own: no slug of the export has `--`, and the API does not
 * give it out ({@link asExported}, {@link firstSlug}). It is the anchor of the second text on the page
 * of the number ({@link unitHref}). A citation to the number is to the unit without `--2`.
 *
 * A reference whose words are in the second one (`Reference.parallel`) has the slug of the number too:
 * {@link citingUnit} says in which text they are.
 *
 * Pure, and small: the search box has it too.
 */

import type { Act, Unit, Version } from "@murtvi/schema";

const SECOND = "--2";

export const isSecond = (slug: string): boolean => slug.includes(SECOND);
/** The slug the number has in the data: „chl-21/al-6--2“ → „chl-21/al-6“. */
export const firstSlug = (slug: string): string => slug.replaceAll(SECOND, "");

/** The page of a provision; for a second one that of its number, at its text. `query`: „?den=…“. */
export const unitHref = (act: string, slug: string, query = ""): string => `/akt/${act}/${firstSlug(slug)}${query}${isSecond(slug) ? `#${slug}` : ""}`;

/** The issue that made it tells it from the first: „чл. 21, ал. 6 (ДВ, бр. 17 от 2026 г.)“. The space after the comma does not break, so the label still splits into its parts at „, “. */
const ISSUE = / \((ДВ,\u00a0бр\. \d+ от \d+ г\.)\)$/u;
const issueLabel = (u: Unit): string => {
  const dv = u.parallel!.find((v) => v.cause.dv)?.cause.dv;
  return dv ? ` (ДВ,\u00a0бр. ${dv.number} от ${dv.year} г.)` : "";
};
export const withoutIssue = (label: string): string => label.replace(ISSUE, "");
export const issueIn = (label: string): string | undefined => ISSUE.exec(label)?.[1];

// a chapter: the data does not say which articles are in the second one; a cell of a table has one place
const APART = new Set(["part", "division", "chapter", "section", "row", "col"]);
const holds = (u: Unit): boolean => Boolean(u.parallel?.length) && !APART.has(u.path.at(-1)?.t ?? "");

const struck = (v: Version | undefined): boolean => v?.status === "repealed" || v?.status === "voided";
const equal = (a: Version, b: Version): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * The number over time: the first unit's versions, and from the day it is no longer in force those of
 * the second that last longer. They are kept as they are, so they may begin before the first ended:
 * `versionAt` takes the earlier in the list. `beside`: the second while the first is there too.
 */
function succession(u: Unit): { versions: Version[]; beside: Version[] } {
  const parallel = u.parallel!;
  // „repealed“ without an end does not close the number to the second one
  let tail = u.versions.length;
  while (tail > 0 && struck(u.versions[tail - 1])) tail--;
  const own = u.versions.slice(0, tail);
  if (!own.length || own.some((v) => !v.span.to)) return { versions: u.versions, beside: parallel };
  const end = own.map((v) => v.span.to!).sort().at(-1)!;
  const later = parallel.filter((v) => !v.span.to || v.span.to > end);
  if (!later.length) return { versions: u.versions, beside: parallel };
  return {
    versions: [...own, ...later, ...u.versions.slice(tail)],
    beside: parallel.filter((v) => v.span.from < end).map((v) => (!v.span.to || v.span.to > end ? { ...v, span: { ...v.span, to: end } } : v)),
  };
}

/** The versions the export has under the number itself, without the second unit's. */
export const ownVersions = (u: Pick<Unit, "versions" | "parallel">): Version[] => (u.parallel?.length ? u.versions.filter((v) => !u.parallel!.some((p) => equal(p, v))) : u.versions);

/** The units with one history each, whole: what the first was, and what the second. */
export function historiesOf(units: readonly Unit[]): Unit[] {
  const bySlug = new Map(units.map((u) => [u.slug, u]));
  const apart = new Set(units.filter((u) => isSecond(u.slug)).map((u) => firstSlug(u.slug)));
  return units.flatMap((u) => {
    if (isSecond(u.slug)) return [{ ...u, versions: bySlug.get(firstSlug(u.slug))?.parallel ?? u.versions }];
    if (!holds(u)) return [u];
    const own = { ...u, versions: ownVersions(u) };
    return apart.has(u.slug) ? [own] : [own, { ...u, versions: u.parallel! }];
  });
}

/** The act with the second units among its units. */
export function withSecondUnits(act: Act): Act {
  const numbers = new Map(act.units.filter(holds).map((u) => [u.slug, succession(u)]));
  if (!numbers.size) return act;
  // one whose text is not known (§ 19е ПЗР ЗЗО) has nothing to show; an article may have its words in its алинеи
  const worded = [...numbers].filter(([, n]) => n.beside.some((v) => v.text)).map(([slug]) => slug);
  const holders = new Set([...numbers].flatMap(([slug, n]) => (n.beside.length && worded.some((w) => w === slug || w.startsWith(`${slug}/`)) ? [slug] : [])));
  /** The outermost unit above that has a second one: „ал. 1“ of the second чл. 21 is under it. */
  const topOf = (slug: string): string => {
    const steps = slug.split("/");
    for (let n = 1; n < steps.length; n++) if (holders.has(steps.slice(0, n).join("/"))) return steps.slice(0, n).join("/");
    return slug;
  };
  const seconds = new Map<string, Unit[]>();
  for (const u of act.units) {
    if (!holders.has(u.slug)) continue;
    const top = topOf(u.slug);
    const slugOf = (s: string) => (s === top || s.startsWith(`${top}/`) ? `${top}${SECOND}${s.slice(top.length)}` : s);
    const parent = u.slug === top || !u.parent ? u.parent : holders.has(u.parent) ? slugOf(u.parent) : `${top}${SECOND}`;
    const second: Unit = { slug: slugOf(u.slug), path: u.path, label: `${u.label}${issueLabel(u)}`, ...(parent ? { parent } : {}), versions: numbers.get(u.slug)!.beside };
    seconds.set(top, [...(seconds.get(top) ?? []), second]);
  }
  const units: Unit[] = [];
  const begins = (u: Unit) => u.versions[0]?.span.from ?? "";
  /** The unit whose parts are being listed; its second comes after them, or before it when it is the older one. */
  let open: string | undefined;
  const close = () => {
    if (open !== undefined) units.push(...seconds.get(open)!);
    open = undefined;
  };
  for (const u of act.units) {
    if (open !== undefined && !u.slug.startsWith(`${open}/`)) close();
    const second = seconds.get(u.slug);
    const older = Boolean(second) && begins(second![0]!) < begins(u);
    if (older) units.push(...second!);
    units.push(numbers.has(u.slug) ? { ...u, versions: numbers.get(u.slug)!.versions } : u);
    if (second && !older) open = u.slug;
  }
  close();
  return { ...act, units };
}

/** The act as the export has it: the second text only in `parallel`, beside `versions`. */
export const asExported = (act: Act): Act =>
  act.units.some(holds) ? { ...act, units: act.units.filter((u) => !isSecond(u.slug)).map((u) => (holds(u) ? { ...u, versions: ownVersions(u) } : u)) } : act;

/** Whether the second one is the older: it stands before the first then, as in the text of the act. */
export const comesFirst = (second: readonly Unit[], first: Unit): boolean => (second[0]?.versions[0]?.span.from ?? "9") < (first.versions[0]?.span.from ?? "");

/** The second unit under the number of `slug`, with its parts; none when there is no other. */
export function secondUnder(act: Pick<Act, "units">, slug: string): Unit[] {
  const own = `${slug}${SECOND}`;
  return isSecond(slug) ? [] : act.units.filter((u) => u.slug === own || u.slug.startsWith(`${own}/`));
}

/** What is read of a reference here; `parallel` is in the contract from the export that first has it. */
interface Citing {
  src: { slug: string };
  parallel?: boolean | undefined;
}
/** The words of the reference are in the second unit under the number of its `src`. */
export const inSecond = (r: Citing): boolean => r.parallel === true;
const inForce = (u: Unit | undefined, day: string): Version | undefined => u?.versions.find((v) => v.span.from <= day && (!v.span.to || day < v.span.to));

/**
 * The unit of `units` in whose text the words of a reference are on `day`: `start` and `end` are places
 * in it. For words of a second unit that is the one beside the first, or the number itself once only the
 * second is left; none when its text is not among `units` that day.
 */
export function citingUnit(units: readonly Unit[], r: Citing, day: string): Unit | undefined {
  const first = units.find((u) => u.slug === r.src.slug);
  if (!inSecond(r)) return first;
  const beside = units.find((u) => isSecond(u.slug) && firstSlug(u.slug) === r.src.slug);
  if (inForce(beside, day)) return beside;
  const now = inForce(first, day);
  return now && first!.parallel?.some((v) => equal(v, now)) ? first : undefined;
}

/** The slug of {@link citingUnit}; read for thousands of references, so an ordinary one is not looked up. */
export const citingSlug = (units: readonly Unit[], r: Citing, day: string): string | undefined => (inSecond(r) ? citingUnit(units, r, day)?.slug : r.src.slug);

/** The number with the whole history of the text a reference is in. */
export function citingHistory(units: readonly Unit[], r: Citing): Unit | undefined {
  const u = units.find((x) => x.slug === r.src.slug);
  return inSecond(r) && u?.parallel ? { ...u, versions: u.parallel } : u;
}
