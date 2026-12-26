// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { parseDonation } from "@/lib/donation";
import { LIMITS, limited } from "@/lib/rate-limit";
import { createDonation, errorTag, stripeClient } from "@/lib/stripe-donate";
import { cardEnabled, sameOrigin } from "@/lib/support";

export const dynamic = "force-dynamic";

/** The form's few fields; anything larger is refused before it is parsed. */
const MAX_BODY = 2048;

const answer = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * POST {plan: "once"|"monthly", amount (euro), email, attempt?} → {kind, clientSecret}: a
 * PaymentIntent (once) or the first invoice of an incomplete Subscription (monthly), for the
 * browser to confirm with Stripe.js. 503 {error:"not-configured"} while the card form is off.
 */
export const POST = limited(LIMITS.donate, async (req: Request) => {
  if (!cardEnabled()) return answer({ error: "not-configured" }, 503);
  if (!sameOrigin(req)) return answer({ error: "origin" }, 403);
  const text = await req.text().catch(() => "");
  if (text.length > MAX_BODY) return answer({ error: "body" }, 413);
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // stays null: refused as "body" below
  }
  const parsed = parseDonation(json);
  if (!parsed.ok) return answer({ error: parsed.error }, 400);
  const stripe = stripeClient();
  if (!stripe) return answer({ error: "not-configured" }, 503);
  try {
    return answer(await createDonation(stripe, parsed.value));
  } catch (e) {
    console.error(`donate: ${parsed.value.plan} ${parsed.value.cents}c failed: ${errorTag(e)}`);
    return answer({ error: "stripe" }, 502);
  }
});
