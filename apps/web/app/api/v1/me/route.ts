// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { checkCredential } from "@/lib/credential";
import { deny, keyToken, LIMITS, limited } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** GET /api/v1/me: whose credential this is and what it may do (docs/ACCESS.md). */
export const GET = limited(LIMITS.me, async (req: Request) => {
  const c = await checkCredential(keyToken(req.headers) ?? "");
  if ("error" in c) return deny(c.error);
  return Response.json(
    {
      access: true,
      plan: c.plan,
      limits: { per_minute: c.limits?.perMinute ?? null, per_day: c.limits?.perDay ?? null },
      account: { handle: c.account?.name ?? c.account?.id ?? c.key },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
});
