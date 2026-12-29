// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { relyingParty } from "./account-id";

/**
 * The secret of /api/test/* (app/api/test), or undefined where that address must not exist. Staging runs
 * the image of production, so this is decided when the server runs: production is known by the host its
 * passkeys are bound to, which it cannot be without, and there no setting switches the hook on.
 */
export function testHookSecret(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const { origin, rpId } = relyingParty(env);
  if (/(^|\.)koigonapisa\.bg$/.test(new URL(origin).hostname) || /(^|\.)koigonapisa\.bg$/.test(rpId)) return undefined;
  const s = env.TEST_HOOK_SECRET;
  return s && s.length >= 32 ? s : undefined;
}
