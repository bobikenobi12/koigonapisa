// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * What the data can say about an act on a day. Every problem in the export is judged on one day
 * (`asOf`); on an earlier day those problems are only wound back, so one that was already fixed by
 * `asOf` is not among them. Before the first text we hold, and after `asOf`, we know nothing. A day
 * that cannot be judged must never read as a day without problems, so every page, the API and the
 * MCP tools ask here first.
 *
 * Pure. Tested in tests/day-scope.test.ts.
 */

import type { Act } from "@murtvi/schema";

export type DayKnowledge =
  /** The day the problems were judged on. */
  | { kind: "as-of" }
  /** An earlier day we have the text for: today's problems wound back, fixed ones not listed. */
  | { kind: "past" }
  /** After the data's day: later ДВ issues are not in it. `nearest` is the last day known. */
  | { kind: "after-data"; nearest: string }
  /** Before the first text we hold of the act (#110, #138). `nearest` is the first day known. */
  | { kind: "before-coverage"; nearest: string }
  /** Before the act's first provision took effect. `nearest` is that day. */
  | { kind: "before-act"; nearest: string };

/** A day on which nothing can be said about the act's text or problems. */
export type DayGap = Extract<DayKnowledge, { nearest: string }>;

export interface ActDays {
  /** The export's evaluation date. */
  asOf: string;
  /** The first day a seeded act is known (`knownFrom` in lib/data.ts); unset for one rebuilt from ДВ. */
  knownFrom?: string;
  /** The first day any provision of the act has a version ({@link firstDay}). */
  first?: string;
}

export function dayKnowledge(day: string, { asOf, knownFrom, first }: ActDays): DayKnowledge {
  if (day > asOf) return { kind: "after-data", nearest: asOf };
  if (knownFrom && day < knownFrom) return { kind: "before-coverage", nearest: knownFrom };
  if (!knownFrom && first && day < first) return { kind: "before-act", nearest: first };
  return { kind: day === asOf ? "as-of" : "past" };
}

/** The gap a day falls in, or undefined when the day can be judged. */
export function dayGap(day: string, days: ActDays): DayGap | undefined {
  const k = dayKnowledge(day, days);
  return "nearest" in k ? k : undefined;
}

const firsts = new WeakMap<object, string | undefined>();

/** The first day any provision of the act has a version. Kept per parsed act. */
export function firstDay(act: Pick<Act, "units">): string | undefined {
  if (firsts.has(act.units)) return firsts.get(act.units);
  let first: string | undefined;
  for (const u of act.units) for (const v of u.versions) if (!first || v.span.from < first) first = v.span.from;
  firsts.set(act.units, first);
  return first;
}

/** The day a check without a date runs on: today, or the data's day when today is after it. */
export function defaultDay(today: string, asOf: string): string {
  return today > asOf ? asOf : today;
}
