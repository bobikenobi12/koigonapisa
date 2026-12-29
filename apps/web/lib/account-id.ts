// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { SITE_URL } from "./format";

/** The few facts about accounts that lib/accounts.ts shares with what runs in proxy.ts, apart from its imports. */
export const isAccountId = (s: unknown): s is string => typeof s === "string" && /^U-[0-9a-f]{10}$/.test(s);
export const accountKey = (id: string) => `accounts/${id}.json`;

/** The origin and RP ID passkeys are bound to (WEBAUTHN_ORIGIN, WEBAUTHN_RP_ID; else the site's). */
export function relyingParty(env: NodeJS.ProcessEnv = process.env): { origin: string; rpId: string } {
  const origin = new URL(env.WEBAUTHN_ORIGIN || SITE_URL).origin;
  return { origin, rpId: env.WEBAUTHN_RP_ID || new URL(origin).hostname };
}
