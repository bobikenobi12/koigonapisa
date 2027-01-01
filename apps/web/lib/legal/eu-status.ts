// SPDX-FileCopyrightText: 2027 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * What the EU snapshot says about a cited EU act on a day (docs/EU.md): in force, not in force
 * since a day, not yet in force, or no data. Only what CELLAR states is said:
 *
 *   - no in-force flag, two flags, two ends of validity, or a flag and an end that disagree → no data;
 *   - „in force“ needs the flag and an end that is open or not before the day;
 *   - the end of validity is the last day in force: „действа до 24.05.2018“, „не действа от 25.05.2018“;
 *   - every entry-into-force day CELLAR gives is returned; it does not say which is application;
 *   - the act is checked, never its article; a repeal named here may be partial.
 *
 * The citation maps to an act by type and number only. When both readings of the numbers exist
 * as acts, none is chosen. Pure: the table is passed in. Tested in tests/eu-status.test.ts.
 */

import type { EuAct, EuMeasure } from "@murtvi/schema";
import type { EuCitation, EuKind } from "./eu-cite";

export type EuLookup = (celex: string) => EuAct | undefined;

export type EuNoData = "no-flag" | "two-flags" | "two-ends" | "no-end" | "no-start" | "disagree";

export interface EuStatus {
  state: "in-force" | "not-in-force" | "not-yet" | "no-data";
  /** Why there is no data. */
  reason?: EuNoData;
  /** Every entry-into-force day CELLAR gives, in order. */
  starts?: string[];
  /** The last day in force, when CELLAR names one. */
  until?: string;
  /** The first day not in force: the day after `until`. */
  since?: string;
  /** The acts that repealed or replaced it, as CELLAR links them. */
  by?: string[];
  /** `two-ends`: every last day CELLAR states, in order; 9999-12-31 is „no end“. None is chosen. */
  ends?: string[];
}

export type EuResolved = { found: true; act: EuAct } | { found: false; why: "not-in-table" | "two-readings" };

/** The act a citation names: by type and number only. A title never decides. */
export function resolveEu(c: Pick<EuCitation, "celex" | "alt">, lookup: EuLookup): EuResolved {
  const main = lookup(c.celex);
  const alt = c.alt ? lookup(c.alt) : undefined;
  if (main && alt) return { found: false, why: "two-readings" };
  const act = main ?? alt;
  return act ? { found: true, act } : { found: false, why: "not-in-table" };
}

export function nextDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const noData = (reason: EuNoData, starts: string[]): EuStatus => ({ state: "no-data", reason, ...(starts.length ? { starts } : {}) });

/**
 * @param day the day asked about
 * @param taken the day of the snapshot: the flag is CELLAR's statement on that day
 */
export function euStatus(act: EuAct, day: string, taken: string): EuStatus {
  const starts = [...(act.entryIntoForce ?? [])].sort();
  const first = starts[0];
  if (act.conflicts?.includes("inForce")) return noData("two-flags", starts);
  if (act.conflicts?.includes("endOfValidity")) return { ...noData("two-ends", starts), ...(act.endsStated?.length ? { ends: [...act.endsStated].sort() } : {}) };
  if (act.inForce === undefined) return noData("no-flag", starts);
  if (first && day < first) return { state: "not-yet", starts };
  const end = act.endOfValidity;
  const by = [...new Set([...(act.repealedBy ?? []), ...(act.replacedBy ?? []), ...(act.implicitlyRepealedBy ?? [])])];
  const withStarts = starts.length ? { starts } : {};
  if (!end && !act.openEnded) return noData("no-end", starts);
  // the flag is of the snapshot's day: it and the end must tell the same story
  const endedByThen = end !== undefined && end < taken;
  if (act.inForce === endedByThen) return noData("disagree", starts);
  if (end && day > end) return { state: "not-in-force", ...withStarts, until: end, since: nextDay(end), ...(by.length ? { by } : {}) };
  // in force on the day only if it had begun by then; for the snapshot's day the flag says so
  if (!first && day < taken) return noData("no-start", starts);
  return { state: "in-force", ...withStarts, ...(end ? { until: end, ...(by.length ? { by } : {}) } : {}) };
}

/** The act on EUR-Lex, in Bulgarian. */
export const eurLexUrl = (celex: string): string => `https://eur-lex.europa.eu/legal-content/BG/TXT/?uri=CELEX:${encodeURIComponent(celex)}`;

/** The snapshot an answer is read from (lib/eu.ts): never the EU's endpoint. */
export interface EuSource {
  takenAt: string;
  attributionBg: string;
  get: EuLookup;
}

/** What is said about one cited EU act on a day (docs/DATA-CONTRACT.md, „EU acts“). */
export interface EuAnswer {
  /** The act as written. */
  label: string;
  kind: EuKind;
  /** `unknown`: the table does not hold it, or both readings of its numbers are acts. */
  state: EuStatus["state"] | "unknown";
  why?: "not-in-table" | "two-readings";
  reason?: EuNoData;
  celex?: string;
  title?: string;
  starts?: string[];
  until?: string;
  since?: string;
  /** With `two-ends`: every last day CELLAR states (9999-12-31: no end). None is chosen. */
  ends?: string[];
  by?: { celex: string; title?: string; href: string }[];
  /** A directive: the measures Bulgaria notified to the Commission, as notified. Not an assessment of transposition. */
  measures?: EuMeasure[];
  /** The act on EUR-Lex. */
  href?: string;
  /** The day of the snapshot. */
  asOf: string;
  /** The credit shown with the answer. */
  source: string;
}

export function euAnswer(c: Pick<EuCitation, "celex" | "alt" | "label" | "kind">, src: EuSource, day: string): EuAnswer {
  const base = { label: c.label, kind: c.kind, asOf: src.takenAt, source: src.attributionBg };
  const r = resolveEu(c, src.get);
  if (!r.found) return { ...base, state: "unknown", why: r.why };
  const { act } = r;
  const { by, ...status } = euStatus(act, day, src.takenAt);
  const titled = (celex: string) => {
    const title = src.get(celex)?.title;
    return { celex, ...(title ? { title } : {}), href: eurLexUrl(celex) };
  };
  return {
    ...base,
    ...status,
    celex: act.celex,
    ...(act.title ? { title: act.title } : {}),
    ...(by ? { by: by.map(titled) } : {}),
    ...(act.kind === "L" && act.measures?.length ? { measures: act.measures } : {}),
    href: eurLexUrl(act.celex),
  };
}
