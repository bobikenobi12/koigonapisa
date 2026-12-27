// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { after } from "next/server";
import { cancelEnabled, sendCancelLink } from "@/lib/donate-cancel";
import { validEmail } from "@/lib/donation";
import { LIMITS, limited } from "@/lib/rate-limit";
import { errorTag, stripeClient } from "@/lib/stripe-donate";
import { sameOrigin } from "@/lib/support";

export const dynamic = "force-dynamic";

const MAX_BODY = 1024;

const answer = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * POST {email} → 202 {ok: true}, the same for every well-formed address: whether it has a monthly
 * donation is never told here. The lookup and the mail happen after the answer (lib/donate-cancel.ts).
 * 404 without Stripe's secret key, mail or the secret; the card form may be off.
 */
export const POST = limited(LIMITS.donateCancel, async (req: Request) => {
  if (!cancelEnabled()) return answer({ error: "not-configured" }, 404);
  if (!sameOrigin(req)) return answer({ error: "origin" }, 403);
  const text = await req.text().catch(() => "");
  if (text.length > MAX_BODY) return answer({ error: "body" }, 413);
  let email = "";
  try {
    const b = JSON.parse(text) as { email?: unknown };
    email = typeof b?.email === "string" ? b.email.trim() : "";
  } catch {
    // stays empty: refused below
  }
  if (!validEmail(email)) return answer({ error: "email" }, 400);
  const stripe = stripeClient();
  if (!stripe) return answer({ error: "not-configured" }, 404);
  after(async () => {
    try {
      await sendCancelLink(stripe, email);
    } catch (e) {
      console.error(`donate cancel: link not sent: ${errorTag(e)}`);
    }
  });
  return answer({ ok: true }, 202);
});
