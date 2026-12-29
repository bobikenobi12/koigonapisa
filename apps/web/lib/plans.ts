// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** What an account with access may use (docs/ACCESS.md): requests over all of the API and /mcp together. */
export interface PlanLimits {
  perMinute: number;
  /** None: only the minute counts. */
  perDay?: number;
  /** Acts and provisions followed at once (/sledeni). */
  follows: number;
}

export const DEFAULT_PLAN = "invite";

/** By plan. An account may carry its own numbers (entitlement.ts `limits`). */
export const PLANS: Record<string, PlanLimits> = {
  [DEFAULT_PLAN]: { perMinute: 600, perDay: 20_000, follows: 200 },
};

export const limitsOf = (plan: string, own: Partial<PlanLimits> = {}): PlanLimits => ({ ...(Object.hasOwn(PLANS, plan) ? PLANS[plan]! : PLANS[DEFAULT_PLAN]!), ...own });
