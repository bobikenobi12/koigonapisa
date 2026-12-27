// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * One request from a form to our own API, with every way it can go wrong told apart. A body that is
 * JSON comes back whatever the status code: our routes explain themselves in it.
 */

/**
 * `offline`: nothing was sent. `network`, `timeout`, `server`: it may have arrived; the reply is
 * lost or unreadable, so never say that it did not happen.
 */
export type CallFailure = "offline" | "network" | "timeout" | "server" | "rate-limited";

export type Call<T> = { ok: true; status: number; data: T; retryAfter?: number } | { ok: false; reason: CallFailure; retryAfter?: number };

export interface CallOptions {
  timeoutMs?: number;
  fetcher?: typeof fetch;
  online?: () => boolean;
}

export const isOnline = () => typeof navigator === "undefined" || navigator.onLine !== false;

/** Retry-After in seconds, when the answer has a usable one. */
function retryAfterOf(res: Response): number | undefined {
  const n = Number(res.headers.get("retry-after") ?? NaN);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

export async function call<T>(url: string, init: RequestInit = {}, { timeoutMs = 15_000, fetcher = fetch, online = isOnline }: CallOptions = {}): Promise<Call<T>> {
  if (!online()) return { ok: false, reason: "offline" };
  try {
    const res = await fetcher(url, { credentials: "same-origin", ...init, signal: AbortSignal.timeout(timeoutMs) });
    const retryAfter = retryAfterOf(res);
    let data: T;
    try {
      data = (await res.json()) as T;
    } catch (e) {
      if ((e as Error).name === "TimeoutError") throw e;
      // a proxy's own page, not ours
      return { ok: false, reason: res.status === 429 ? "rate-limited" : "server", ...(retryAfter ? { retryAfter } : {}) };
    }
    return { ok: true, status: res.status, data, ...(retryAfter ? { retryAfter } : {}) };
  } catch (e) {
    const name = (e as Error).name;
    return { ok: false, reason: name === "TimeoutError" || name === "AbortError" ? "timeout" : "network" };
  }
}

/** A server action has no signal to abort: after `timeoutMs` we stop waiting for it. */
export async function callAction<T>(run: () => Promise<T>, { timeoutMs = 45_000, online = isOnline }: Omit<CallOptions, "fetcher"> = {}): Promise<Call<T>> {
  if (!online()) return { ok: false, reason: "offline" };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<"late">((done) => (timer = setTimeout(() => done("late"), timeoutMs)));
    const data = await Promise.race([run(), late]);
    return data === "late" ? { ok: false, reason: "timeout" } : { ok: true, status: 200, data: data as T };
  } catch {
    return { ok: false, reason: "network" };
  } finally {
    clearTimeout(timer);
  }
}

/** Whole minutes to wait, for the message; `fallback` when the server did not say. */
export const waitMinutes = (seconds: number | undefined, fallback: number) => (seconds ? Math.max(1, Math.ceil(seconds / 60)) : fallback);
