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
/** What a profile made with an e-mail has by itself: the applications. Not followed acts, /mcp or API keys. */
export const FREE_PLAN = "free";

const FULL: PlanLimits = { perMinute: 600, perDay: 20_000, follows: 200 };

/** By plan. An account may carry its own numbers (entitlement.ts `limits`). */
export const PLANS: Record<string, PlanLimits> = {
  [DEFAULT_PLAN]: FULL,
  [PRO_PLAN]: FULL,
  [FREE_PLAN]: { perMinute: 60, perDay: 400, follows: 0 },
};

export const limitsOf = (plan: string, own: Partial<PlanLimits> = {}): PlanLimits => ({ ...(Object.hasOwn(PLANS, plan) ? PLANS[plan]! : PLANS[DEFAULT_PLAN]!), ...own });

/** A renewal whose news is late does not lock anybody out: Stripe repeats a webhook for three days. */
export const LATE = 3 * 24 * 60 * 60_000;

/**
 * Where an account's access comes from now (docs/ACCESS.md). `given`: an invite code or a maintainer. `paid`: a
 * subscription, while it is paid (lib/billing.ts). `free`: neither, only the plan of a new profile. They are kept apart, so the end of one never touches the other;
 * only a maintainer's block stops both.
 */
export function accessBy(a: { access?: { on: boolean; plan?: string; blocked?: true }; billing?: { on?: boolean; until?: string } } | undefined, now = Date.now()): "given" | "paid" | "free" | undefined {
  if (!a || a.access?.blocked) return undefined;
  if (a.access?.on && a.access.plan !== FREE_PLAN) return "given";
  if (a.billing?.on && a.billing.until && now <= Date.parse(a.billing.until) + LATE) return "paid";
  return a.access?.on ? "free" : undefined;
}

/** Access to all of it, and not only what a new profile has. */
export const fullAccess = (a: Parameters<typeof accessBy>[0]): boolean => ["given", "paid"].includes(accessBy(a) ?? "");
