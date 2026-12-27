// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import { cookies } from "next/headers";
import { seal, unseal } from "./seal";

/**
 * A КЕП that has just been checked, kept for this browser until what it was for is done
 * (docs/REVIEW-LAWYERS.md §3). One proof must be enough: a mistyped name, a register number still
 * to be given or a store that did not answer are put right without signing again.
 *
 * A sealed, HttpOnly cookie, 30 minutes from the check, never renewed: the holder's name and
 * keyed hash (seal.ts personKey), never the ЕГН, the file or the certificate. It opens nothing by
 * itself: every use goes through the same register step as a fresh КЕП (lawyer-flow.ts finishKep).
 * Dropped when the sign-in or the request to the team is done, and on sign-out.
 */
export interface KepGrant {
  v: 1;
  /** The code of the sign-in that proved it: the same one, sent again, goes on from here. */
  nonce: string;
  name: string;
  tsp: string;
  person?: string;
}

export const GRANT_COOKIE = "kn_kep_ok";
export const GRANT_TTL = 30 * 60 * 1000;

export async function saveGrant(g: KepGrant, secret: string): Promise<void> {
  (await cookies()).set(GRANT_COOKIE, seal(g, "kep-proven", secret, GRANT_TTL), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: GRANT_TTL / 1000,
  });
}

export async function readGrant(secret: string | undefined): Promise<KepGrant | undefined> {
  const raw = (await cookies()).get(GRANT_COOKIE)?.value;
  const g = raw && secret ? unseal<KepGrant>(raw, "kep-proven", secret) : undefined;
  return g?.v === 1 ? g : undefined;
}

export async function dropGrant(): Promise<void> {
  (await cookies()).delete(GRANT_COOKIE);
}
