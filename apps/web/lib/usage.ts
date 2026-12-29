// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import { store, update, type Store } from "./store";

/**
 * How many requests each account and each API key made, by day (UTC): `usage/<day>.json` in the private
 * store, numbers only. Each server counts in memory and adds its share to the file every few minutes, so
 * a budget per day holds across servers with that delay, and a deploy loses at most the last minutes.
 */
export interface UsageFile {
  v: 1;
  /** `U-…` an account, `key:…` an API key. */
  counts: Record<string, number>;
}
const EVERY = 5 * 60_000;

export function usageCounter(open: () => Store | undefined, now: () => number = () => Date.now(), every = EVERY) {
  let day = "";
  let known: Record<string, number> = {};
  let own: Record<string, number> = {};
  let readAt = -Infinity;
  let busy: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  /** Adds what was counted here to the file and takes over everyone's sum. */
  function flush(): Promise<void> {
    return (busy ??= tell().finally(() => {
      busy = undefined;
    }));
  }
  async function tell(): Promise<void> {
    const s = open();
    const [share, d] = [own, day];
    own = {};
    readAt = now();
    try {
      if (!s || !d) throw new Error("no store");
      const add = (cur: UsageFile | undefined): UsageFile | undefined => {
        if (!Object.keys(share).length) return undefined;
        const counts = { ...cur?.counts };
        for (const [k, n] of Object.entries(share)) counts[k] = (counts[k] ?? 0) + n;
        return { v: 1, counts };
      };
      const file = await update<UsageFile>(s, `usage/${d}.json`, add, "usage");
      if (day === d) known = file?.counts ?? {};
    } catch {
      // not lost: it goes with the next one
      if (day === d) for (const [k, n] of Object.entries(share)) own[k] = (own[k] ?? 0) + n;
    }
  }

  async function turn(): Promise<void> {
    const today = new Date(now()).toISOString().slice(0, 10);
    if (day !== today) {
      if (Object.keys(own).length) await flush();
      if (day !== today) [day, known, own, readAt] = [today, {}, {}, -Infinity];
    }
    // the first request of the day here waits for what the others counted, later ones do not
    if (readAt === -Infinity) await flush();
    else if (now() - readAt > every) void flush();
  }

  return {
    flush,
    /** Counts one request of `who`, unless `max` were already made today. */
    async take(who: string[], max = Infinity): Promise<boolean> {
      await turn();
      const first = who[0]!;
      if ((known[first] ?? 0) + (own[first] ?? 0) >= max) return false;
      for (const w of who) own[w] = (own[w] ?? 0) + 1;
      if (!timer) {
        timer = setTimeout(() => {
          timer = undefined;
          void flush();
        }, every);
        timer.unref?.();
      }
      return true;
    },
  };
}

const shared = globalThis as unknown as { knUsage?: ReturnType<typeof usageCounter> };
export const usage = (shared.knUsage ??= usageCounter(() => store()));
