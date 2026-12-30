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
/** A subscription (lib/billing.ts). */
export const PRO_PLAN = "pro";

const FULL: PlanLimits = { perMinute: 600, perDay: 20_000, follows: 200 };

/** By plan. An account may carry its own numbers (entitlement.ts `limits`). */
export const PLANS: Record<string, PlanLimits> = {
  [DEFAULT_PLAN]: FULL,
  [PRO_PLAN]: FULL,
};

export const limitsOf = (plan: string, own: Partial<PlanLimits> = {}): PlanLimits => ({ ...(Object.hasOwn(PLANS, plan) ? PLANS[plan]! : PLANS[DEFAULT_PLAN]!), ...own });

/** A renewal whose news is late does not lock anybody out: Stripe repeats a webhook for three days. */
export const LATE = 3 * 24 * 60 * 60_000;

/**
 * Where an account's access comes from now (docs/ACCESS.md). `given`: an invite code or a maintainer. `paid`: a
 * subscription, while it is paid (lib/billing.ts). They are kept apart, so the end of one never touches the other;
 * only a maintainer's block stops both.
 */
export function accessBy(a: { access?: { on: boolean; blocked?: true }; billing?: { on?: boolean; until?: string } } | undefined, now = Date.now()): "given" | "paid" | undefined {
  if (!a || a.access?.blocked) return undefined;
  if (a.access?.on) return "given";
  return a.billing?.on && a.billing.until && now <= Date.parse(a.billing.until) + LATE ? "paid" : undefined;
}
