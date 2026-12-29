// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { actDayRedirect, actDayRewrite } from "./lib/act-day";
import { actPartRedirect, actPartRewrite, readerRedirect } from "./lib/act-part";
import { BROWSER_CACHE, CDN_CACHE, cdnCacheable } from "./lib/cdn-cache";
import { isLocaleImage } from "./lib/locale-image";
import { trainingCrawler, X_ROBOTS_NO_TRAINING } from "./lib/crawlers";
import { bulkMarkdown, FILE_CACHE, fileBudget } from "./lib/file-budget";
import { own, pageBudget, tooMany } from "./lib/page-budget";
import { englishRedirect } from "./lib/single-locale";
import { lowercaseRedirect, removedPageRedirect } from "./lib/redirects";
import { markdownRewrite } from "./lib/md-route";
import { isoDays } from "./lib/ui/day-text";
import { noindex, ROBOTS_DISALLOW_ALL, X_ROBOTS_NOINDEX } from "./lib/noindex";
import { clientKey, LIMITS, spend } from "./lib/rate-limit";
import { routing } from "./i18n/routing";

const intl = createMiddleware(routing);

/**
 * 1. Markdown twins: `/akt/zpp.md`, `/en/nahodka/{id}.md` … are rewritten to the `/md/{locale}/…`
 *    route handler (a `.md` suffix would otherwise be swallowed by the `[slug]` page segment).
 * 2. An act on a chosen day (`/akt/{slug}?den=…`) is rewritten to its day route (lib/act-day.ts),
 *    so Next caches each day's page; so is a part of its text or of an issue's changes (lib/act-part.ts).
 * 3. Everything else that is a page goes through next-intl (bg unprefixed, en under /en).
 * 5. The API's prebuilt files are counted here (lib/file-budget.ts); the rest of /api is not touched.
 * 6. Crawlers that collect pages for training are refused (lib/crawlers.ts), the Markdown of whole acts
 *    needs a key, and the acts' pages have a budget per address (lib/page-budget.ts).
 */
