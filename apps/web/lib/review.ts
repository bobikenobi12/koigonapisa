// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * What is left of the open review form (closed 27.12, `/pregled` leads to /za-yuristi): the shape of
 * the opinions it collected, which stay on their problems (opinions.ts), the issue draft the
 * lawyers' channel files, and the rate limiter every form of the site uses.
 */

export const VERDICTS = ["confirm", "dispute", "unclear"] as const;
export type Verdict = (typeof VERDICTS)[number];

/** The reading and the facts, as the form asked them. */
export const ANSWERS = ["yes", "no", "unclear"] as const;
export type Answer = (typeof ANSWERS)[number];

/** The reviewer's profession, as stable keys; the labels live in the messages. */
export const ROLES = ["attorney", "in-house-counsel", "magistrate", "academic", "law-student", "other"] as const;
export type Role = (typeof ROLES)[number];

/** A public GitHub issue to file (review-transport.ts). */
export interface IssueDraft {
  title: string;
  body: string;
  labels: string[];
}

/** Fixed-window per-key limiter, in memory (per server instance). */
export function createRateLimiter(opts: { limit: number; windowMs: number; now?: () => number }) {
  const hits = new Map<string, { count: number; reset: number }>();
  const now = opts.now ?? Date.now;
  return {
    /** Records a hit; returns false when the key is over its limit for the window. */
    check(key: string): boolean {
      const t = now();
      const cur = hits.get(key);
      if (!cur || t >= cur.reset) {
        hits.set(key, { count: 1, reset: t + opts.windowMs });
        if (hits.size > 10_000) for (const [k, v] of hits) if (t >= v.reset) hits.delete(k);
        return true;
      }
      cur.count += 1;
      return cur.count <= opts.limit;
    },
    /** Whether the key has used up its window; records nothing. */
    full(key: string): boolean {
      const cur = hits.get(key);
      return Boolean(cur && now() < cur.reset && cur.count >= opts.limit);
    },
    /** Seconds until the key may try again (Retry-After); at least one. */
    retryAfter(key: string): number {
      const cur = hits.get(key);
      return Math.max(1, Math.ceil(((cur?.reset ?? 0) - now()) / 1000));
    },
  };
}
