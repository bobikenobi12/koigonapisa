// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import { accountKey, isAccountId } from "./account-id";
import type { Account } from "./accounts";
import { accessOn, DEFAULT_PLAN, limitsOf, type PlanLimits } from "./plans";
import { store, type Store } from "./store";

/**
 * Who may use the paid features (docs/ACCESS.md): the Word add-in, the browser extension, the Google
 * Docs add-on, API keys, /mcp and watchlists. One record on the account says so, and `entitlement()` is
 * the one place that reads it. Invite codes (invites.ts), scripts/access.mjs and a subscription
 * (billing.ts) write it.
 */
export interface AccessRecord {
  on: boolean;
  plan: string;
  /** Instead of the plan's own. */
  limits?: Partial<PlanLimits>;
  granted_at: string;
  /** The invite code's id, the subscription's, or `script`. */
  source: string;
  revoked_at?: string;
  /** The end of what a subscription has paid for (plans.ts `accessOn`). */
  until?: string;
}

export interface Entitlement {
  access: boolean;
  plan: string;
  limits: PlanLimits;
  grantedAt?: string;
  source?: string;
}

export function entitlementOf(a: Pick<Account, "access"> | undefined): Entitlement {
  const r = a?.access;
  const plan = r?.plan ?? DEFAULT_PLAN;
  return { access: accessOn(r), plan, limits: limitsOf(plan, r?.limits), ...(r ? { grantedAt: r.granted_at, source: r.source } : {}) };
}

/** An account is read again after this long: what was revoked elsewhere stops within a minute. */
export const FRESH = 60_000;
/** While the store does not answer, an account read this recently goes on. */
const OUTAGE = 60 * 60_000;
const MAX_KEPT = 5000;

/** Accounts by id, for requests with no browser session: kept for `maxAge`, asked for once at a time. */
export function accountReader(open: () => Store | undefined, now: () => number = () => Date.now()) {
  const kept = new Map<string, { at: number; account: Account | undefined }>();
  const asking = new Map<string, { turn: symbol; account: Promise<Account | undefined> }>();

  async function read(id: string, maxAge = FRESH): Promise<Account | undefined> {
    if (!isAccountId(id)) return undefined;
    const k = kept.get(id);
    if (k && now() - k.at < maxAge) return k.account;
    let ask = asking.get(id)?.account;
    if (!ask) {
      const turn = Symbol(id);
      ask = (async () => {
        const s = open();
        if (!s) throw new Error("accounts: no store");
        const account = (await s.get<Account>(accountKey(id)))?.data;
        // forgotten meanwhile: what was read may be from before the change
        if (asking.get(id)?.turn === turn) {
          if (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value!);
          kept.set(id, { at: now(), account });
        }
        return account;
      })().finally(() => {
        if (asking.get(id)?.turn === turn) asking.delete(id);
      });
      asking.set(id, { turn, account: ask });
    }
    try {
      return await ask;
    } catch (e) {
      if (k && now() - k.at < OUTAGE) return k.account;
      throw e;
    }
  }
  return {
    read,
    /** After a write here: the next request reads it anew. */
    forget(id: string) {
      kept.delete(id);
      asking.delete(id);
    },
  };
}

// one for the process: Next builds the proxy and every route into bundles of their own
const shared = globalThis as unknown as { knAccounts?: ReturnType<typeof accountReader> };
export const accountsById = (shared.knAccounts ??= accountReader(() => store()));

/** May this account use the paid features, and how much. Throws when the store does not answer and nothing is known. */
export async function entitlement(accountId: string): Promise<Entitlement> {
  return entitlementOf(await accountsById.read(accountId));
}
