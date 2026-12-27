// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import type { StoredLawyer, StoredVerdict } from "./lawyer";
import { REGISTRY, VERDICTS } from "./lawyer-data";
import { emptyLive, prune, registryNow, verdictsNow, type LiveFile } from "./lawyer-overlay";
import { store, update } from "./store";

/**
 * The lawyer channel's state at run time: one file in the private store (store.ts), laid over the
 * files of the daily collection (lawyer-overlay.ts has the rules). Without a store nothing is kept
 * here, and approvals and answers show after the next collection, as before.
 */

const KEY = "lawyers/live.json";
/** Another instance's write shows within this; this instance's own at once. */
const CACHE_MS = 10_000;
/** After the store failed, pages do without it for a while instead of waiting on it each time. */
const BACK_OFF_MS = 30_000;

/** On globalThis: the pages and the server actions are separate bundles and would keep a cache each. */
const cache = globalThis as { __knLawyerLive?: { at: number; value: LiveFile } };

/** One object, so that what is worked out from it (lawyer-queue.ts) is worked out once. */
const NOTHING = emptyLive();
const whole = (f: LiveFile | undefined): LiveFile => ({ ...emptyLive(), ...f });

/** Whether an approval or an answer takes effect at once. */
export const liveConfigured = (): boolean => Boolean(store());

/**
 * `fresh`: from the store, now, and throws when it does not answer (before deciding who may act).
 * Otherwise what was read a moment ago will do, and a store that fails leaves the last known state.
 */
export async function readLive({ fresh = false }: { fresh?: boolean } = {}): Promise<LiveFile> {
  const s = store();
  if (!s) return NOTHING;
  const hit = cache.__knLawyerLive;
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  try {
    const value = whole((await s.get<LiveFile>(KEY))?.data);
    cache.__knLawyerLive = { at: Date.now(), value };
    return value;
  } catch (e) {
    if (fresh) throw e;
    const value = hit?.value ?? NOTHING;
    cache.__knLawyerLive = { at: Date.now() + BACK_OFF_MS - CACHE_MS, value };
    return value;
  }
}

/** Changes the file; `change` gives undefined to leave it as it is. The state after it. */
export async function changeLive(change: (live: LiveFile) => LiveFile | undefined, message: string): Promise<LiveFile> {
  const s = store();
  if (!s) return change(emptyLive()) ?? emptyLive();
  const now = Date.now();
  const after = await update<LiveFile>(
    s,
    KEY,
    (cur) => {
      const next = change(whole(cur));
      return next && prune(next, { registry: REGISTRY, verdicts: VERDICTS }, now);
    },
    message,
  );
  const value = whole(after);
  cache.__knLawyerLive = { at: Date.now(), value };
  return value;
}

export const lawyersNow = (live: LiveFile, now = Date.now()): Record<string, StoredLawyer> => registryNow(REGISTRY, live, now);
export const answersNow = (live: LiveFile, now = Date.now()): StoredVerdict[] => verdictsNow(VERDICTS, live, now);
