// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { accountSession, current, currentAccount, deleteAccount, endSession, relyingParty, removePasskey, setDisplayName } from "@/lib/accounts";
import { AccountOp } from "@/lib/account-ops";
import { accountView } from "@/lib/account-view";
import { DisplayName, forumOn } from "@/lib/forum";
import { clientIp } from "@/lib/lawyer-flow";
import { createRateLimiter } from "@/lib/review";
import { readCapped } from "@/lib/safe-fetch";
import { store } from "@/lib/store";
import { watchAccess } from "@/lib/watch-access";

export const dynamic = "force-dynamic";

const MAX_BODY = 4 * 1024;
const limiter = createRateLimiter({ limit: 60, windowMs: 10 * 60 * 1000 });

const answer = (data: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });

const signedOutView = () => accountView(undefined, undefined, { configured: Boolean(store()), forum: forumOn() });

async function view() {
  const session = await accountSession();
  const account = await currentAccount();
  // the account was deleted (on another device, or by a request whose reply was lost)
  if (session?.a && store() && !account) {
    await endSession();
    return signedOutView();
  }
  const follows = Boolean(session && account && current(session, account) && (await watchAccess(account.id).catch(() => undefined))?.access);
  return accountView(session, account, { configured: Boolean(store()), forum: forumOn(), follows });
}

/**
 * The profile dialog in the top bar (components/account/account-menu.tsx), so pages stay
 * cacheable: no page reads the session cookie for it.
 *
 * GET: who is signed in (lib/account-view.ts). POST JSON `{ op }` (lib/account-ops.ts): sign
 * out, delete the account (with `confirm: true`), set or clear the forum name, remove a passkey.
 * Same origin only, JSON only, 4 KB, rate-limited per address; answers with the new view. `ok: true`
 * only when it was done. When the store does not answer, GET is 503: the dialog then says it could
 * not check, never „signed out“.
 */
export async function GET(): Promise<Response> {
  try {
    return answer(await view());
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
  let op: AccountOp;
  try {
    op = AccountOp.parse(JSON.parse(Buffer.from(raw).toString("utf8")));
  } catch {
    return answer({ ok: false, reason: "format" }, 400);
  }
  try {
    if (op.op === "sign-out") {
      await endSession();
      return answer({ ok: true, view: signedOutView() });
    }
    if (op.op === "delete") {
      if (!(await deleteAccount())) return answer({ ok: false, reason: "signed-out" }, 401);
      return answer({ ok: true, view: signedOutView() });
    }
    if (op.op === "drop-passkey") {
      const r = await removePasskey(op.id, op.confirm);
      if (!r.ok && r.reason === "signed-out") return answer(r, 401);
      if (!r.ok) return answer({ ...r, view: await view() }, r.reason === "unknown" ? 404 : 409);
    } else {
      const parsed = op.name.trim() ? DisplayName.safeParse(op.name) : undefined;
      if (parsed && !parsed.success) return answer({ ok: false, reason: "name", view: await view() }, 400);
      if (!(await setDisplayName(parsed?.data))) return answer({ ok: false, reason: "signed-out" }, 401);
    }
  } catch {
    return answer({ ok: false, reason: "upstream-error" }, 502);
  }
  // done; if only the new view can't be read, the dialog asks for it
  return answer({ ok: true, view: await view().catch(() => undefined) });
}
