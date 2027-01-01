// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { randomBytes } from "node:crypto";
import { emailKey, hashPassword, loginKey, plainEmail, weakPassword, type Login } from "./password.ts";

/**
 * The one account the stores' reviewers sign in with (docs/ACCOUNTS.md „The stores' review account“). Made by
 * hand, by scripts/email-account.mjs on production and by the test hook on staging: both through this. Imports
 * with their `.ts` extension, as password.ts.
 */
interface ReviewStore {
  read(key: string): Promise<{ data?: unknown; sha?: string }>;
  write(key: string, data: object, sha: string | undefined, message: string): Promise<unknown>;
}

/** Makes it, or gives it a new password and ends all that the old one opened: sessions, passkeys, linked applications. Returns the account's id. */
export async function setReviewAccount(store: ReviewStore, typed: string, password: string, secret: string): Promise<string> {
  const email = plainEmail(typed);
  if (!email) throw new Error("the address is not one");
  const weak = weakPassword(password, email);
  if (weak) throw new Error(`the password is too ${weak}`);
  const key = emailKey(email, secret);
  const now = new Date().toISOString();
  const login = await store.read(loginKey(key));
  const id = (login.data as Login | undefined)?.account ?? `U-${randomBytes(5).toString("hex")}`;
  const account = await store.read(`accounts/${id}.json`);
  const before = account.data as { review?: true; gen?: number; devices?: { revoked?: string }[] } | undefined;
  // an address a person uses is not taken over
  if (login.data && !before?.review) throw new Error("this address has a profile of its own");
  await store.write(
    `accounts/${id}.json`,
    { ...(before ?? { v: 1, id, created: now.slice(0, 10), passkeys: [], login: key, review: true }), passkeys: [], devices: (before?.devices ?? []).map((d) => ({ ...d, revoked: d.revoked ?? now.slice(0, 10) })), gen: (before?.gen ?? -1) + 1, access: { on: true, plan: "invite", granted_at: now, source: "review" } },
    account.sha,
    "account: for the stores' review",
  );
  await store.write(loginKey(key), { v: 1, account: id, password: await hashPassword(password, secret), changed: now.slice(0, 10) } satisfies Login, login.sha, "login: for the stores' review");
  return id;
}
