// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { relyingParty } from "@/lib/account-id";
import { signInHref } from "@/lib/back-to";
import { backFromGoogle, type GoogleEnd } from "@/lib/google-signin";
import { clientIp } from "@/lib/lawyer-flow";
import { createRateLimiter } from "@/lib/review";

export const dynamic = "force-dynamic";

const limiter = createRateLimiter({ limit: 30, windowMs: 10 * 60 * 1000 });

/** GET: Google sends the browser back here (lib/google-signin.ts). On to where the person was going, or to /vlizane with what went wrong. */
export async function GET(req: Request): Promise<Response> {
  let end: GoogleEnd = { ok: false, reason: "failed" };
  if (limiter.check(await clientIp())) {
    try {
      end = await backFromGoogle(new URL(req.url).searchParams);
    } catch (e) {
      console.error(JSON.stringify({ event: "google-failed", at: new Date().toISOString(), error: (e as Error).name }));
    }
  }
  const to = new URL(end.ok ? (end.back ?? "/vlizane") : signInHref("in", end.back), relyingParty().origin);
  if (!end.ok) to.searchParams.set("google", end.reason);
  return new Response(null, { status: 303, headers: { Location: to.href, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
