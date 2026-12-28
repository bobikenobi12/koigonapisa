// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { DeclineReason, Route, StoredLawyer, StoredVerdict } from "./lawyer";

/**
 * What has happened in the lawyer channel since the last daily collection (docs/REVIEW-LAWYERS.md
 * §4): lawyers approved, answers filed, requests waiting for a maintainer. The site lays it over the
 * collected files, so an approval or an answer counts at once. Pure; lawyer-live.ts keeps it.
 *
 * The public issues stay the record. Everything here that counts was filed as an issue first, and
 * is believed only for LIVE_TTL: what the collection has not taken from the issues by then (one
 * closed as not planned, say) stops counting here too.
 */

export interface LiveLawyer extends StoredLawyer {
  /** When, in ms, and the public issue that records it. */
  at: number;
  issue: number;
  url: string;
}

export interface LiveVerdict extends StoredVerdict {
  at: number;
  /** The browser's id for the sending: the same one again is the same answer. */
  attempt?: string;
}

/** A КЕП that the register did not confirm. No name, number or email: they are in the team's mail only. */
export interface LiveRequest {
  id: string;
  route: Route;
  holder?: string;
  at: number;
  state: "waiting" | "approved" | "declined";
  reason?: DeclineReason;
}

export interface LiveFile {
  v: 1;
  lawyers: Record<string, LiveLawyer>;
  verdicts: LiveVerdict[];
  /** By the number the lawyer is given (`KN-…`). */
  requests: Record<string, LiveRequest>;
  /** Letters SES has taken, by key (lawyer-mailer.ts): when. */
  mails: Record<string, number>;
  /** Letters being sent, by key: since when. Not sent until they are in `mails`. */
  sending: Record<string, number>;
}

const DAY = 24 * 60 * 60 * 1000;
/** The collection is daily; a week covers it failing for some days. */
export const LIVE_TTL = 7 * DAY;
/** An approval link lives 30 days (lawyer-flow.ts): its request and letters are remembered longer. */
export const REQUEST_TTL = 60 * DAY;

export const emptyLive = (): LiveFile => ({ v: 1, lawyers: {}, verdicts: [], requests: {}, mails: {}, sending: {} });

type Registry = Record<string, StoredLawyer>;

/**
 * The lawyers now. The collected registry wins, a revocation above all; only a maintainer's later
 * approval changes the КЕП holder (a lawyer whose name or personal number changed).
 */
export function registryNow(collected: Registry, live: LiveFile, now: number): Registry {
  const out: Registry = { ...collected };
  for (const [id, l] of Object.entries(live.lawyers)) {
    if (now - l.at >= LIVE_TTL) continue;
    const { at: _at, issue: _issue, url: _url, ...entry } = l;
    void [_at, _issue, _url];
    const known = collected[id];
    if (!known) out[id] = entry;
    else if (!known.revoked && l.by === "maintainer") out[id] = { ...known, ...(l.holder ? { holder: l.holder } : {}), ...(l.name ? { name: l.name } : {}) };
  }
  return out;
}

/** Every answer now, each public issue once, oldest first. */
export function verdictsNow(collected: readonly StoredVerdict[], live: LiveFile, now: number): StoredVerdict[] {
  const have = new Set(collected.map((v) => v.issue));
  return [...collected, ...live.verdicts.filter((v) => !have.has(v.issue) && now - v.at < LIVE_TTL)].sort((a, b) => a.issue - b.issue);
}

/** Drops what the collection has taken over, and what is too old to count. */
export function prune(live: LiveFile, collected: { registry: Registry; verdicts: readonly StoredVerdict[] }, now: number): LiveFile {
  const have = new Set(collected.verdicts.map((v) => v.issue));
  const taken = (id: string, l: LiveLawyer) => {
    const known = collected.registry[id];
    return Boolean(known && (known.revoked || l.by !== "maintainer" || !l.holder || l.holder === known.holder));
  };
  const keep = <T>(o: Record<string, T>, ok: (k: string, v: T) => boolean) => Object.fromEntries(Object.entries(o).filter(([k, v]) => ok(k, v)));
  return {
    v: 1,
    lawyers: keep(live.lawyers, (id, l) => now - l.at < LIVE_TTL && !taken(id, l)),
    verdicts: live.verdicts.filter((v) => now - v.at < LIVE_TTL && !have.has(v.issue)),
    requests: keep(live.requests, (_, r) => now - r.at < REQUEST_TTL),
    mails: keep(live.mails, (_, at) => now - at < REQUEST_TTL),
    sending: keep(live.sending, (_, at) => now - at < DAY),
  };
}

/** The latest request of a КЕП holder that a maintainer has not approved. */
export function requestOf(live: LiveFile, holder: string | undefined): { ref: string; request: LiveRequest } | undefined {
  if (!holder) return undefined;
  const mine = Object.entries(live.requests).filter(([, r]) => r.holder === holder);
  const last = mine.sort(([, a], [, b]) => b.at - a.at)[0];
  return last && last[1].state !== "approved" ? { ref: last[0], request: last[1] } : undefined;
}
