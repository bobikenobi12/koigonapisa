// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * What the problem page draws besides the two texts (lib/problem.ts): when each of them was in
 * force, and where this problem stands among the others. Pure, so a test can feed it fixtures.
 */

import type { Finding, Reference, Unit, Version } from "@murtvi/schema";
import { cutText, hasTable } from "./legal/text-table";

export type SpanState = "live" | "cites" | "other" | "dead" | "soon";
export interface StripSpan {
  from: string;
  to?: string;
  state: SpanState;
}

/** Neighbouring stretches of one state are one stretch. */
function joined(spans: StripSpan[]): StripSpan[] {
  const out: StripSpan[] = [];
  for (const s of spans) {
    const last = out.at(-1);
    if (last && last.state === s.state && last.to === s.from) {
      if (s.to) last.to = s.to;
      else delete last.to;
    } else if (!s.to || s.from < s.to) out.push({ ...s });
  }
  return out;
}

const STATE: Record<Version["status"], SpanState> = { live: "live", repealed: "dead", voided: "dead", pending: "soon" };

/** Cut a stretch at a day: the part before keeps its state, the part after gets another. */
function cut(spans: StripSpan[], day: string, before: SpanState, after: SpanState, only: SpanState): StripSpan[] {
  return spans.flatMap((s) => {
    if (s.state !== only) return [s];
    if (s.to && s.to <= day) return [{ ...s, state: before }];
    if (s.from >= day) return [{ ...s, state: after }];
    return [
      { from: s.from, to: day, state: before },
      { ...s, from: day, state: after },
    ];
  });
}

const spansOf = (versions: readonly Version[], asOf: string): StripSpan[] =>
  [...versions]
    .sort((a, b) => a.span.from.localeCompare(b.span.from))
    .filter((v) => v.span.from < asOf)
    .map((v) => ({ from: v.span.from, ...(v.span.to && v.span.to < asOf ? { to: v.span.to } : {}), state: STATE[v.status] }));

export interface ProblemStrip {
  from: string;
  to: string;
  citing: StripSpan[];
  cited: StripSpan[];
  /** The day the reference stopped working, when it is inside the picture. */
  day?: string;
}

/**
 * The two lines of time under the comparison: the citing text and since when it holds the
 * reference, the cited provision and how long it was the one meant. Nothing when either is unknown
 * (no such provision ever, an act we do not hold): one line alone says nothing.
 */
export function problemStrip(
  f: Pick<Finding, "kind" | "asOf" | "brokenSince">,
  ref: Pick<Reference, "live"> | undefined,
  src: Pick<Unit, "versions"> | undefined,
  tgt: Pick<Unit, "versions"> | undefined,
): ProblemStrip | null {
  if (!src?.versions.length || !tgt?.versions.length || f.kind === "ambiguous") return null;
  let citing = spansOf(src.versions, f.asOf);
  let cited = spansOf(tgt.versions, f.asOf);
  if (!citing.length || !cited.length) return null;
  if (ref) citing = cut(citing, ref.live.from, "other", "cites", "live");
  const broken = f.brokenSince?.date;
  // after a renumbering the provision lives on with other words
  if (f.kind === "misdirected" && broken) cited = cut(cited, broken, "live", "other", "live");
  // no version any more is as dead as a repealed one
  const last = cited.at(-1)!;
  if (last.to) cited.push({ from: last.to, state: "dead" });
  citing = joined(citing);
  cited = joined(cited);
  const from = [citing[0]!.from, cited[0]!.from].sort()[0]!;
  if (from >= f.asOf) return null;
  return { from, to: f.asOf, citing, cited, ...(broken && broken >= from && broken <= f.asOf ? { day: broken } : {}) };
}

/** Whole years between two days: „не работи от 7 години“. */
export function yearsBetween(from: string, to: string): number {
  const y = Number(to.slice(0, 4)) - Number(from.slice(0, 4));
  return Math.max(0, to.slice(5) < from.slice(5) ? y - 1 : y);
}

export interface Place {
  n: number;
  of: number;
  prev?: Finding;
  next?: Finding;
}

/**
 * The problems of an act in the order of its text, a range once: where this one stands and which
 * come before and after it. A member of a range stands where its range does.
 */
export function placeInAct(findings: readonly Finding[], units: readonly Pick<Unit, "slug">[], id: string): Place | null {
  const at = new Map(units.map((u, i) => [u.slug, i]));
  const order = (f: Finding) => at.get(f.src.slug) ?? units.length;
  const seen = new Set<string>();
  const rows = [...findings]
    .sort((a, b) => order(a) - order(b) || a.id.localeCompare(b.id, "en", { numeric: true }))
    .filter((f) => !f.range || (!seen.has(f.range) && Boolean(seen.add(f.range))));
  const me = findings.find((f) => f.id === id);
  const i = me ? rows.findIndex((f) => f.id === id || (me.range !== undefined && f.range === me.range)) : -1;
  if (i < 0) return null;
  return { n: i + 1, of: rows.length, ...(i > 0 ? { prev: rows[i - 1]! } : {}), ...(i < rows.length - 1 ? { next: rows[i + 1]! } : {}) };
}

/** The other problems of the same range, and the other problems that lead to the same provision. */
export function relatives(f: Finding, all: readonly Finding[]): { range: Finding[]; sameTarget: Finding[] } {
  const range = f.range ? all.filter((x) => x.id !== f.id && x.act === f.act && x.range === f.range) : [];
  const inRange = new Set(range.map((x) => x.id));
  const sameTarget = all.filter((x) => x.id !== f.id && !inRange.has(x.id) && x.tgt.act === f.tgt.act && x.tgt.slug === f.tgt.slug);
  return { range, sameTarget };
}

/** Cut a long text at a word, for the comparison; null when it fits. */
export function clipped(text: string, max = 300): string | null {
  if (text.length <= max * 1.25) return null;
  if (hasTable(text)) {
    const { text: short } = cutText(text, 0, max);
    return short.length < text.length ? short : null;
  }
  const s = text.slice(0, max);
  return `${s.slice(0, Math.max(s.lastIndexOf(" "), max / 2))}…`;
}
