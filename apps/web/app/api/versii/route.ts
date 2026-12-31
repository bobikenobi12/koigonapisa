// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getAct, getIndex } from "@/lib/data";
import { secondUnder } from "@/lib/legal/second-unit";
import { isIsoDate } from "@/lib/legal/timeline";
import { compareOn } from "@/lib/provision-history";
import { LIMITS, limited } from "@/lib/rate-limit";
import { unitsUnder } from "@/lib/view";

export const dynamic = "force-dynamic";

/**
 * GET /api/versii?akt=zdvp&tekst=chl-189z&ot=2020-12-26&do=2025-05-13: a provision on two days, word by
 * word (components/provision/compare-versions.tsx). For the site's own pages only, like
 * app/api/inspect; programs read /api/v1/acts/{slug}.json.
 */
export const GET = limited(LIMITS.inspect, (req: Request) => {
  const p = new URL(req.url).searchParams;
  const [act, slug, from, to] = ["akt", "tekst", "ot", "do"].map((k) => p.get(k) ?? "") as [string, string, string, string];
  const refuse = (status: number, error: string) => Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
  if (!/^[a-z0-9-]{1,40}$/.test(act) || !slug || slug.length > 120 || !isIsoDate(from) || !isIsoDate(to)) return refuse(400, "bad request");
  const known = getAct(act);
  const units = known ? [...unitsUnder(known, slug), ...secondUnder(known, slug)] : [];
  if (!units.length) return refuse(404, "not found");
  const { asOf } = getIndex();
  const [a, b] = from <= to ? [from, to] : [to, from];
  return Response.json({ from: a, to: b, asOf, ...compareOn(units, a, b) }, { headers: { "Cache-Control": "public, max-age=300", "X-Robots-Tag": "noindex" } });
});
