// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { accountKey } from "@/lib/account-id";
import type { Account } from "@/lib/accounts";
import { KEYS_FILE, type KeysFile } from "@/lib/api-keys";
import { ALPHABET, inFours } from "@/lib/codes";
import { approveDevice, readUserCode, revokeDevice } from "@/lib/devices";
import { accountsById } from "@/lib/entitlement";
import { INVITE_LENGTH, INVITES_FILE, type InvitesFile } from "@/lib/invites";
import { DEFAULT_PLAN } from "@/lib/plans";
import { lastLetter } from "@/lib/lawyer-transport";
import { setReviewAccount } from "@/lib/review-account";
import { lawyerSecret, same } from "@/lib/seal";
import { store, update } from "@/lib/store";
import { testHookSecret } from "@/lib/test-hook";

export const dynamic = "force-dynamic";

const ACCOUNTS = { "test-with-access": "U-7e57000001", "test-no-access": "U-7e57000000" } as const;
const Body = z.object({ user_code: z.string().max(60).optional(), account: z.enum(["test-with-access", "test-no-access"]).default("test-with-access"), access: z.boolean().optional(), email: z.string().max(320).optional(), password: z.string().max(1000).optional() });

const gone = () => Response.json({ error: "Not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
const answer = (data: object, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Staging and the runner only (lib/test-hook.ts; docs/ACCESS.md „Testing on staging“): what a person does
 * with a passkey, for programs that cannot. 404 on production, whatever is sent.
 * `approve` confirms a code, `revoke` ends the account's links, `access` gives or takes access, `invite`
 * makes a code for /dostup, `key` an API key bound to the account. `letter` is the last letter „sent“ to an
 * address (LAWYER_DRY_RUN), `review` makes the stores' review account (scripts/email-account.mjs).
 */
export async function POST(req: Request, { params }: { params: Promise<{ op: string }> }): Promise<Response> {
  const secret = testHookSecret();
  if (!secret || !same(req.headers.get("x-test-secret") ?? "", secret)) return gone();
  const s = store();
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!s || !parsed.success) return answer({ error: "invalid_request" }, 400);
  const { user_code, account, access, email = "", password = "" } = parsed.data;
  const id = ACCOUNTS[account];
  const on = access ?? account === "test-with-access";
  const today = new Date().toISOString().slice(0, 10);
  const { op } = await params;
  // the account as its name says, however the last test left it
  const settle = async () => {
    await update<Account>(
      s,
      accountKey(id),
      (cur) => (cur && Boolean(cur.access?.on) === on ? undefined : { ...(cur ?? { v: 1, id, created: today, passkeys: [] }), access: { on, plan: DEFAULT_PLAN, granted_at: new Date().toISOString(), source: "test" } }),
      "test: account",
    );
    accountsById.forget(id);
  };
  switch (op) {
    case "approve": {
      const asked = readUserCode(user_code ?? "");
      if (!asked) return answer({ error: "expired" }, 410);
      await settle();
      await approveDevice(asked.code, id);
      return answer({ ok: true, client: asked.client });
    }
    case "revoke":
      return answer({ ok: true, revoked: await revokeDevice(id, "all") });
    case "access":
      await settle();
      return answer({ ok: true, access: on });
    case "invite": {
      const code = Array.from(randomBytes(INVITE_LENGTH), (b) => ALPHABET[b % 32]).join("");
      const invite = { hash: createHash("sha256").update(code).digest("hex"), label: "test", created: today };
      await update<InvitesFile>(s, INVITES_FILE, (cur) => ({ v: 1, codes: { ...cur?.codes, [randomBytes(4).toString("hex")]: invite } }), "test: invite");
      return answer({ ok: true, code: inFours(code) });
    }
    case "key": {
      await settle();
      const kid = randomBytes(5).toString("hex");
      const key = `kn_${kid}_${randomBytes(32).toString("base64url")}`;
      await update<KeysFile>(s, KEYS_FILE, (cur) => ({ v: 1, keys: { ...cur?.keys, [kid]: { hash: createHash("sha256").update(key).digest("hex"), label: "test", created: today, account: id } } }), "test: key");
      return answer({ ok: true, key });
    }
    case "letter": {
      const mail = lastLetter(email);
      return mail ? answer({ ok: true, subject: mail.subject, text: mail.text }) : gone();
    }
    case "review": {
      const key = lawyerSecret();
      if (!key) return answer({ error: "not_configured" }, 503);
      try {
        const made = await setReviewAccount(
          { read: async (key) => (await s.get(key)) ?? {}, write: (key, data, sha, message) => s.put(key, data, sha, message) },
          email,
          password,
          key,
        );
        accountsById.forget(made);
        return answer({ ok: true, account: made });
      } catch {
        return answer({ error: "invalid_request" }, 400);
      }
    }
    default:
      return gone();
  }
}
