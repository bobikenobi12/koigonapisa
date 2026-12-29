// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";

/** How many acts and provisions one account may follow, when its plan does not say. */
export const FOLLOW_LIMIT = 200;

/**
 * Whether an account may follow, and how much. The one place that asks: until the access gate
 * (`entitlement(accountId)` → `{ access, plan, limits }`) is on main, only the accounts named in
 * WATCH_TEST_ACCOUNTS may, which the browser tests set (e2e/scripts/serve.sh) and no real site does.
 */
export async function watchAccess(account: string): Promise<{ access: boolean; limit: number }> {
  return { access: (process.env.WATCH_TEST_ACCOUNTS ?? "").split(",").includes(account), limit: FOLLOW_LIMIT };
}
