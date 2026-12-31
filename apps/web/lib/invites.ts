// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import { createHash } from "node:crypto";
import { accountKey } from "./account-id";
import type { Account } from "./accounts";
import { plainCode } from "./codes";
import { accountsById } from "./entitlement";
import { accessBy, DEFAULT_PLAN } from "./plans";
import { store, update } from "./store";

/**
 * Invite codes (scripts/invite.mjs; docs/ACCESS.md): sixteen letters, 80 random bits, each good for one
 * account. The store has only their SHA-256.
 */
export const INVITES_FILE = "invites/codes.json";
export const INVITE_LENGTH = 16;

export interface Invite {
  hash: string;
  /** Whom it is for, in the owner's words. */
  label: string;
  created: string;
  /** `once`: the account notes its codes itself (accounts.ts `codes`), so an unfinished use can be told from a finished one. */
  used?: { account: string; at: string; once?: true };
  revoked?: string;
}
export interface InvitesFile {
  v: 1;
  codes: Record<string, Invite>;
}

/** Gives the account access for a code. Asked again after a lost answer it finishes what was begun. */
export async function redeemInvite(account: Account, typed: string): Promise<"ok" | "bad-code"> {
  if (accessBy(account)) return "ok";
  // what a maintainer took away only a maintainer gives back; the code stays unused
  if (account.access?.blocked) return "bad-code";
  const code = plainCode(typed, INVITE_LENGTH);
  const s = store();
  if (!code || !s) return "bad-code";
  const hash = createHash("sha256").update(code).digest("hex");
  const at = new Date().toISOString();
  let id: string | undefined;
  await update<InvitesFile>(
    s,
    INVITES_FILE,
    (cur) => {
      const hit = Object.entries(cur?.codes ?? {}).find(([, c]) => c.hash === hash);
      id = hit && !hit[1].revoked && (!hit[1].used || (hit[1].used.once && hit[1].used.account === account.id)) ? hit[0] : undefined;
      if (!id || hit![1].used) return undefined;
      return { ...cur!, codes: { ...cur!.codes, [id]: { ...hit![1], used: { account: account.id, at, once: true } } } };
    },
    "invite: used",
  );
  if (!id) return "bad-code";
  let given = false;
  await update<Account>(
    s,
    accountKey(account.id),
    (cur) => {
      given = Boolean(accessBy(cur));
      // this code has given what it gives: whatever came after, the same code does not bring it again
      if (!cur || cur.access?.blocked || cur.codes?.includes(id!)) return undefined;
      const codes = [...(cur.codes ?? []), id!];
      if (given) return { ...cur, codes };
      given = true;
      return { ...cur, codes, access: { on: true, plan: DEFAULT_PLAN, granted_at: at, source: id! } };
    },
    "access: by invite",
  );
  accountsById.forget(account.id);
  return given ? "ok" : "bad-code";
}