export default async function proxy(request: NextRequest) {
  // Staging (SITE_NOINDEX=1, lib/noindex.ts): disallow every crawler and mark every page noindex.
  const hidden = noindex();
  if (hidden && request.nextUrl.pathname === "/robots.txt") {
    return new NextResponse(ROBOTS_DISALLOW_ALL, { headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": X_ROBOTS_NOINDEX } });
  }
  const api = request.nextUrl.pathname.startsWith("/api/");
  const res = api ? await apiFile(request) : ((await refusal(request)) ?? route(request));
  if (hidden) res.headers.set("X-Robots-Tag", X_ROBOTS_NOINDEX);
  else if (!api) res.headers.append("X-Robots-Tag", X_ROBOTS_NO_TRAINING);
  // 4. Pages that only change with a deploy may be kept by a CDN and revalidated by the browser.
  if (res.status === 200 && cdnCacheable(request.nextUrl.pathname) && !bulkMarkdown(request.nextUrl.pathname)) {
    res.headers.set("CDN-Cache-Control", CDN_CACHE);
    res.headers.set("Cache-Control", BROWSER_CACHE);
  }
  return res;
}

/** The answer to someone who may not have this page (now), or undefined. */
async function refusal(request: NextRequest): Promise<NextResponse | undefined> {
  const { pathname } = request.nextUrl;
  const agent = request.headers.get("user-agent");
  if (pathname !== "/robots.txt" && trainingCrawler(agent)) {
    return new NextResponse("Not for training or bulk collection: see /robots.txt. Write to inquiry@koigonapisa.bg.\n", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  }
  if (bulkMarkdown(pathname)) {
    const no = (await spend(LIMITS.markdown, request)).refusal;
    return no && new NextResponse(no.body, no);
  }
  const limit = pageBudget(pathname);
  if (!limit || own(clientKey(request))) return undefined;
  const no = (await spend(limit, request)).refusal;
  if (!no) return undefined;
  if (no.status !== 429) return new NextResponse(no.body, no);
  const { verifiedSearchBot } = await import("./lib/search-bots");
  if (await verifiedSearchBot(agent, clientKey(request))) return undefined;
  const wait = no.headers.get("Retry-After") ?? "60";
  return new NextResponse(tooMany(Number(wait)), { status: 429, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Retry-After": wait } });
}

/** A prebuilt file of the API: within its budget it goes on as it is. HEAD and a preflight give away nothing and are free. */
async function apiFile(request: NextRequest): Promise<NextResponse> {
  // A preflight (a page of another origin asks whether it may send a key): Next answers 405 for a prebuilt
  // file. What is allowed is in the headers of next.config.ts.
  if (request.method === "OPTIONS") return new NextResponse(null, { status: 204 });
  const limit = fileBudget(request.nextUrl.pathname);
  if (!limit || request.method === "HEAD") return NextResponse.next();
  const { headers, refusal } = await spend(limit, request);
  if (refusal) return new NextResponse(refusal.body, refusal);
  return NextResponse.next({ headers: { ...headers, "Cache-Control": FILE_CACHE } });
}

function route(request: NextRequest): NextResponse {
  const bg = englishRedirect(request.nextUrl.pathname);
  if (bg !== null) {
    const url = request.nextUrl.clone();
    url.pathname = bg;
    return NextResponse.redirect(url, 308);
  }
  const lower = lowercaseRedirect(request.nextUrl.pathname);
  if (lower !== null) {
    const url = request.nextUrl.clone();
    url.pathname = lower;
    return NextResponse.redirect(url, 308);
  }
  // a day written as „12.05.2020“ (a date field without JavaScript) has one address: ГГГГ-ММ-ДД
  const days = isoDays(request.nextUrl.searchParams);
  if (days !== null) {
    const url = request.nextUrl.clone();
    url.search = days.toString();
    return NextResponse.redirect(url, 308);
  }
  const moved = removedPageRedirect(request.nextUrl.pathname, request.nextUrl.searchParams);
  if (moved !== null) return NextResponse.redirect(new URL(moved, request.nextUrl), 308);
  const text = readerRedirect(request.nextUrl.pathname, request.nextUrl.searchParams);
  if (text !== null) return NextResponse.redirect(new URL(text, request.nextUrl), 308);
  const internal = actPartRedirect(request.nextUrl.pathname) ?? actDayRedirect(request.nextUrl.pathname);
  if (internal !== null) return NextResponse.redirect(new URL(internal, request.nextUrl), 308);
  const dayRoute = actDayRewrite(request.nextUrl.pathname, request.nextUrl.searchParams);
  const cached = actPartRewrite(request.nextUrl.pathname, request.nextUrl.searchParams, dayRoute) ?? dayRoute;
  if (cached) {
    const url = request.nextUrl.clone();
    url.pathname = `/${routing.defaultLocale}${cached}`;
    url.searchParams.delete("den");
    url.searchParams.delete("day");
    url.searchParams.delete("chast");
    url.searchParams.delete("str");
    return NextResponse.rewrite(url);
  }
  const target = markdownRewrite(request.nextUrl.pathname);
  if (target) {
    const url = request.nextUrl.clone();
    url.pathname = target;
    return NextResponse.rewrite(url);
  }
  if (isPassThrough(request.nextUrl.pathname)) return NextResponse.next();
  // Next emits og:image/twitter:image URLs with the internal locale segment (`/bg/nahodka/…/
  // opengraph-image`); serve them as they are instead of redirecting crawlers to the unprefixed path.
  if (isLocaleImage(request.nextUrl.pathname)) return NextResponse.next();
  return intl(request);
}

/** Non-page paths that reach the proxy: internal handlers, metadata files, any file with an extension. */
function isPassThrough(pathname: string): boolean {
  if (/^\/(md|llms)(\/|\.|-|$)/.test(pathname)) return true;
  return /\.[a-z0-9]+$/i.test(pathname.split("/").pop() ?? "");
}

export const config = {
  // Everything but API/MCP handlers and Next internals, and the public API for its files' budgets;
  // the function sorts out the rest.
  matcher: ["/((?!api|mcp|_next).*)", "/api/v1/:path*"],
};
