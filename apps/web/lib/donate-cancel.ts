// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import { createHash } from "node:crypto";
import type Stripe from "stripe";
import { SITE_URL } from "./format";
import { letter } from "./letter";
import { mailConfigured, sendMail } from "./lawyer-transport";
import { lawyerSecret, seal, unseal } from "./seal";
import { PURPOSE } from "./stripe-donate";
import { stripeSecret } from "./support";

/**
 * Stopping a monthly donation on the site itself, without Stripe's hosted portal (owner's
 * decision, 26.12.2026):
 *
 * 1. /podkrepa/sprete takes the e-mail used for the donation. POST /api/donate/cancel answers the
 *    same whatever the address; afterwards, the server looks up that address's active monthly
 *    donations (Customers by e-mail, Subscriptions with metadata purpose=koigonapisa-donation)
 *    and, only if there are some, mails a link to that address (SES, the lawyers' mailer).
 * 2. The link (/podkrepa/sprete?t=…) carries a sealed token (AES-GCM, lib/seal.ts) naming those
 *    subscriptions, valid for an hour. Opening it changes nothing (mail scanners open links); the
 *    page's button POSTs it to /api/donate/cancel/confirm, which re-checks each subscription and
 *    cancels it at the end of the paid month (at once when the last payment failed). Used once, the subscriptions are already ending, so
 *    a second use finds nothing to do.
 *
 * Secret: DONATE_CANCEL_SECRET (at least 32 characters), else LAWYER_SECRET. Nothing here logs an
 * e-mail address.
 */

export const CANCEL_TTL_MS = 60 * 60 * 1000;
/** One mail per address per this long, whoever asks and from how many addresses. */
const PER_ADDRESS_MS = 10 * 60 * 1000;
/** Subscriptions that still charge (or will retry a charge). */
const LIVE = new Set<Stripe.Subscription.Status>(["active", "trialing", "past_due", "unpaid"]);

export function cancelSecret(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const own = (env.DONATE_CANCEL_SECRET ?? "").trim();
  return own.length >= 32 ? own : lawyerSecret(env);
}

/**
 * Whether the „stop“ link and its API exist: a secret key, mail and a sealing secret. Not tied to
 * the card form: taking that down must never leave a monthly donor without a way out.
 */
export function cancelEnabled(): boolean {
  return stripeSecret() !== null && mailConfigured() && Boolean(cancelSecret());
}

type Token = { s: string[] };

const live = (s: Stripe.Subscription) => s.metadata?.purpose === PURPOSE && LIVE.has(s.status) && !s.cancel_at_period_end && !s.cancel_at;

/** The ids of the live monthly donations made with `email` (as typed, and in lower case). */
export async function monthlyDonations(stripe: Stripe, email: string): Promise<string[]> {
  const ids = new Set<string>();
  for (const address of new Set([email, email.toLowerCase()])) {
    const customers = await stripe.customers.list({ email: address, limit: 100 });
    for (const c of customers.data) {
      if (c.metadata?.purpose !== PURPOSE) continue;
      const subs = await stripe.subscriptions.list({ customer: c.id, status: "all", limit: 100 });
      for (const s of subs.data) if (live(s)) ids.add(s.id);
    }
  }
  return [...ids];
}

const sentAt = new Map<string, number>();
const addressKey = (email: string) => createHash("sha256").update(email.toLowerCase()).digest("hex");

/** Test hook: forget which addresses were mailed. */
export function resetCancelThrottle() {
  sentAt.clear();
}

export const cancelUrl = (token: string) => `${SITE_URL}/podkrepa/sprete?t=${encodeURIComponent(token)}`;

export function cancelMail(to: string, url: string) {
  return {
    to: [to],
    ...letter(
      "Спиране на месечното дарение",
      ["Поискахте да спрете месечното си дарение за koigonapisa.bg.", "Връзката важи един час."],
      { label: "Спрете дарението", url },
      "Ако не сте поискали това, не правете нищо – дарението продължава.",
    ),
  };
}

/**
 * Mails the stop link to `email` when it has live monthly donations; otherwise does nothing. Runs
 * after the answer has gone (the caller's `after`), so neither its result nor its timing reach the
 * person who asked.
 */
