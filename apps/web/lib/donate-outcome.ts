// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * What became of a card payment, told from Stripe's own answer. The point is to keep „the payment
 * did not go through“ (trying again is safe) apart from „we do not know“ (trying again may charge
 * twice). Apart from React so it can be tested without a browser; the return page uses it too.
 */

/** `canceled` is unpaid too, but its intent can never be paid: the next try needs a new one. */
export type Outcome = "succeeded" | "processing" | "unpaid" | "canceled" | "unknown";

export function outcomeOf(status: string | null | undefined): Outcome {
  switch (status) {
    case "succeeded":
    case "processing":
    case "canceled":
      return status;
    case "requires_payment_method":
    case "requires_confirmation":
      return "unpaid";
    default:
      // requires_action too: the bank may still be waiting for the payer's approval
      return "unknown";
  }
}

interface Intent {
  status: string;
  last_payment_error?: unknown;
}

/** The parts of Stripe.js's answers read here. */
export interface Result {
  paymentIntent?: Intent;
  error?: { type: string; message?: string; code?: string; decline_code?: string; payment_intent?: Intent };
}

export interface StripeAsk {
  retrievePaymentIntent(clientSecret: string): Promise<Result>;
  handleNextAction(options: { clientSecret: string }): Promise<Result>;
}

/** `message` is Stripe's text for the payer (a declined card), already in Bulgarian. */
export interface Settled {
  outcome: Outcome;
  message?: string;
  /** The card fields already say `message` beside the field it is about. */
  shown?: true;
}

/** The refusals the Payment Element writes under its own fields (docs.stripe.com/payments/payment-element); saying them again would be twice. */
const IN_FIELDS = new Set(["generic_decline", "insufficient_funds", "incorrect_zip", "incorrect_cvc", "invalid_cvc", "invalid_expiry_month", "invalid_expiry_year", "expired_card", "fraudulent", "lost_card", "stolen_card", "card_velocity_exceeded"]);

const PAUSES_MS = [0, 1500, 3000];
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/**
 * Asks Stripe for the intent, a few times: the connection may come back, and an intent without any
 * failed try may still have a confirmation on its way.
 */
async function ask(stripe: StripeAsk, clientSecret: string, pauses: readonly number[]): Promise<Intent | null> {
  let last: Intent | null = null;
  for (const ms of pauses) {
    if (ms) await pause(ms);
    last = (await stripe.retrievePaymentIntent(clientSecret).catch(() => null))?.paymentIntent ?? null;
    if (last && (outcomeOf(last.status) !== "unpaid" || last.last_payment_error)) return last;
  }
  return last;
}

/** The outcome of confirmPayment or handleNextAction; `result` is null when the call itself threw. */
export async function settle(stripe: StripeAsk, clientSecret: string, result: Result | null, pauses: readonly number[] = PAUSES_MS): Promise<Settled> {
  const { paymentIntent, error } = result ?? {};
  if (paymentIntent) return { outcome: outcomeOf(paymentIntent.status) };
  // Declined, or refused before anything was sent. Every other error says nothing about the money.
  if (error?.type === "card_error" || error?.type === "validation_error")
    return { outcome: "unpaid", message: error.message, ...(IN_FIELDS.has(error.decline_code ?? error.code ?? "") ? { shown: true as const } : {}) };
  const known = error?.payment_intent;
  if (known && (outcomeOf(known.status) !== "unpaid" || known.last_payment_error)) return { outcome: outcomeOf(known.status) };
  return { outcome: outcomeOf((await ask(stripe, clientSecret, pauses))?.status) };
}

/**
 * A second look at a payment whose outcome was unknown. It never starts a new payment; one that
 * still waits for the bank's confirmation (3-D Secure) gets that step again, on the same intent.
 */
export async function recheck(stripe: StripeAsk, clientSecret: string, pauses: readonly number[] = PAUSES_MS): Promise<Settled> {
  const pi = await ask(stripe, clientSecret, pauses);
  if (pi?.status !== "requires_action") return { outcome: outcomeOf(pi?.status) };
  return settle(stripe, clientSecret, await stripe.handleNextAction({ clientSecret }).catch(() => null), pauses);
}
