// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getAct, getFinding, getIndex, knownFrom } from "@/lib/data";
import { isIsoDate } from "@/lib/legal/timeline";
import { actMarkdown, findingMarkdown, provisionMarkdown } from "@/lib/markdown";
import type { Lang } from "@/lib/trust";

/**
 * Markdown twins. Public URLs (`/akt/zpp.md`, `/en/nahodka/{id}.md`) are rewritten here by
 * proxy.ts; see lib/md-route.ts. A provision's twin takes `?den=YYYY-MM-DD` (the text in force that
 * day), as its page does; an act's twin is always on the export's day.
 */
// Per request, cached by the CDN (proxy.ts), like the unit pages: no ISR writes.
export const dynamic = "force-dynamic";

const md = (body: string) => new Response(body, { headers: { "Content-Type": "text/markdown; charset=utf-8" } });

export async function GET(req: Request, { params }: { params: Promise<{ locale: string; path: string[] }> }) {
  const { locale, path } = await params;
  const lang: Lang = locale === "en" ? "en" : "bg";
  const index = getIndex();
  const opts = { demo: index.demo, asOf: index.asOf };
  const [kind, first, ...rest] = path;
  if (kind === "nahodka" && first && rest.length === 0) {
    const f = getFinding(first);
    if (f) return md(findingMarkdown(f, lang, { demo: index.demo }) + "\n");
  }
  if (kind === "akt" && first) {
    const act = getAct(first);
    if (act && rest.length === 0) return md(actMarkdown(act, lang, opts));
    const unit = act?.units.find((u) => u.slug === rest.join("/"));
    if (act && unit) {
      const den = new URL(req.url).searchParams.get("den");
      return md(provisionMarkdown(act, unit, lang, { ...opts, ...(isIsoDate(den) ? { day: den } : {}), knownFrom: knownFrom(first) }));
    }
  }
  return new Response("Not found\n", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
