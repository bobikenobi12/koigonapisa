// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { errorTag, stripeClient } from "@/lib/stripe-donate";

export const dynamic = "force-dynamic";

/** Events this site cares about; everything else is acknowledged and ignored. */
const LOGGED = new Set(["payment_intent.succeeded", "payment_intent.payment_failed", "invoice.paid", "invoice.payment_failed", "customer.subscription.deleted"]);

/**
 * Stripe's webhook (optional): only with STRIPE_WEBHOOK_SECRET set, and only a correctly signed
 * event is read. The site stores nothing about donors; it logs the event type and object id, so a
 * donation can be traced in the dashboard. Register https://koigonapisa.bg/api/donate/webhook with
 * the events above (docs/runbook-staging.md).
 */
export async function POST(req: Request): Promise<Response> {
  const secret = (process.env.STRIPE_WEBHOOK_SECRET ?? "").trim();
  const stripe = stripeClient();
  if (!secret || !stripe) return Response.json({ error: "not-configured" }, { status: 404 });
  const signature = req.headers.get("stripe-signature");
  if (!signature) return Response.json({ error: "signature" }, { status: 400 });
  const payload = await req.text();
  let event;
  try {
    event = stripe.webhooks.constructEvent(payload, signature, secret);
  } catch (e) {
    console.warn(`donate webhook: refused, ${errorTag(e)}`);
    return Response.json({ error: "signature" }, { status: 400 });
  }
  if (LOGGED.has(event.type)) {
    const obj = event.data.object as { id?: string };
    console.info(`donate webhook: ${event.type} ${obj.id ?? "?"} (${event.id})`);
  }
  return Response.json({ received: true });
}
