// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import { getSearchIndex } from "./data";
import type { EngineResult } from "./search-engine";
import { documentInSearch } from "./search-guard";
import { addTo, emptyDay, entryOf, linesOf, maskQuery, type DayLog } from "./search-log-mask";
import { stem } from "./search-text";

/**
 * What people search and do not find, counted without anything about who searched (docs/SEARCH.md,
 * „The log“). Off unless SEARCH_LOG=on.
 *
 * A finished search adds one to a count in memory: no address, no browser, no cookie, no account,
 * no hour. What looks like a document ({@link documentInSearch}) is not even counted. The words are kept only when the search found nothing, or nothing with all of them, and
 * only after {@link maskQuery}; of the others only which article came first. The counts are printed
 * four times a day, at hours that say nothing of the searches, and when the server stops: lines of JSON
 * on the standard output, which the hosting keeps for as long as it is told to and
 * scripts/search-log-report.mjs adds up. Only /tarsene and the
 * API's settled searches call this: never the box while someone types, and never the checks of a
 * decree or a citation, which promise that nothing is kept.
 */

/** 00, 06, 12 and 18 o'clock UTC. */
const EVERY = 6 * 3600_000;

interface State {
  days: Map<string, DayLog>;
  timer?: ReturnType<typeof setTimeout> | undefined;
  stopping?: true;
}

// Pages and route handlers are bundled apart: one state for the process.
const KEY = Symbol.for("koigonapisa.search-log");
const state = (): State => ((globalThis as Record<symbol, unknown>)[KEY] ??= { days: new Map() }) as State;

/**
 * Count a finished search that took `ms`. `known`: whether the acts have a word, so that a name can be
 * told from a term. Never throws and never waits: a search does not depend on it.
 */
export function logSearch(query: string, r: EngineResult, ms: number, known: (word: string) => boolean, now = new Date()): void {
  try {
    if (process.env.SEARCH_LOG !== "on" || !query.trim() || documentInSearch(query)) return;
    const s = state();
    const day = now.toISOString().slice(0, 10);
    let log = s.days.get(day);
    if (!log) s.days.set(day, (log = emptyDay()));
    addTo(log, { ...entryOf(r), ms }, maskQuery(query, known));
    if (!s.timer) {
      s.timer = setTimeout(flushSearchLog, EVERY - (now.getTime() % EVERY));
      s.timer.unref?.();
    }
    if (!s.stopping) {
      s.stopping = true;
      // Next has its own listener, which ends the process: this one only prints, and at once.
      process.once("SIGTERM", flushSearchLog);
    }
  } catch {
    // the log is never a reason for a search to fail
  }
}

/** {@link logSearch} with the words of the site's own index. */
export const logSearched = (q: string, r: EngineResult, ms: number): void => logSearch(q, r, ms, (w) => getSearchIndex().df(stem(w)) > 0);

/** Print what is in memory and forget it. */
export function flushSearchLog(): void {
  const s = state();
  clearTimeout(s.timer);
  s.timer = undefined;
  const days = [...s.days];
  s.days = new Map();
  for (const [day, log] of days) for (const line of linesOf(day, log)) console.log(line);
}

/** For the tests. */
export function resetSearchLog(): void {
  const s = state();
  clearTimeout(s.timer);
  process.off("SIGTERM", flushSearchLog);
  delete (globalThis as Record<symbol, unknown>)[KEY];
}
