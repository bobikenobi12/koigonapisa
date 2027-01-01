// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { relyingParty } from "@/lib/account-id";
import { backTo } from "@/lib/back-to";
import { askGoogle } from "@/lib/google-signin";
import { clientIp } from "@/lib/lawyer-flow";
import { createRateLimiter } from "@/lib/review";
import { readCapped } from "@/lib/safe-fetch";

export const dynamic = "force-dynamic";

const limiter = createRateLimiter({ limit: 30, windowMs: 10 * 60 * 1000 });
const answer = (data: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });

/** POST JSON `{ back? }`: where to send the browser for „Вход с Google“ (lib/google-signin.ts). Same origin only, JSON only, rate-limited per address. */
export async function POST(req: Request): Promise<Response> {
  if (req.headers.get("origin") !== relyingParty().origin) return answer({ ok: false, reason: "origin" }, 403);
  if (!(req.headers.get("content-type") ?? "").startsWith("application/json")) return answer({ ok: false, reason: "format" }, 400);
  const ip = await clientIp();
  if (!limiter.check(ip)) return answer({ ok: false, reason: "rate-limited" }, 429, { "Retry-After": String(limiter.retryAfter(ip)) });
  let back: unknown;
  try {
    const raw = req.body ? await readCapped(new Response(req.body), 1024) : undefined;
    back = (JSON.parse(Buffer.from(raw ?? []).toString("utf8")) as { back?: unknown } | null)?.back;
  } catch {
    return answer({ ok: false, reason: "format" }, 400);
  }
  const url = await askGoogle(backTo(typeof back === "string" ? back : undefined));
  return url ? answer({ ok: true, url }) : answer({ ok: false, reason: "not-configured" }, 404);
}
