// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { store, type Store } from "./store";

/**
 * API keys, given by hand (scripts/api-key.mjs; docs/ACCOUNTS.md „API keys“). A key is
 * `kn_<id>_<secret>`; the private store holds one file with the SHA-256 of each, never the key: the
 * secret is 32 random bytes, so a plain hash is enough. The whole file is read at once and kept for a
 * few minutes, so made-up keys cannot make this server ask the store again and again.
 */
export const KEYS_FILE = "apikeys/keys.json";
const SHAPE = /^kn_([0-9a-f]{10})_[A-Za-z0-9_-]{43}$/;
/** A revoked key stops within this time. */
const FRESH = 5 * 60_000;
/** A key this copy does not know may be new: look again, but no more often than this. */
const RETRY = 60_000;

export interface ApiKey {
  hash: string;
  /** Whom it was given to, for the maintainer; no personal data. */
  label: string;
  created: string;
  /** The last day it works (YYYY-MM-DD). */
  expires?: string;
  /** Requests a minute to each endpoint, instead of the usual for a key. */
  perMinute?: number;
  /** The account it belongs to: it works while that account has access (entitlement.ts). None: it works by itself. */
  account?: string;
  revoked?: string;
}
export interface KeysFile {
  v: 1;
  keys: Record<string, ApiKey>;
}

export type Found = { id: string; perMinute?: number; account?: string } | "unknown" | "unavailable";

export function keyFinder(open: () => Store | undefined, now: () => number = () => Date.now()) {
  let kept: { at: number; keys: KeysFile["keys"] } | undefined;
  let tried = -Infinity;
  let asking: Promise<void> | undefined;
  const refresh = () =>
    (asking ??= (async () => {
      tried = now();
      try {
        const file = await open()?.get<KeysFile>(KEYS_FILE);
        kept = { at: now(), keys: file?.data.keys ?? {} };
      } catch (e) {
        // the copy we have, if any, still answers
        console.warn("api-keys: the store did not answer", e instanceof Error ? e.message : "");
      } finally {
        asking = undefined;
      }
    })());

  return async (token: string): Promise<Found> => {
    const id = SHAPE.exec(token)?.[1];
    if (!id) return "unknown";
    const age = kept ? now() - kept.at : Infinity;
    if ((age > FRESH || !kept || !Object.hasOwn(kept.keys, id)) && (asking || now() - tried >= RETRY)) await refresh();
    if (!kept) return "unavailable";
    const k = Object.hasOwn(kept.keys, id) ? kept.keys[id] : undefined;
    if (!k) return "unknown";
    const [given, right] = [createHash("sha256").update(token).digest(), Buffer.from(k.hash, "hex")];
    if (given.length !== right.length || !timingSafeEqual(given, right)) return "unknown";
    if (k.revoked || (k.expires && k.expires < new Date(now()).toISOString().slice(0, 10))) return "unknown";
    return { id, ...(k.perMinute ? { perMinute: k.perMinute } : {}), ...(k.account ? { account: k.account } : {}) };
  };
}

export const findKey = keyFinder(() => store());
