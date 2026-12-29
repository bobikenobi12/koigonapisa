// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { fromThisSite, givePass } from "@/lib/page-pass";
import { LIMITS, limited } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** GET /api/proveri: the pass with which the /proveri pages make their free checks (lib/page-pass.ts). */
export const GET = limited(LIMITS.pagePass, (req: Request) =>
  fromThisSite(req.headers) ? Response.json({ pass: givePass() }, { headers: { "Cache-Control": "no-store" } }) : Response.json({ error: "Only for the pages of this site." }, { status: 403, headers: { "Cache-Control": "no-store" } }),
);
