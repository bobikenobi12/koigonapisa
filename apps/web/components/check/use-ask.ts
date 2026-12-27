// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { reasonOf, type ErrorReason } from "@/components/ui/error-state";

export interface Failure {
  reason: ErrorReason;
  retryAfter?: number;
}

export interface Question {
  url: string;
  init?: RequestInit;
}

interface Asking {
  /** Waiting, and long enough (or asked by a button) for it to be shown. */
  pending: boolean;
  /** Over five seconds. */
  slow: boolean;
  failure?: Failure;
}

const IDLE: Asking = { pending: false, slow: false };
/** Under this a wait is not shown: a mark that flashes while typing says nothing. */
const SHOW_MS = 150;
const SLOW_MS = 5000;
const TIMEOUT_MS = 20_000;

/**
 * One question at a time to our own API, for the checkers. A newer question lets go of the older one.
 * After a 429 it asks again once by itself when the wait is over, and after a lost connection when
 * there is one again. `onAnswer` is not called for a question that was let go of.
 */
export function useAsk<T>(onAnswer: (data: T) => void) {
  const [state, setState] = useState<Asking>(IDLE);
  const current = useRef<AbortController | null>(null);
  const last = useRef<Question | null>(null);
  const answered = useRef(onAnswer);
  /** The question was already asked again by itself. */
  const again = useRef(false);
  useEffect(() => {
    answered.current = onAnswer;
  });

  const send = useCallback(async (q: Question, now: boolean, keepFailure: boolean) => {
    current.current?.abort();
    const ctrl = new AbortController();
    current.current = ctrl;
    last.current = q;
    const mine = () => current.current === ctrl;
    setState((s) => ({ pending: now, slow: false, ...(keepFailure && s.failure ? { failure: s.failure } : {}) }));
    const timers = [
      window.setTimeout(() => mine() && setState((s) => ({ ...s, pending: true })), SHOW_MS),
      window.setTimeout(() => mine() && setState((s) => ({ ...s, slow: true })), SLOW_MS),
      window.setTimeout(() => ctrl.abort(new DOMException("", "TimeoutError")), TIMEOUT_MS),
    ];
    try {
      const res = await fetch(q.url, { ...q.init, signal: ctrl.signal });
      if (!res.ok) throw res;
      const data = (await res.json()) as T;
      if (!mine()) return;
      current.current = null;
      setState(IDLE);
      answered.current(data);
    } catch (e) {
      if (!mine()) return;
      current.current = null;
      setState({ pending: false, slow: false, failure: reasonOf(e) });
    } finally {
      timers.forEach((id) => window.clearTimeout(id));
    }
  }, []);

  /** `now`: asked by a button, so the wait is shown at once. */
  const ask = useCallback(
    (q: Question, now = true) => {
      again.current = false;
      void send(q, now, false);
    },
    [send],
  );
  const retry = useCallback(() => {
    if (last.current) void send(last.current, true, true);
  }, [send]);
  const cancel = useCallback(() => {
    current.current?.abort();
    current.current = null;
    last.current = null;
    setState(IDLE);
  }, []);
  /** A question is on its way, shown or not. */
  const busy = useCallback(() => current.current !== null, []);

  const { failure } = state;
  useEffect(() => {
    if (!failure || again.current) return;
    const once = () => {
      again.current = true;
      retry();
    };
    if (failure.reason === "offline") {
      window.addEventListener("online", once, { once: true });
      return () => window.removeEventListener("online", once);
    }
    if (failure.reason !== "limited") return;
    const id = window.setTimeout(once, (failure.retryAfter ?? 30) * 1000);
    return () => window.clearTimeout(id);
  }, [failure, retry]);

  useEffect(
    () => () => {
      current.current?.abort();
      current.current = null;
    },
    [],
  );

  return { ...state, ask, retry, cancel, busy };
}
