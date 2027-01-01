// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { after } from "next/server";
import { z } from "zod";
import { relyingParty } from "@/lib/accounts";
import { askReset, askSignUp, finishReset, finishSignUp, signInWithPassword, type Result } from "@/lib/email-login";
import { clientIp } from "@/lib/lawyer-flow";
import { Busy } from "@/lib/password";
import { createRateLimiter } from "@/lib/review";
import { readCapped } from "@/lib/safe-fetch";

export const dynamic = "force-dynamic";

const MAX_BODY = 4 * 1024;
/** Per address of the network: an office may share one. Letters are counted apart (lib/email-login.ts). */
const limiter = createRateLimiter({ limit: 40, windowMs: 10 * 60 * 1000 });

const email = z.string().max(320);
const password = z.string().max(1000);
const code = z.string().max(20);
const Body = z.discriminatedUnion("step", [
  z.object({ step: z.literal("sign-in"), email, password }),
  z.object({ step: z.literal("sign-up"), email, password }),
  z.object({ step: z.literal("confirm"), code }),
  z.object({ step: z.literal("reset"), email }),
  z.object({ step: z.literal("new-password"), code, password }),
]);

const answer = (data: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
const tooMany = (seconds: number) => answer({ ok: false, reason: "rate-limited" }, 429, { "Retry-After": String(seconds) });

/**
 * POST JSON: a step of signing in with an e-mail (lib/email-login.ts). Same origin only (the Origin header
 * must be the site's), JSON only, 4 KB, rate-limited per address. Nothing that was typed is in an address, an
 * answer or a log; a letter goes out after the answer, so that its time does not tell who has a profile.
 */
export async function POST(req: Request): Promise<Response> {
  if (req.headers.get("origin") !== relyingParty().origin) return answer({ ok: false, reason: "origin" }, 403);
  if (!(req.headers.get("content-type") ?? "").startsWith("application/json")) return answer({ ok: false, reason: "format" }, 400);
  const ip = await clientIp();
  if (!limiter.check(ip)) return tooMany(limiter.retryAfter(ip));
  const raw = req.body ? await readCapped(new Response(req.body), MAX_BODY) : undefined;
  if (!raw) return answer({ ok: false, reason: "format" }, 413);
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(JSON.parse(Buffer.from(raw).toString("utf8")));
  } catch {
    return answer({ ok: false, reason: "format" }, 400);
  }
  let r: Result;
  try {
    r =
      body.step === "sign-in" ? await signInWithPassword(body.email, body.password)
      : body.step === "sign-up" ? await askSignUp(body.email, body.password, ip)
      : body.step === "confirm" ? await finishSignUp(body.code)
      : body.step === "reset" ? await askReset(body.email, ip)
      : await finishReset(body.code, body.password);
  } catch (e) {
    return e instanceof Busy ? tooMany(60) : answer({ ok: false, reason: "upstream-error" }, 502);
  }
  if (!r.ok) return r.reason === "rate-limited" ? tooMany(r.retryAfter ?? 600) : answer({ ok: false, reason: r.reason }, 400);
  if (r.mail) after(r.mail);
  return answer({ ok: true });
}
