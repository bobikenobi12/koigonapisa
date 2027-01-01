// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import type { Account } from "./accounts";
import { findKey } from "./api-keys";
import { findDevice } from "./devices";
import { accountsById, entitlementOf } from "./entitlement";
import type { PlanLimits } from "./plans";

/** Whoever a token or a key belongs to, with access. */
export interface Caller {
  /** What is counted: the account, or a key that has none. */
  who: string;
  key?: string;
  device?: string;
  account?: Pick<Account, "id" | "name">;
  plan: string;
  /** Only what a new profile has: the applications, not /mcp (plans.ts). */
  free?: true;
  /** A key without an account: the usual budget of a key (rate-limit.ts). */
  limits?: Omit<PlanLimits, "follows">;
}
export interface Refused {
  status: 401 | 403 | 503;
  error: "invalid_token" | "no_access" | "unavailable";
}
export const INVALID: Refused = { status: 401, error: "invalid_token" };
export const NO_ACCESS: Refused = { status: 403, error: "no_access" };

/**
 * The one check of a credential (docs/ACCESS.md): an application's token (devices.ts) or an API key
 * (api-keys.ts), and the access of the account behind it (entitlement.ts).
 */
export async function checkCredential(token: string): Promise<Caller | Refused> {
  try {
    if (token.startsWith("knd_")) {
      const found = await findDevice(token);
      if (!found) return INVALID;
      const e = entitlementOf(found.account);
      if (!e.access) return NO_ACCESS;
      const { id, name } = found.account;
      return { who: id, device: found.device.id, account: { id, name }, plan: e.plan, ...(e.full ? {} : { free: true as const }), limits: e.limits };
    }
    const key = await findKey(token);
    if (key === "unknown") return INVALID;
    if (key === "unavailable") return { status: 503, error: "unavailable" };
    if (!key.account) return { who: `key:${key.id}`, key: key.id, plan: "key", ...(key.perMinute ? { limits: { perMinute: key.perMinute } } : {}) };
    // not there: looked for a moment before it was made, or deleted. The key is good either way
    const a = (await accountsById.read(key.account)) ?? (await accountsById.read(key.account, 5000));
    if (!a) return NO_ACCESS;
    const e = entitlementOf(a);
    if (!e.full) return NO_ACCESS;
    return { who: a.id, key: key.id, account: { id: a.id, name: a.name }, plan: e.plan, limits: { ...e.limits, ...(key.perMinute ? { perMinute: key.perMinute } : {}) } };
  } catch {
    return { status: 503, error: "unavailable" };
  }
}
