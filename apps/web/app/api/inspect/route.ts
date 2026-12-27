// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import { getIndex } from "@/lib/data";
import { inspectCitation, inspectCiting, type InspectWords } from "@/lib/inspect";
import { isIsoDate } from "@/lib/legal/timeline";
import { LIMITS, limited } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * GET /api/inspect?akt=zdvp&ref=<reference id>&den=2015-01-01: what the panel shows when a citation
 * in a text is pressed (components/ui/inspector.tsx, lib/inspect.ts). `ref=<act>/<reference id>` turns
 * it round: the text of that act the citation stands in. For the site's own pages only: not in the public API, no CORS,
 * its shape may change with any deploy (programs read /api/v1).
 */
export const GET = limited(LIMITS.inspect, async (req: Request) => {
  const p = new URL(req.url).searchParams;
  const { asOf } = getIndex();
  const asked = p.get("ref") ?? "";
  const cut = asked.indexOf("/");
  const act = cut > 0 ? asked.slice(0, cut) : (p.get("akt") ?? "");
  const ref = asked.slice(cut + 1);
  const den = p.get("den");
  if (!/^[a-z0-9-]{1,40}$/.test(act) || !ref || ref.length > 200 || (den && (!isIsoDate(den) || den > asOf))) {
    return Response.json({ error: "bad request" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  const t = (await getTranslations({ locale: "bg", namespace: "provision.inspect" })) as unknown as InspectWords;
  const item = (cut > 0 ? inspectCiting : inspectCitation)(act, ref, den || asOf, t);
  if (!item) return Response.json({ error: "not found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return Response.json(item, { headers: { "Cache-Control": "public, max-age=300", "X-Robots-Tag": "noindex" } });
});
