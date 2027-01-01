// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * How a provision changed: one entry per day and issue of ДВ, with what it did to the provision and
 * its parts, in the act's own order. A version that only waits for its day („pending“) is not a
 * change of its own: the text changes when it takes effect.
 *
 * Pure. Tested in tests/provision-history.test.ts.
 */

import type { Cause, Unit } from "@murtvi/schema";
import { issueKey, type ChangeKind } from "./legal/changes";
import type { DiffRun } from "./legal/diff";
import { textDiff, type DiffBlock } from "./legal/text-diff";
import { sameText } from "./legal/text-table";
import { historiesOf, isSecond } from "./legal/second-unit";
import { versionAt } from "./legal/timeline";
import { wordsOf } from "./provision-text";

export interface PartChange {
  slug: string;
  label: string;
  kind: ChangeKind | "renumbered";
  before?: string;
  after?: string;
}

export interface HistoryEvent {
  /** The day the change took (or takes) effect. */
  day: string;
  cause: Cause;
  /** The provision came into being with it: the whole text, nothing before. */
  first: boolean;
  /** What changed, in the order of the text. */
  parts: PartChange[];
}

const keyOf = (day: string, c: Cause) => `${day}|${c.dv ? issueKey(c.dv) : c.type}`;

/** Oldest first. `units`: the provision and its parts (lib/view.ts unitsUnder). */
export function historyOf(units: readonly Unit[]): HistoryEvent[] {
  const events = new Map<string, HistoryEvent>();
  const first = units.flatMap((u) => u.versions.filter((v) => v.status !== "pending").map((v) => v.span.from)).sort()[0];
  for (const u of historiesOf(units)) {
    const versions = [...u.versions].sort((a, b) => a.span.from.localeCompare(b.span.from));
    let prev: (typeof versions)[number] | undefined;
    versions.forEach((v, i) => {
      // still waiting on the last day we know: its text will apply, but we do not know from when
      if (v.status === "pending" && i < versions.length - 1) return;
      const before = wordsOf(prev);
      const after = wordsOf(v);
      const was = prev;
      prev = v;
      // an article made of алинеи has no words of its own: its parts tell the change
      if (!before && !after && (!was || was.status === v.status)) return;
      const same = sameText(before, after);
      if (same && was?.status === v.status && v.cause.type !== "renumbered") return;
      const kind: PartChange["kind"] =
        v.status === "repealed" ? "repealed" : v.status === "voided" ? "voided" : same ? "renumbered" : !before ? "inserted" : after ? "amended" : "other";
      const k = keyOf(v.span.from, v.cause);
      const e = events.get(k) ?? { day: v.span.from, cause: v.cause, first: v.span.from === first, parts: [] };
      // the first text names no parts, so a ruling behind only some of them is not said of the whole (rulingsLeft)
      if (e.first && e.cause.ruling && e.cause.ruling !== v.cause.ruling) {
        const { ruling: _ruling, ...cause } = e.cause;
        e.cause = cause;
      }
      e.parts.push({ slug: u.slug, label: u.label, kind, ...(before ? { before } : {}), ...(after ? { after } : {}) });
      events.set(k, e);
    });
  }
  return [...events.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/** Without a day: a text that starts with our first copy may have been struck years before it. */
export interface Ruling {
  cause: Cause & { ruling: string };
  /** The parts whose text it is behind; empty when it is the provision itself. */
  labels: string[];
}

/** The rulings behind the versions of the day that no entry of the history says: of a text with one version, or of a part. */
export function rulingsLeft(units: readonly Unit[], events: readonly HistoryEvent[], day: string): Ruling[] {
  const left = new Map<string, Ruling>();
  for (const u of units) {
    const v = versionAt(u, day);
    const ruling = v?.cause.ruling;
    if (!v || !ruling || events.some((e) => e.cause.ruling === ruling)) continue;
    const r = left.get(ruling);
    if (!r) left.set(ruling, { cause: { ...v.cause, ruling }, labels: u === units[0] ? [] : [u.label] });
    else if (r.labels.length) r.labels.push(u.label);
  }
  return [...left.values()];
}

/**
 * Where the axis of a provision's own time begins: the year of its first text, so that the years
 * before it do not take the picture. Never shorter than three years, never after the day shown.
 */
export function axisStart(first: string, day: string, asOf: string): string {
  const year = (d: string) => Number(d.slice(0, 4));
  return `${Math.min(year(first), year(day), year(asOf) - 3)}-01-01`;
}

export interface ComparedPart {
  slug: string;
  label: string;
  /** The difference of a text without tables. */
  runs?: DiffRun[];
  /** With a table in either text: the words and the tables in order. */
  blocks?: DiffBlock[];
}

const compared = (blocks: DiffBlock[]): Pick<ComparedPart, "runs" | "blocks"> => (blocks.length === 1 && "runs" in blocks[0]! ? { runs: blocks[0].runs } : { blocks });

/** The provision on two days, part by part; the parts that read the same are only named. */
export function compareOn(units: readonly Unit[], from: string, to: string): { changed: ComparedPart[]; same: string[] } {
  const changed: ComparedPart[] = [];
  const same: string[] = [];
  for (const u of units) {
    const a = wordsOf(versionAt(u, from));
    const b = wordsOf(versionAt(u, to));
    if (sameText(a, b)) {
      if (a) same.push(u.label);
    } else changed.push({ slug: u.slug, label: u.label, ...compared(textDiff(a ?? "", b ?? "")) });
  }
  return { changed, same };
}

/** The provisions before and after this one in the text, of its own kind, that exist on the day. */
export function neighbours(all: readonly Unit[], unit: Unit, day: string): { prev?: Unit; next?: Unit } {
  const seg = unit.path.at(-1);
  if (!seg) return {};
  const wide = seg.t === "art" || seg.t === "annex";
  const row = all.filter((u) => {
    const s = u.path.at(-1);
    // the second text under a number is on the page of the first
    if (s?.t !== seg.t || isSecond(u.slug)) return false;
    if (!wide && (seg.t === "sec" ? s.zone !== seg.zone || u.path.length !== unit.path.length : u.parent !== unit.parent)) return false;
    return u === unit || versionAt(u, day) !== undefined;
  });
  const at = row.indexOf(unit);
  return { ...(at > 0 ? { prev: row[at - 1]! } : {}), ...(at >= 0 && at < row.length - 1 ? { next: row[at + 1]! } : {}) };
}
