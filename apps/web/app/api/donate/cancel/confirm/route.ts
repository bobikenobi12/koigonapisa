// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { cancelByToken, cancelEnabled } from "@/lib/donate-cancel";
import { LIMITS, limited } from "@/lib/rate-limit";
import { errorTag, stripeClient } from "@/lib/stripe-donate";
import { sameOrigin } from "@/lib/support";

export const dynamic = "force-dynamic";

const MAX_BODY = 4096;

const answer = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * POST {token} (from the mailed link) → {ok: true, until?} once the named monthly donations end with the
 * paid month (`until`, its last day); 400 {error: "token"} for a link that is not ours or has expired.
 */
export const POST = limited(LIMITS.donateCancelConfirm, async (req: Request) => {
  if (!cancelEnabled()) return answer({ error: "not-configured" }, 404);
  if (!sameOrigin(req)) return answer({ error: "origin" }, 403);
  const text = await req.text().catch(() => "");
  if (text.length > MAX_BODY) return answer({ error: "body" }, 413);
  let token: unknown = null;
  try {
    token = (JSON.parse(text) as { token?: unknown })?.token ?? null;
  } catch {
    // stays null: refused as "token"
  }
  const stripe = stripeClient();
  if (!stripe) return answer({ error: "not-configured" }, 404);
  try {
    const r = await cancelByToken(stripe, token);
    return r.state === "done" ? answer({ ok: true, ...(r.until ? { until: r.until } : {}) }) : answer({ error: "token" }, 400);
  } catch (e) {
    console.error(`donate cancel: confirm failed: ${errorTag(e)}`);
    return answer({ error: "stripe" }, 502);
  }
});
