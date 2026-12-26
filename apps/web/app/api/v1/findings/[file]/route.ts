// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getAllFindings, getFinding, getIndex } from "@/lib/data";
import { findingUrl } from "@/lib/markdown";
import { trustSentence } from "@/lib/trust";

// Known files are prebuilt; any other name reaches the handler, which answers a JSON 404
// (with `false`, Next would answer its HTML error page).
export const dynamicParams = true;

export function generateStaticParams() {
  return getAllFindings().map((f) => ({ file: `${f.id}.json` }));
}

/** The finding as in the export, plus the trust boundary and permalink so the caveat travels with it. */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const f = file.endsWith(".json") ? getFinding(file.slice(0, -5)) : undefined;
  if (!f) return Response.json({ error: "Unknown finding. See /api/v1/index.json." }, { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
  return Response.json({
    finding: f,
    demo: getIndex().demo,
    trustBoundary: { bg: trustSentence(f, "bg"), en: trustSentence(f, "en") },
    permalink: findingUrl("bg", f.id),
  });
}
