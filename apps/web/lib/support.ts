// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { unstable_cache } from "next/cache";
import { SITE_URL } from "./format";

/**
 * The two ways to give on /podkrepa (owner's decisions, 26.12.2026):
 *
 * - The card form, on the page itself: Stripe's Payment Element on Alethia Labs' Stripe account,
 *   the project's partner. Card data goes from the payer's browser straight to Stripe; the server
 *   only creates the PaymentIntent or Subscription (app/api/donate/intent). Shown when
 *   STRIPE_SECRET_KEY (sk_… or rk_…) and STRIPE_PUBLISHABLE_KEY (pk_…) are both set, of the same
 *   mode (test or live), and the day SUPPORT_STRIPE_FROM (ISO date, Sofia time) has come. Both
 *   keys are read at request time, so one image serves staging (test keys) and prod (live keys).
 * - SUPPORT_GITHUB_SPONSORS=1: GitHub Sponsors of Borislav Borisov, who runs the site; the money
 *   goes to him personally.
 *
 * With neither, the page and every link to it are gone (404).
 */

/** Whether the card form may show on `now`: not before SUPPORT_STRIPE_FROM (a day in Europe/Sofia). */
export function stripeOpen(now: Date = new Date()): boolean {
  const from = (process.env.SUPPORT_STRIPE_FROM ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return true;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia" }).format(now);
  return today >= from;
}

export const GITHUB_SPONSORS_URL = "https://github.com/sponsors/bobikenobi12";

interface StripeKeys {
  secret: string;
  publishable: string;
  live: boolean;
}

/** Both Stripe keys, when set, well-formed and of the same mode; otherwise null. Never logged. */
export function stripeKeys(): StripeKeys | null {
  const secret = (process.env.STRIPE_SECRET_KEY ?? "").trim();
  const publishable = (process.env.STRIPE_PUBLISHABLE_KEY ?? "").trim();
  const s = /^(sk|rk)_(test|live)_[A-Za-z0-9]+$/.exec(secret);
  const p = /^pk_(test|live)_[A-Za-z0-9]+$/.exec(publishable);
  if (!s || !p || s[2] !== p[1]) return null;
  return { secret, publishable, live: p[1] === "live" };
}

/**
 * The secret key alone. Whoever already gives every month must be able to stop also after the form
 * is taken down (no publishable key, or a SUPPORT_STRIPE_FROM in the future), so the stop flow
 * (lib/donate-cancel.ts) asks for this and not for `cardEnabled`.
 */
export function stripeSecret(): string | null {
  const secret = (process.env.STRIPE_SECRET_KEY ?? "").trim();
  return /^(sk|rk)_(test|live)_[A-Za-z0-9]+$/.test(secret) ? secret : null;
}

/** Whether the card form shows and the donate API answers: both keys, and the day has come. */
export function cardEnabled(now: Date = new Date()): boolean {
  return stripeKeys() !== null && stripeOpen(now);
}

/** The publishable key for the page to hand to Stripe.js, or null while the form is off. */
export function publishableKey(now: Date = new Date()): string | null {
  return cardEnabled(now) ? stripeKeys()!.publishable : null;
}

export const githubSponsors = () => process.env.SUPPORT_GITHUB_SPONSORS === "1";

/** Whether /podkrepa exists: at least one way to give is configured. */
export const supportEnabled = () => cardEnabled() || githubSponsors();

/** How long a page written by the build may stand before the running server writes it again. */
const AFTER_BUILD = 60;

/** Seconds until SUPPORT_STRIPE_FROM, while the keys are there and the day is not; at most an hour, for the change of the clock. */
function untilOpen(now: Date): number | undefined {
  return stripeKeys() && !stripeOpen(now) ? 3600 : undefined;
}

/**
 * Called by the footer, which is on every page, so that „Подкрепа“ is decided in one place for all.
 * The switches belong to the running server, and one image serves staging and production. The build is
 * told what production answers (SUPPORT_GITHUB_SPONSORS as a build argument: Dockerfile,
 * deploy-azure.yml), so its pages are right from the first visit there; anywhere else a page written by
 * the build is written once more by the server on its first visits, and then kept like any other. So is
 * a page written before the day the form opens: that day needs no new build. A cached value with
 * an age gives the page that age (Next.js has no other way to say it from a component).
 */
export async function supportInFooter(now: Date = new Date()): Promise<void> {
  const age = process.env.NEXT_PHASE === "phase-production-build" ? AFTER_BUILD : untilOpen(now);
  if (age) await unstable_cache(async () => age, ["support-in-footer", String(age)], { revalidate: age })();
}

/** Only the site's own pages may start a payment: the Origin is this host (or SITE_URL's). */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  let from: string;
  try {
    from = new URL(origin).host;
  } catch {
    return false;
  }
  const hosts = [req.headers.get("x-forwarded-host"), req.headers.get("host"), new URL(SITE_URL).host].filter(Boolean);
  return hosts.includes(from);
}
