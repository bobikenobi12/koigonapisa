// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Donations to Borislav Borisov personally, who runs the site (servers, data). Never to
 * Alethia Labs. Two plain outbound links, no server secret and no payment code here:
 *
 * - SUPPORT_STRIPE_LINK: a Stripe Payment Link on the owner's own Stripe account (the payer
 *   picks the amount, once or monthly). Only an https://buy.stripe.com/… or donate.stripe.com
 *   URL counts.
 * - SUPPORT_GITHUB_SPONSORS=1: shows GitHub Sponsors (off until Sponsors is approved).
 *
 * With neither set, the page and every link to it are gone (404).
 */

export const GITHUB_SPONSORS_URL = "https://github.com/sponsors/bobikenobi12";

/** The Stripe Payment Link, if configured and on a Stripe host; otherwise null. */
export function stripeLink(): string | null {
  const raw = (process.env.SUPPORT_STRIPE_LINK ?? "").trim();
  if (!raw) return null;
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
