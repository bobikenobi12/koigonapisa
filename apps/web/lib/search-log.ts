// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import { getSearchIndex } from "./data";
import type { EngineResult } from "./search-engine";
import { documentInSearch } from "./search-guard";
import { addTo, emptyDay, entryOf, maskQuery, merge, type DayLog } from "./search-log-mask";
import { stem } from "./search-text";
import { _dirStore, _githubStore, update, type Store } from "./store";

/**
 * What people search and do not find, counted without anything about who searched (docs/SEARCH.md,
 * „The log“). Off unless SEARCH_LOG=on and a place to keep it is configured: SEARCH_LOG_REPO, a
 * private GitHub repository used for nothing else, with SEARCH_LOG_TOKEN (Contents: read and
 * write), or SEARCH_LOG_DIR for tests and local runs.
 *
 * A finished search adds one to a count in memory: no address, no browser, no cookie, no account,
 * no hour. What looks like a document ({@link documentInSearch}) is not even counted. The words are kept only when the search found nothing, or nothing with all of them, and
 * only after {@link maskQuery}; of the others only which article came first. The counts are added
 * to one file a day (`searchlog/2026-12-27.json`) every quarter of an hour. Only /tarsene and the
 * API's settled searches call this: never the box while someone types, and never the checks of a
 * decree or a citation, which promise that nothing is kept.
 */

const EVERY = 15 * 60_000;

interface State {
  days: Map<string, DayLog>;
  timer?: ReturnType<typeof setTimeout> | undefined;
  flushing?: Promise<void> | undefined;
  store?: Store | undefined;
}

// Pages and route handlers are bundled apart: one state for the process.
const KEY = Symbol.for("koigonapisa.search-log");
const state = (): State => ((globalThis as Record<symbol, unknown>)[KEY] ??= { days: new Map() }) as State;

/** Where the log is kept, or undefined when it is off. Never the accounts repository. */
export function logStore(env: NodeJS.ProcessEnv = process.env): Store | undefined {
  if (env.SEARCH_LOG !== "on") return undefined;
  if (env.SEARCH_LOG_DIR) return _dirStore(env.SEARCH_LOG_DIR);
  const { SEARCH_LOG_REPO: repo, SEARCH_LOG_TOKEN: token } = env;
  if (!repo || !token || !/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.toLowerCase() === env.ACCOUNTS_REPO?.toLowerCase()) return undefined;
  return _githubStore(repo, token);
}

/**
 * Count a finished search. `known`: whether the acts have a word, so that a name can be told from a
 * term. Never throws and never waits: a search does not depend on it.
 */
export function logSearch(query: string, r: EngineResult, known: (word: string) => boolean, now = new Date()): void {
  try {
    if (process.env.SEARCH_LOG !== "on" || !query.trim() || documentInSearch(query)) return;
    const s = state();
    s.store ??= logStore();
    if (!s.store) return;
    const day = now.toISOString().slice(0, 10);
    let log = s.days.get(day);
    if (!log) s.days.set(day, (log = emptyDay()));
    addTo(log, entryOf(r), maskQuery(query, known));
    s.timer ??= later();
  } catch {
    // the log is never a reason for a search to fail
  }
}

/** {@link logSearch} with the words of the site's own index. */
export const logSearched = (q: string, r: EngineResult): void => logSearch(q, r, (w) => getSearchIndex().df(stem(w)) > 0);

function later() {
  const t = setTimeout(() => void flushSearchLog(), EVERY);
  t.unref?.();
  return t;
}

/** Add what is in memory to the days' files. What cannot be written stays in memory for the next time. */
export function flushSearchLog(): Promise<void> {
  const s = state();
  s.flushing ??= (async () => {
    clearTimeout(s.timer);
    s.timer = undefined;
    const days = [...s.days];
    s.days = new Map();
    for (const [day, log] of days) {
      try {
        if (!s.store) return;
        await update<DayLog>(s.store, `searchlog/${day}.json`, (cur) => merge(cur ?? emptyDay(), log), `search log ${day}`);
      } catch (e) {
        console.warn("search log: not written:", e instanceof Error ? e.message : "error");
        const since = s.days.get(day);
        s.days.set(day, since ? merge(log, since) : log);
      }
    }
    // Two days at most wait for a store that does not answer.
    for (const day of [...s.days.keys()].sort().slice(0, -2)) s.days.delete(day);
    if (s.days.size) s.timer ??= later();
  })().finally(() => (s.flushing = undefined));
  return s.flushing;
}

/** For the tests. */
export function resetSearchLog(): void {
  clearTimeout(state().timer);
  delete (globalThis as Record<symbol, unknown>)[KEY];
}
