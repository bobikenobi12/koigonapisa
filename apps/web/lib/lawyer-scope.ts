// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { LawyerQueueItem, StoredVerdict } from "./lawyer";
import { many, queryString, type RawQuery } from "./list-query";
import { AREAS, type Area } from "./practice-areas";

/**
 * What a lawyer chose to check, in the URL: `?akt=zdvp` (one act or several), `?oblast=trud` (areas
 * of law). It goes with every link from problem to problem. Pure (lawyer-queue.ts feeds it).
 */
export interface Scope {
  akt: string[];
  oblast: Area[];
}

export const scopeOf = (raw: RawQuery): Scope => ({ akt: many(raw.akt, (s) => /^[a-z0-9-]{1,60}$/.test(s)), oblast: many(raw.oblast, AREAS) });

export const scopeQuery = (s: Scope): Record<string, string[]> => ({ akt: s.akt, oblast: s.oblast });

/** A problem's page, keeping the choice. */
export function problemHref(finding: string, scope: Scope): string {
  const q = queryString(scopeQuery(scope));
  return `/za-yuristi/proverka/${finding}${q ? `?${q}` : ""}`;
}

export const inScope = (act: string, s: Scope, areaOf: (act: string) => Area): boolean =>
  (!s.akt.length && !s.oblast.length) || s.akt.includes(act) || s.oblast.includes(areaOf(act));

export interface Work {
  /** Problems of the choice that this lawyer has not answered, in the queue's order. */
  left: LawyerQueueItem[];
  /** All problems of the choice that wait for lawyers, answered by this one or not. */
  items: LawyerQueueItem[];
  /** How many of the choice this lawyer has answered. */
  done: number;
  total: number;
}

/**
 * Answered problems are skipped, and still count: „3 от 12“ does not start over when a second
 * confirmation takes one of them out of the queue.
 */
export function workOf(queue: readonly LawyerQueueItem[], mine: ReadonlyMap<string, StoredVerdict>, scope: Scope, areaOf: (act: string) => Area): Work {
  const items = queue.filter((q) => inScope(q.finding.act, scope, areaOf));
  const left = items.filter((q) => !mine.has(q.finding.id));
  const waiting = new Set(items.map((q) => q.finding.id));
  const settled = [...mine.keys()].filter((id) => !waiting.has(id) && inScope(id.split("--")[0]!, scope, areaOf)).length;
  const done = items.length - left.length + settled;
  return { left, items, done, total: left.length + done };
}

/** The next problems after `current`: the unanswered ones below it, then from the top. */
export function upcoming(left: readonly LawyerQueueItem[], items: readonly LawyerQueueItem[], current: string, max: number): string[] {
  const at = items.findIndex((q) => q.finding.id === current);
  const after = new Set(items.slice(at + 1).map((q) => q.finding.id));
  const ids = left.map((q) => q.finding.id).filter((id) => id !== current);
  return [...ids.filter((id) => after.has(id)), ...ids.filter((id) => !after.has(id))].slice(0, max);
}

export interface ScopeOptions {
  areas: { id: Area; left: number }[];
  acts: { slug: string; left: number }[];
}

/** What there is to choose, with how many problems each has left for this lawyer; most first. */
export function scopeOptions(queue: readonly LawyerQueueItem[], mine: ReadonlyMap<string, StoredVerdict>, areaOf: (act: string) => Area): ScopeOptions {
  const acts = new Map<string, number>();
  const areas = new Map<Area, number>();
  for (const { finding: f } of queue) {
    if (mine.has(f.id)) continue;
    acts.set(f.act, (acts.get(f.act) ?? 0) + 1);
    areas.set(areaOf(f.act), (areas.get(areaOf(f.act)) ?? 0) + 1);
  }
  return {
    areas: AREAS.flatMap((id) => (areas.has(id) ? [{ id, left: areas.get(id)! }] : [])),
    acts: [...acts].map(([slug, left]) => ({ slug, left })).sort((a, b) => b.left - a.left || a.slug.localeCompare(b.slug)),
  };
}
