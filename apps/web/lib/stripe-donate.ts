// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import { createHash } from "node:crypto";
import Stripe from "stripe";
import { PAYMENT_METHOD_TYPES } from "./donate-elements";
import { outcomeOf, type Outcome } from "./donate-outcome";
import type { DonationInput } from "./donation";
import { stripeSecret } from "./support";

/**
 * The server half of the card form (docs/DESIGN.md „Support“): it creates what the payer's browser
 * then confirms with Stripe.js. Card data never reaches this server (PCI SAQ-A). Nothing here logs
 * an e-mail address or a key; errors are logged by Stripe's type, code and request id only.
 */

export const PURPOSE = "koigonapisa-donation";
/** The one product monthly donations are priced against (a fixed id, created on first use). */
export const MONTHLY_PRODUCT = "koigonapisa-donation-monthly";
const DESCRIPTION = "Дарение за koigonapisa.bg";

let cached: { key: string; client: Stripe } | undefined;

/** A Stripe client for the configured secret key, or null without one. New payments are also behind `cardEnabled`. */
export function stripeClient(): Stripe | null {
  const secret = stripeSecret();
  if (!secret) return null;
  if (cached?.key !== secret) {
    cached = { key: secret, client: new Stripe(secret, { maxNetworkRetries: 2, timeout: 20_000, appInfo: { name: "koigonapisa.bg" } }) };
  }
  return cached.client;
}

/**
 * Idempotency key for one Stripe call of one try: the same try with the same input gets the same
 * object back (a double click, a retry after a declined card); a changed amount or e-mail is a new one.
 */
function idem(d: DonationInput, step: string): string | undefined {
  if (!d.attempt) return undefined;
  return createHash("sha256").update(`${d.attempt}|${d.plan}|${d.cents}|${d.email}|${step}`).digest("hex").slice(0, 48);
}

async function monthlyProduct(stripe: Stripe): Promise<string> {
  try {
    return (await stripe.products.retrieve(MONTHLY_PRODUCT)).id;
  } catch (e) {
    if (!(e instanceof Stripe.errors.StripeError) || e.statusCode !== 404) throw e;
  }
  try {
    return (await stripe.products.create({ id: MONTHLY_PRODUCT, name: "Месечно дарение за koigonapisa.bg", metadata: { purpose: PURPOSE } })).id;
  } catch (e) {
    // Another replica created it in the meantime.
    if (e instanceof Stripe.errors.StripeError && e.code === "resource_already_exists") return MONTHLY_PRODUCT;
    throw e;
  }
}

export type Created = { kind: "payment" | "subscription"; clientSecret: string };

/** One-time: a PaymentIntent. Monthly: a Customer and an incomplete Subscription whose first invoice the browser pays. */
export async function createDonation(stripe: Stripe, d: DonationInput): Promise<Created> {
  if (d.plan === "once") {
    const pi = await stripe.paymentIntents.create(
      {
        amount: d.cents,
        currency: "eur",
        // The same types as the Payment Element (lib/donate-elements.ts): card with its wallets, no Link.
        allowed_payment_method_types: [...PAYMENT_METHOD_TYPES],
        receipt_email: d.email,
        description: DESCRIPTION,
        metadata: { purpose: PURPOSE },
      },
      { idempotencyKey: idem(d, "pi") },
    );
    if (!pi.client_secret) throw new Error("payment intent without client secret");
    return { kind: "payment", clientSecret: pi.client_secret };
  }
  const product = await monthlyProduct(stripe);
  // Lower case: Stripe finds customers by the exact address, and „stop“ looks it up as typed and in lower case.
  const customer = await stripe.customers.create({ email: d.email.toLowerCase(), metadata: { purpose: PURPOSE } }, { idempotencyKey: idem(d, "cus") });
  const sub = await stripe.subscriptions.create(
    {
      customer: customer.id,
      items: [{ price_data: { currency: "eur", product, unit_amount: d.cents, recurring: { interval: "month" } } }],
      payment_behavior: "default_incomplete",
      payment_settings: { save_default_payment_method: "on_subscription", payment_method_types: [...PAYMENT_METHOD_TYPES] },
      description: DESCRIPTION,
      metadata: { purpose: PURPOSE },
      expand: ["latest_invoice.confirmation_secret"],
    },
    { idempotencyKey: idem(d, "sub") },
  );
  const invoice = sub.latest_invoice;
  const secret = invoice && typeof invoice !== "string" ? invoice.confirmation_secret?.client_secret : undefined;
  if (!secret) throw new Error("subscription without a first invoice to pay");
  // The form promises a receipt. Stripe sends one for a payment that names its address; without this
  // the first month depends on a switch in the account (the next months still do: docs/DESIGN.md).
  try {
    await stripe.paymentIntents.update(secret.split("_secret_")[0]!, { receipt_email: d.email });
  } catch (e) {
    console.error(`donate: monthly receipt address not set: ${errorTag(e)}`);
  }
  return { kind: "subscription", clientSecret: secret };
}

/**
 * The payment a return address (/podkrepa/blagodarim) names, as Stripe reports it. The address is
 * only a claim, so its redirect_status is not read, and the payment's client secret, known to the
 * payer alone, must match. null when it names no payment of ours; "unknown" when Stripe did not
 * answer in a few seconds (the page is waiting).
 */
export async function returnedPayment(stripe: Stripe, query: Record<string, string | string[] | undefined>): Promise<Outcome | null> {
  const id = query.payment_intent;
  const secret = query.payment_intent_client_secret;
  if (typeof id !== "string" || typeof secret !== "string") return null;
  if (!/^pi_[A-Za-z0-9]{1,100}$/.test(id) || !/^\w{1,300}$/.test(secret) || !secret.startsWith(`${id}_secret_`)) return null;
  try {
    const pi = await stripe.paymentIntents.retrieve(id, {}, { timeout: 5_000, maxNetworkRetries: 1 });
    return pi.client_secret === secret ? outcomeOf(pi.status) : null;
  } catch (e) {
    if (e instanceof Stripe.errors.StripeError && e.statusCode === 404) return null;
    console.error(`donate: return not checked: ${errorTag(e)}`);
    return "unknown";
  }
}

/** What may be logged about a failed Stripe call: never the message (it can quote input). */
export function errorTag(e: unknown): string {
  if (e instanceof Stripe.errors.StripeError) return `stripe ${e.type}${e.code ? `/${e.code}` : ""}${e.requestId ? ` ${e.requestId}` : ""}`;
  return e instanceof Error ? e.name : "unknown";
}
