// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { outcomeOf, recheck, settle, type Result, type StripeAsk } from "@/lib/donate-outcome";

const NOW = [0, 0, 0];
const SECRET = "pi_1_secret_a";
const pi = (status: string, last_payment_error: unknown = null): Result => ({ paymentIntent: { status, last_payment_error } });

/** Stripe.js answering each retrieve in turn (the last answer repeats); null is a lost connection. */
function fake(answers: (Result | null)[], next: Result | null = null) {
  const calls: string[] = [];
  const stripe: StripeAsk = {
    async retrievePaymentIntent(secret) {
      calls.push(`get ${secret}`);
      const a = answers.length > 1 ? answers.shift()! : answers[0];
      if (!a) throw new Error("network");
      return a;
    },
    async handleNextAction({ clientSecret }) {
      calls.push(`next ${clientSecret}`);
      if (!next) throw new Error("network");
      return next;
    },
  };
  return { stripe, calls };
}

describe("what became of a card payment", () => {
  it("calls only a payment that Stripe says is unpaid „unpaid“", () => {
    expect(["succeeded", "processing", "canceled", "requires_payment_method", "requires_confirmation"].map(outcomeOf)).toEqual(["succeeded", "processing", "canceled", "unpaid", "unpaid"]);
    for (const s of ["requires_action", "requires_capture", "anything new", "", null, undefined]) expect(outcomeOf(s)).toBe("unknown");
  });

  it("takes Stripe.js's own answer without asking again", async () => {
    const { stripe, calls } = fake([null]);
    expect(await settle(stripe, SECRET, pi("succeeded"), NOW)).toEqual({ outcome: "succeeded" });
    expect(await settle(stripe, SECRET, pi("processing"), NOW)).toEqual({ outcome: "processing" });
    expect(await settle(stripe, SECRET, pi("requires_action"), NOW)).toEqual({ outcome: "unknown" });
    expect(await settle(stripe, SECRET, { error: { type: "card_error", message: "Картата е отказана." } }, NOW)).toEqual({ outcome: "unpaid", message: "Картата е отказана." });
    expect(calls).toEqual([]);
  });

  it("never says „did not go through“ when the connection was lost and Stripe cannot be asked", async () => {
    const { stripe, calls } = fake([null]);
    expect(await settle(stripe, SECRET, { error: { type: "api_connection_error" } }, NOW)).toEqual({ outcome: "unknown" });
    expect(await settle(stripe, SECRET, null, NOW)).toEqual({ outcome: "unknown" });
    expect(calls).toHaveLength(6);
  });

  it("knows which refusals the card fields say themselves", async () => {
    const refused = (e: object) => settle({} as never, "pi_1_secret_a", { error: { type: "card_error", message: "м", ...e } }, [0]);
    expect(await refused({ code: "card_declined", decline_code: "insufficient_funds" })).toEqual({ outcome: "unpaid", message: "м", shown: true });
    expect(await refused({ code: "expired_card" })).toMatchObject({ shown: true });
    expect(await refused({ code: "card_declined", decline_code: "do_not_honor" })).toEqual({ outcome: "unpaid", message: "м" });
  });

  it("finds a payment that went through although the answer was lost", async () => {
    expect(await settle(fake([null, pi("succeeded")]).stripe, SECRET, null, NOW)).toEqual({ outcome: "succeeded" });
    // a confirmation still on its way when first asked
    expect(await settle(fake([pi("requires_payment_method"), pi("succeeded")]).stripe, SECRET, null, NOW)).toEqual({ outcome: "succeeded" });
  });

  it("does not call an already paid intent a failure when it is confirmed again", async () => {
    const error = { type: "invalid_request_error", payment_intent: { status: "succeeded" } };
    expect(await settle(fake([null]).stripe, SECRET, { error }, NOW)).toEqual({ outcome: "succeeded" });
  });

  it("allows another try when Stripe says the payment failed or never began", async () => {
    const failed = fake([pi("requires_payment_method", { code: "card_declined" })]);
    expect(await settle(failed.stripe, SECRET, null, NOW)).toEqual({ outcome: "unpaid" });
    expect(failed.calls).toHaveLength(1);
    const never = fake([pi("requires_payment_method")]);
    expect(await settle(never.stripe, SECRET, null, NOW)).toEqual({ outcome: "unpaid" });
    expect(never.calls).toHaveLength(3);
  });

  it("rechecks the same intent, and resumes 3-D Secure on it when the bank still waits", async () => {
    const paid = fake([pi("succeeded")]);
    expect(await recheck(paid.stripe, SECRET, NOW)).toEqual({ outcome: "succeeded" });
    expect(paid.calls).toEqual([`get ${SECRET}`]);
    const waiting = fake([pi("requires_action")], pi("succeeded"));
    expect(await recheck(waiting.stripe, SECRET, NOW)).toEqual({ outcome: "succeeded" });
    expect(waiting.calls).toEqual([`get ${SECRET}`, `next ${SECRET}`]);
    expect(await recheck(fake([null]).stripe, SECRET, NOW)).toEqual({ outcome: "unknown" });
  });
});
