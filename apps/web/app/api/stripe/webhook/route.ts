// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { billingEvent } from "@/lib/billing";
import { errorTag, stripeClient } from "@/lib/stripe-donate";

export const dynamic = "force-dynamic";

/** Donations: the site stores nothing about donors; the type and the id are logged, so one can be traced in the dashboard. */
const LOGGED = new Set(["payment_intent.succeeded", "payment_intent.payment_failed", "invoice.paid", "invoice.payment_failed", "customer.subscription.deleted"]);

/**
 * Stripe's webhook, one for everything it tells this site (docs/BILLING.md lists the events): only with
 * STRIPE_WEBHOOK_SECRET set, and only a correctly signed event is read. What could not be written is a
 * 500, and Stripe sends it again. /api/donate/webhook is the same.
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
    console.warn(`stripe webhook: refused, ${errorTag(e)}`);
    return Response.json({ error: "signature" }, { status: 400 });
  }
  const { id } = event.data.object as { id?: string };
  try {
    const ours = await billingEvent(event);
    if (ours || LOGGED.has(event.type)) console.info(`stripe webhook: ${event.type} ${id ?? "?"} (${event.id})`);
  } catch (e) {
    console.error(`stripe webhook: ${event.type} ${event.id} failed: ${errorTag(e)}`);
    return Response.json({ error: "again" }, { status: 500 });
  }
  return Response.json({ received: true });
}
