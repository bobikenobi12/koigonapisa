// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import { createHash } from "node:crypto";
import type Stripe from "stripe";
import { SITE_URL } from "./format";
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
 *    cancels it at the end of the paid month. Used once, the subscriptions are already ending, so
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
 * Whether the „stop“ link and its API exist: Stripe's secret key, mail and a secret are set. Not
 * whether the card form is on: Stripe keeps charging monthly donors after the form is taken down.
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
    subject: "Спиране на месечното дарение",
    text: [
      "Поискахте да спрете месечното си дарение за koigonapisa.bg.",
      "",
      "Спрете го оттук. Връзката важи един час:",
      url,
      "",
      "Ако не сте поискали това, не правете нищо – дарението продължава.",
    ].join("\n"),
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
    // Nothing went out: asking again must not wait.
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

/**
 * Cancels, at the end of the paid month, each subscription named in the token that is still one
 * of ours and still live. One with a failed payment ends at once: there is no paid month, and only
 * that makes Stripe stop retrying the open invoice (docs.stripe.com/billing/subscriptions/cancel).
 * "token" when the link is not ours or has expired; "done" otherwise (also when there was nothing
 * left to stop: the link was used before).
 */
export async function cancelByToken(stripe: Stripe, token: unknown, now = Date.now()): Promise<"done" | "token"> {
  const ids = readCancelToken(token, now);
  if (!ids) return "token";
  for (const id of ids) {
    const sub = await stripe.subscriptions.retrieve(id);
    if (!live(sub)) continue;
    if (sub.status === "past_due" || sub.status === "unpaid") {
      await stripe.subscriptions.cancel(id);
      continue;
    }
    await stripe.subscriptions.update(id, { cancel_at_period_end: true, metadata: { purpose: PURPOSE, stopped: "on-site" } });
  }
  return "done";
}
