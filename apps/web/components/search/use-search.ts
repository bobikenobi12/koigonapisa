// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect, useRef, useState } from "react";
import { reasonOf, type ErrorReason } from "@/components/ui/error-state";
import type { EngineResult } from "@/lib/search-engine";
import type { SearchHit } from "@/lib/search";

/** A hit; `via` is the law's phrase that found it when it does not say what was typed. */
export type Hit = SearchHit & { problems?: number; via?: string };

/** What /api/v1/search?mode=instant answers (lib/search-engine.ts). The last two are not sent by every version. */
export type InstantResult = Omit<EngineResult, "hits"> & { hits: Hit[]; alsoHits?: Hit[]; later?: { act: string; short: string; from: string }[] };

export interface Failure {
  reason: ErrorReason;
  retryAfter?: number;
}

export interface Instant {
  /** The last answer. While the next one is on its way it stays, so that the list does not flicker. */
  result: InstantResult | null;
  /** The answer is for what is in the field now. */
  fresh: boolean;
  /** The request takes long enough to say so. */
  waiting: boolean;
  /** Over five seconds. */
  slow: boolean;
  failure?: Failure;
  retry: () => void;
}

const DEBOUNCE_MS = 120;
const WAITING_MS = 150;
const SLOW_MS = 5_000;
const TIMEOUT_MS = 12_000;
/** Answers of this visit, by query. */
const cache = new Map<string, InstantResult>();
/** After a 429 nobody asks before this moment, whatever is typed. */
let quietUntil = 0;

/** Results as you type: debounced, the request before cancelled, a failure told and tried again. */
export function useInstantSearch(q: string): Instant {
  const key = q.replace(/^\s+/, "").slice(0, 200);
  const asked = Boolean(key.trim());
  const [state, setState] = useState<{ key: string; result: InstantResult | null; failure?: Failure }>({ key: "", result: null });
  const [late, setLate] = useState<{ key: string; step: 1 | 2 } | null>(null);
  const [tries, setTries] = useState(0);
  /** The query that was already tried again without being asked to. */
  const again = useRef("");

  const kept = asked ? cache.get(key) : undefined;
  // an emptied field forgets: its next word does not start with the rows of another
  if (!asked && (state.key || state.result)) setState({ key: "", result: null });
  if (kept && (state.key !== key || state.failure)) setState({ key, result: kept });

  useEffect(() => {
    if (!key.trim() || cache.has(key)) return;
    const ctl = new AbortController();
    let over = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const end = () => {
      over = true;
      timers.forEach(clearTimeout);
    };
    const fail = (e: unknown) => {
      if (over) return;
      end();
      const failure = reasonOf(e);
      if (failure.retryAfter) quietUntil = Date.now() + failure.retryAfter * 1000;
      setState((s) => ({ key, result: s.result, failure }));
    };
    timers.push(
      setTimeout(() => {
        const quiet = Math.ceil((quietUntil - Date.now()) / 1000);
        if (quiet > 0) {
          end();
          setState((s) => ({ key, result: s.result, failure: { reason: "limited", retryAfter: quiet } }));
          return;
        }
        fetch(`/api/v1/search?${new URLSearchParams({ q: key, mode: "instant", group: "article" })}`, { signal: ctl.signal })
          .then(async (r) => {
            if (!r.ok) return fail(r);
            const result = (await r.json()) as InstantResult;
            if (over) return;
            end();
            if (cache.size > 100) cache.delete(cache.keys().next().value!);
            cache.set(key, result);
            setState({ key, result });
          })
          .catch(fail);
      }, DEBOUNCE_MS),
      setTimeout(() => setLate({ key, step: 1 }), DEBOUNCE_MS + WAITING_MS),
      setTimeout(() => setLate({ key, step: 2 }), SLOW_MS),
      setTimeout(() => {
        fail(new DOMException("", "TimeoutError"));
        ctl.abort();
      }, TIMEOUT_MS),
    );
    return () => {
      end();
      ctl.abort();
    };
  }, [key, tries]);

  const failure = asked && state.key === key ? state.failure : undefined;
  const loading = asked && state.key !== key;

  const retry = () => {
    // the rows stay; the question is asked anew
    setState((s) => ({ key: "", result: s.result }));
    setTries((n) => n + 1);
  };

  // Once by itself: when the connection is back, or when the wait after a 429 is over.
  useEffect(() => {
    if (!failure || again.current === key) return;
    const once = () => {
      again.current = key;
      setState((s) => ({ key: "", result: s.result }));
      setTries((n) => n + 1);
    };
    if (failure.reason === "offline") {
      window.addEventListener("online", once);
      return () => window.removeEventListener("online", once);
    }
    if (failure.reason === "limited" && failure.retryAfter) {
      const id = setTimeout(once, failure.retryAfter * 1000 + 250);
      return () => clearTimeout(id);
    }
  }, [failure, key]);

  const step = loading && late?.key === key ? late.step : 0;
  return {
    result: asked ? state.result : null,
    fresh: asked && !loading && !failure,
    waiting: step > 0,
    slow: step > 1,
    ...(failure ? { failure } : {}),
    retry,
  };
}

const RECENT_KEY = "koigonapisa:recent-searches";
const RECENT_MAX = 6;

/** Recent searches, kept in this browser only. */
export function recentSearches(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function rememberSearch(q: string): void {
  const t = q.trim().replace(/\s+/g, " ");
  if (!t) return;
  try {
    const next = [t, ...recentSearches().filter((x) => x.toLocaleLowerCase("bg") !== t.toLocaleLowerCase("bg"))].slice(0, RECENT_MAX);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // storage full or disabled: nothing to remember
  }
}

export function clearRecentSearches(): void {
  try {
    localStorage.removeItem(RECENT_KEY);
  } catch {
    // ignore
  }
}
