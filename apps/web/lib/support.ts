// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Two plain outbound links, no server secret and no payment code here (owner's decision, 26.12.2026):
 *
 * - SUPPORT_GITHUB_SPONSORS=1: GitHub Sponsors of Borislav Borisov, who runs the site; the money
 *   goes to him personally.
 * - SUPPORT_STRIPE_LINK: a Stripe Payment Link on Alethia Labs' Stripe account, the project's
 *   partner (the payer picks the amount, once or monthly). Only an https://buy.stripe.com/… or
 *   donate.stripe.com URL counts. SUPPORT_STRIPE_FROM (ISO date, e.g. 2027-01-01) keeps it hidden
 *   before that day, Sofia time.
 *
 * With neither set, the page and every link to it are gone (404).
 */

/** Whether the card link may show on `now`: not before SUPPORT_STRIPE_FROM (a day in Europe/Sofia). */
export function stripeOpen(now: Date = new Date()): boolean {
  const from = (process.env.SUPPORT_STRIPE_FROM ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return true;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia" }).format(now);
  return today >= from;
}

export const GITHUB_SPONSORS_URL = "https://github.com/sponsors/bobikenobi12";

/** The Stripe Payment Link, if configured and on a Stripe host; otherwise null. */
export function stripeLink(now: Date = new Date()): string | null {
  const raw = (process.env.SUPPORT_STRIPE_LINK ?? "").trim();
  if (!raw || !stripeOpen(now)) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" && /^(buy|donate)\.stripe\.com$/.test(u.hostname) ? u.toString() : null;
  } catch {
    return null;
  }
}

export const githubSponsors = () => process.env.SUPPORT_GITHUB_SPONSORS === "1";

/** Whether /podkrepa exists: at least one way to give is configured. */
export const supportEnabled = () => stripeLink() !== null || githubSponsors();
