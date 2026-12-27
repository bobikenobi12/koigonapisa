// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { createHash } from "node:crypto";

/**
 * Doing a thing once although it is asked for twice: a double click, or a retry after the answer
 * to the first request was lost. The same content under the same key gives the first result; other
 * content replaces it; a failure is forgotten, so the retry does the work. In memory, per server
 * instance, for an hour: across instances a repeat is harmless (the daily collection counts each
 * lawyer's latest answer once, docs/REVIEW-LAWYERS.md §3).
 */
export class Once {
  private done = new Map<string, { hash: string; result: Promise<unknown>; at: number }>();
  private ttl: number;
  private now: () => number;

  constructor(ttl = 60 * 60 * 1000, now: () => number = Date.now) {
    this.ttl = ttl;
    this.now = now;
  }

  /** Without a key there is nothing to tell a repeat by: `fn` just runs. */
  run<T>(key: string | undefined, content: unknown, fn: () => Promise<T>): Promise<T> {
    if (!key) return fn();
    const t = this.now();
    for (const [k, v] of this.done) if (t - v.at >= this.ttl) this.done.delete(k);
    const hash = createHash("sha256").update(JSON.stringify(content) ?? "").digest("hex");
    const seen = this.done.get(key);
    if (seen?.hash === hash) return seen.result as Promise<T>;
    const result = fn();
    const entry = { hash, result, at: t };
    this.done.set(key, entry);
    result.catch(() => {
      if (this.done.get(key) === entry) this.done.delete(key);
    });
    return result;
  }
}