export async function sendCancelLink(stripe: Stripe, email: string, now = Date.now()): Promise<"sent" | "none" | "throttled"> {
  const key = addressKey(email);
  const last = sentAt.get(key);
  if (last !== undefined && now - last < PER_ADDRESS_MS) return "throttled";
  const secret = cancelSecret();
  if (!secret) return "none";
  const ids = await monthlyDonations(stripe, email);
  if (!ids.length) return "none";
  if (sentAt.size > 10_000) sentAt.clear();
  sentAt.set(key, now);
  const token = seal({ s: ids } satisfies Token, "donate-cancel", secret, CANCEL_TTL_MS, now);
  try {
    await sendMail(cancelMail(email, cancelUrl(token)));
  } catch (e) {
    // nothing went out: asking again must not wait
    sentAt.delete(key);
    throw e;
  }
  return "sent";
}

/** Whether `token` is a stop link of ours that has not expired. */
export function readCancelToken(token: unknown, now = Date.now()): string[] | null {
  const secret = cancelSecret();
  if (!secret || typeof token !== "string" || token.length > 2048) return null;
  const t = unseal<Token>(token, "donate-cancel", secret, now);
  if (!t || !Array.isArray(t.s) || !t.s.every((id) => typeof id === "string" && /^sub_[A-Za-z0-9]+$/.test(id))) return null;
  return t.s;
}

const day = (seconds: number | undefined | null) => (seconds ? new Date(seconds * 1000).toISOString().slice(0, 10) : undefined);

/** The last payment failed: this month is not paid, and Stripe keeps trying to charge for it. */
const unpaid = (s: Stripe.Subscription) => s.status === "past_due" || s.status === "unpaid";

/** The day the paid month ends: on the item, where Stripe keeps it now. */
const paidUntil = (s: Stripe.Subscription) => (unpaid(s) ? undefined : day(s.items?.data[0]?.current_period_end));

/** One monthly donation, for the person who holds its link: what is about to stop. */
export interface MonthlyDonation {
  /** Euro cents a month. */
  cents: number;
  since?: string;
  until?: string;
}

/**
 * The donations a stop link names that still go on. Read when the link is opened, so it must not
 * keep the page waiting: a few seconds, no second try. null when Stripe did not answer; the page
 * then leaves the details out, and the button works all the same.
 */
export async function donationsToStop(stripe: Stripe, ids: string[]): Promise<MonthlyDonation[] | null> {
  try {
    const subs = await Promise.all(ids.map((id) => stripe.subscriptions.retrieve(id, {}, { timeout: 4_000, maxNetworkRetries: 0 })));
    return subs.filter(live).map((s) => {
      const since = day(s.start_date);
      const until = paidUntil(s);
      return { cents: s.items?.data.reduce((n, i) => n + (i.price?.unit_amount ?? 0) * (i.quantity ?? 1), 0) ?? 0, ...(since ? { since } : {}), ...(until ? { until } : {}) };
    });
  } catch {
    return null;
  }
}

/** What Stripe has not collected for this donation is not owed any more: a voided invoice is never charged. */
async function voidOpen(stripe: Stripe, subscription: string): Promise<void> {
  const { data } = await stripe.invoices.list({ subscription, status: "open", limit: 100 });
  for (const i of data) if (i.id) await stripe.invoices.voidInvoice(i.id);
}

/**
 * Cancels, at the end of the paid month, each subscription named in the token that is still one
 * of ours and still live. One whose payment failed ends at once: there is no paid month. Its open
 * invoice is voided too, because Stripe may keep the next try it had planned even after the
 * cancellation (seen in the sandbox, 27.12.2026); a link used again voids what is still open. "token" when the link is not ours or has expired; "done" otherwise
 * (also when there was nothing left to stop: the link was used before), with the last paid day.
 */
export async function cancelByToken(stripe: Stripe, token: unknown, now = Date.now()): Promise<{ state: "done"; until?: string } | { state: "token" }> {
  const ids = readCancelToken(token, now);
  if (!ids) return { state: "token" };
  let until: string | undefined;
  for (const id of ids) {
    const sub = await stripe.subscriptions.retrieve(id);
    const ended = sub.metadata?.purpose === PURPOSE && sub.status === "canceled";
    if (!live(sub) && !ended) continue;
    if (unpaid(sub) || ended) {
      // the donation ends even when an invoice cannot be voided; but then nobody is told „done“
      const failed = await voidOpen(stripe, id).then(() => null, (e: unknown) => ({ e }));
      if (!ended) await stripe.subscriptions.cancel(id);
      if (failed) throw failed.e;
      continue;
    }
    await stripe.subscriptions.update(id, { cancel_at_period_end: true, metadata: { purpose: PURPOSE, stopped: "on-site" } });
    const u = paidUntil(sub);
    if (u && (!until || u > until)) until = u;
  }
  return { state: "done", ...(until ? { until } : {}) };
}
