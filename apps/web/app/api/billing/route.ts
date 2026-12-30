// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { createTranslator } from "next-intl";
import { z } from "zod";
import { bgDate } from "@/lib/account-view";
import { presentAccount, relyingParty } from "@/lib/accounts";
import { billingOpen, hasBilling, portalUrl, price, subscribeUrl, syncBilling } from "@/lib/billing";
import type { BillingWords } from "@/lib/billing-client";
import { entitlementOf } from "@/lib/entitlement";
import { clientIp } from "@/lib/lawyer-flow";
import { createRateLimiter } from "@/lib/review";
import { readCapped } from "@/lib/safe-fetch";
import { errorTag } from "@/lib/stripe-donate";
import bg from "@/messages/bg.json";

export const dynamic = "force-dynamic";

const Op = z.object({ op: z.enum(["subscribe", "manage", "check"]) });
const limiter = createRateLimiter({ limit: 30, windowMs: 10 * 60 * 1000 });
const t = createTranslator({ locale: "bg", messages: { billing: bg.billing }, namespace: "billing" });
const answer = (data: object, status = 200, headers: Record<string, string> = {}) => Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
const failed = (e: unknown) => {
  console.error(`billing: ${errorTag(e)}`);
  return answer({ ok: false, reason: "upstream-error" }, 502);
};

/**
 * The subscription of the signed-in account (docs/BILLING.md). GET: the words of its buttons, written
 * here so that no page holds them while billing is off. POST `{ op }`: the address of Stripe's page to
 * pay on or to manage on, or a look at what Stripe says now. Same origin only. 404 while there is nothing to show.
 */
export async function GET(): Promise<Response> {
  try {
    const a = await presentAccount();
    if (!a || !hasBilling(a)) return answer({ ok: false }, 404);
    const words: BillingWords = a.billing?.subscription
      ? { op: "manage", label: t("manage"), ...(a.billing.ends ? { ends: t("ends", { date: bgDate(a.billing.ends) }) } : {}) }
      : { op: "subscribe", label: t("subscribe", await price()) };
    return answer(words);
  } catch (e) {
    return failed(e);
  }
}

export async function POST(req: Request): Promise<Response> {
  if (req.headers.get("origin") !== relyingParty().origin) return answer({ ok: false, reason: "origin" }, 403);
  const ip = await clientIp();
  if (!limiter.check(ip)) return answer({ ok: false, reason: "rate-limited" }, 429, { "Retry-After": String(limiter.retryAfter(ip)) });
  const raw = req.body ? await readCapped(new Response(req.body), 1024) : undefined;
  let op: z.infer<typeof Op>["op"];
  try {
    op = Op.parse(JSON.parse(Buffer.from(raw ?? []).toString("utf8"))).op;
  } catch {
    return answer({ ok: false, reason: "format" }, 400);
  }
  try {
    const a = await presentAccount();
    if (!a) return answer({ ok: false, reason: "signed-out" }, 401);
    if (op === "check") {
      if (a.billing) await syncBilling(a.id);
      return answer({ ok: true });
    }
    if (op === "manage") return a.billing ? answer({ ok: true, url: await portalUrl(a.billing.customer) }) : answer({ ok: false }, 404);
    if (!billingOpen() || entitlementOf(a).access) return answer({ ok: false }, 404);
    return answer({ ok: true, url: await subscribeUrl(a) });
  } catch (e) {
    return failed(e);
  }
}
