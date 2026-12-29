// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { NextResponse, type NextRequest } from "next/server";
import { readsBulk } from "./bulk-access";
import { trainingCrawler } from "./crawlers";
import { bulk } from "./file-budget";
import { own, pageBudget, tooMany } from "./page-budget";
import { clientKey, deny, spend } from "./rate-limit";

/**
 * What proxy.ts asks before anything else: the answer to someone who may not have this address (now),
 * or undefined. Crawlers that collect for training (lib/crawlers.ts), the data in bulk
 * (lib/bulk-access.ts), and an address that opens far more pages of acts than a person (lib/page-budget.ts).
 */
export async function guard(request: NextRequest): Promise<NextResponse | undefined> {
  const { pathname } = request.nextUrl;
  const agent = request.headers.get("user-agent");
  if (request.method === "OPTIONS") return undefined;
  if (pathname !== "/robots.txt" && trainingCrawler(agent)) return new NextResponse("See /robots.txt\n", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  if (bulk(pathname)) {
    const may = await readsBulk(request);
    if (may === true) return undefined;
    if (may && pathname.startsWith("/api/")) {
      const no = deny(may.error);
      return new NextResponse(no.body, no);
    }
    return NextResponse.json({ error: "Not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const limit = pageBudget(pathname, request.nextUrl.searchParams);
  if (!limit || own(clientKey(request))) return undefined;
  const { refusal } = await spend(limit, request);
  if (!refusal) return undefined;
  const { verifiedSearchBot } = await import("./search-bots");
  if (await verifiedSearchBot(agent, clientKey(request))) return undefined;
  if (refusal.status !== 429) return new NextResponse(refusal.body, refusal);
  const wait = refusal.headers.get("Retry-After") ?? "60";
  return new NextResponse(tooMany(Number(wait)), { status: 429, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Retry-After": wait } });
}
