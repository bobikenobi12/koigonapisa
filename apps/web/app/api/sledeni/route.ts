// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { relyingParty } from "@/lib/accounts";
import { clientIp } from "@/lib/lawyer-flow";
import { createRateLimiter } from "@/lib/review";
import { readCapped } from "@/lib/safe-fetch";
import { WatchOp } from "@/lib/watch-ops";
import { follow, followedNow, unfollow, watcher } from "@/lib/watches";

export const dynamic = "force-dynamic";

const MAX_BODY = 1024;
const limiter = createRateLimiter({ limit: 120, windowMs: 10 * 60 * 1000 });

const answer = (data: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
const refused = (reason: "signed-out" | "no-access") => answer({ ok: false, reason }, reason === "signed-out" ? 401 : 403);

/**
 * What the signed-in account follows, for „Следете“ on the pages of acts and provisions, which stay
 * cacheable. GET: the followed places. POST JSON `{ op, act, slug }` (lib/watch-ops.ts): follow or stop.
 * Same origin only, 1 KB, rate-limited per address; `ok: true` only when it was done.
 */
export async function GET(): Promise<Response> {
  try {
    const who = await watcher();
    return who.ok ? answer({ ok: true, items: await followedNow(who.id) }) : refused(who.reason);
  } catch {
    return answer({ ok: false, reason: "upstream-error" }, 503);
  }
}

export async function POST(req: Request): Promise<Response> {
  if (req.headers.get("origin") !== relyingParty().origin) return answer({ ok: false, reason: "origin" }, 403);
  if (!(req.headers.get("content-type") ?? "").startsWith("application/json")) return answer({ ok: false, reason: "format" }, 400);
  const ip = await clientIp();
  if (!limiter.check(ip)) return answer({ ok: false, reason: "rate-limited" }, 429, { "Retry-After": String(limiter.retryAfter(ip)) });
  const raw = req.body ? await readCapped(new Response(req.body), MAX_BODY) : undefined;
  if (!raw) return answer({ ok: false, reason: "format" }, 413);
  let op: WatchOp;
  try {
    op = WatchOp.parse(JSON.parse(Buffer.from(raw).toString("utf8")));
  } catch {
    return answer({ ok: false, reason: "format" }, 400);
  }
  try {
    const who = await watcher();
    if (!who.ok) return refused(who.reason);
    if (op.op === "unfollow") {
      await unfollow(who.id, op.act, op.slug);
      return answer({ ok: true });
    }
    const r = await follow(who, op.act, op.slug);
    return r.ok ? answer(r) : answer(r, r.reason === "limit" ? 409 : 404);
  } catch {
    return answer({ ok: false, reason: "upstream-error" }, 502);
  }
}
