// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { actSlugs, getAct } from "@/lib/data";
import { asExported } from "@/lib/legal/second-unit";

// Known files are prebuilt; any other name reaches the handler, which answers a JSON 404
// (with `false`, Next would answer its HTML error page).
export const dynamicParams = true;

export function generateStaticParams() {
  return actSlugs().map((slug) => ({ file: `${slug}.json` }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const act = file.endsWith(".json") ? getAct(file.slice(0, -5)) : undefined;
  return act ? Response.json(asExported(act)) : Response.json({ error: "Unknown act. See /api/v1/acts." }, { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
}
