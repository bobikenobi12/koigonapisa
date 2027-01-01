// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import { accountKey, isAccountId } from "./account-id";
import type { Account } from "./accounts";
import { accessBy, DEFAULT_PLAN, limitsOf, PRO_PLAN, type PlanLimits } from "./plans";
import { store, type Store } from "./store";

/**
 * Who may use the paid features (docs/ACCESS.md): the Word add-in, the browser extension, the Google
 * Docs add-on, API keys, /mcp and watchlists. This record on the account says so (invites.ts and scripts/access.mjs
 * write it), or a paid subscription (billing.ts); `entitlement()` is the one place that reads them.
 */
export interface AccessRecord {
  on: boolean;
  plan: string;
  /** Instead of the plan's own. */
  limits?: Partial<PlanLimits>;
  granted_at: string;
  /** The invite code's id, or `script`. */
  source: string;
  revoked_at?: string;
  /** Taken away by a maintainer: a subscription and a new code give none either, until `grant` or `unblock`. */
  blocked?: true;
}

export interface Entitlement {
  /** The applications (Word, Outlook, Google Docs, the extension). */
  access: boolean;
  /** And everything else: followed acts, /mcp, API keys. */
  full: boolean;
  plan: string;
  limits: PlanLimits;
  grantedAt?: string;
  source?: string;
}

export function entitlementOf(a: Pick<Account, "access" | "billing"> | undefined): Entitlement {
  const by = accessBy(a);
  if (by === "paid") return { access: true, full: true, plan: PRO_PLAN, limits: limitsOf(PRO_PLAN), source: a!.billing!.subscription };
  const r = a?.access;
  const plan = r?.plan ?? DEFAULT_PLAN;
  return { access: by !== undefined, full: by === "given", plan, limits: limitsOf(plan, r?.limits), ...(r ? { grantedAt: r.granted_at, source: r.source } : {}) };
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
