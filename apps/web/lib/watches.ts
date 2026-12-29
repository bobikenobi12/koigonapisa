// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import { accountSession, current, currentAccount, watchKey } from "./accounts";
import { getActLight, getChangeLog, getIndex, getSkeleton } from "./data";
import { parsePathSlug } from "./legal/path";
import { placeOf, type ChangeLog, type Follow } from "./legal/watch";
import { isDivision } from "./provision-text";
import { store, update } from "./store";
import { watchAccess } from "./watch-access";

/**
 * What an account follows (docs/ACCOUNTS.md „Followed acts and provisions“): `watches/<account id>.json` in
 * the private store, a file of its own, so that following never races with a passkey's counter. It names
 * places in the law and the day each was followed; the news are computed when the page is opened.
 * It shows what a lawyer is working on: never in a log, a commit message or an analytics event.
 */
interface Watches {
  v: 1;
  id: string;
  items: Follow[];
}

export type Watcher = { ok: true; id: string; limit: number } | { ok: false; reason: "signed-out" | "no-access" };

/** Who asks, checked against the store now. Throws when the store does not answer. */
export async function watcher(): Promise<Watcher> {
  const session = await accountSession();
  const account = session?.a ? await currentAccount() : undefined;
  // a session from before a passkey was removed reads nobody's list
  if (!session || !account || !current(session, account)) return { ok: false, reason: "signed-out" };
  const { access, limit } = await watchAccess(account.id);
  return access ? { ok: true, id: account.id, limit } : { ok: false, reason: "no-access" };
}

export async function followsOf(id: string): Promise<Follow[]> {
  return (await store()!.get<Watches>(watchKey(id)))?.data.items ?? [];
}

/** Reads each act's log once, however many of its provisions are followed. */
export function changeLogs(): (act: string) => ChangeLog {
  const read = new Map<string, ChangeLog>();
  return (act) => {
    if (!read.has(act)) read.set(act, getChangeLog(act));
    return read.get(act)!;
  };
}

/** The followed places by the numbers they have now: what a page compares itself with. */
export async function followedNow(id: string): Promise<{ act: string; slug: string }[]> {
  const log = changeLogs();
  return (await followsOf(id)).map((f) => ({ act: f.act, slug: nowAt(f, log) }));
}

const nowAt = (f: Follow, log: (act: string) => ChangeLog) => (f.slug ? placeOf(f, log(f.act).changes, getIndex().asOf) : "");

/** An act, or a provision that has words: a chapter is followed through its act. */
function exists(act: string, slug: string): boolean {
  if (!getActLight(act)) return false;
  if (!slug) return true;
  const path = parsePathSlug(slug);
  return path !== null && !isDivision({ path }) && getSkeleton(act)!.units.some((u) => u.slug === slug);
}

export type FollowResult = { ok: true } | { ok: false; reason: "unknown" | "limit" };

export async function follow(who: { id: string; limit: number }, act: string, slug: string): Promise<FollowResult> {
  if (!exists(act, slug)) return { ok: false, reason: "unknown" };
  const log = changeLogs();
  let full = false;
  await update<Watches>(
    store()!,
    watchKey(who.id),
    (cur) => {
      // decided on the version being replaced: two tabs can't pass the limit together
      const items = cur?.items ?? [];
      full = false;
      if (items.some((f) => f.act === act && nowAt(f, log) === slug)) return undefined;
      if (items.length >= who.limit) return (full = true), undefined;
      return { v: 1, id: who.id, ...cur, items: [...items, { act, slug, since: getIndex().asOf }] };
    },
    "watches: changed",
  );
  return full ? { ok: false, reason: "limit" } : { ok: true };
}

/** Under the number it has now, or the one it was followed by. */
export async function unfollow(id: string, act: string, slug: string): Promise<void> {
  const log = changeLogs();
  await update<Watches>(
    store()!,
    watchKey(id),
    (cur) => {
      const items = cur?.items ?? [];
      const now = items.filter((f) => f.act === act && nowAt(f, log) === slug);
      const gone = now.length ? now : items.filter((f) => f.act === act && f.slug === slug);
      return cur && gone.length ? { ...cur, items: items.filter((f) => !gone.includes(f)) } : undefined;
    },
    "watches: changed",
  );
}
