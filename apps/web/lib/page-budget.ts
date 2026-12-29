// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { ALL } from "./act-part";
import { LIMITS, type Limit } from "./rate-limit";

/** The path as it is routed, however it was written. */
function plain(pathname: string): string {
  try {
    return decodeURIComponent(pathname).toLowerCase().replace(/\/+$/, "");
  } catch {
    // no page of ours has such an address
    return pathname;
  }
}

/**
 * The budget of an act's pages, counted in proxy.ts: an act's front page holds its text (also on a day,
 * or a part of it), every other page under it one provision or one change. The whole text on one page
 * (`?chast=vsichki`, lib/act-part.ts) has a much smaller one. Undefined for the rest of the site.
 */
export function pageBudget(pathname: string, params = new URLSearchParams()): Limit | undefined {
  const m = /^(?:\/(?:bg|en))?\/akt\/[^/]+(\/.*)?$/.exec(plain(pathname));
  if (!m || /\/(?:opengraph|twitter)-image/.test(m[1] ?? "")) return undefined;
  if (m[1] && !/^\/(?:den\/[^/]+(?:\/chast\/.*)?|chast\/.*|tekst)$/.test(m[1])) return LIMITS.provisionPage;
  return params.getAll("chast").includes(ALL) || m[1]?.endsWith(`/chast/${ALL}`) ? LIMITS.wholeAct : LIMITS.actPage;
}

/** Whether a page address is a check drawn on the server (`/proveri?q=…`). */
export const drawsCheck = (pathname: string, params: URLSearchParams): boolean => /^(?:\/(?:bg|en))?\/proveri$/.test(plain(pathname)) && params.getAll("q").some(Boolean);

/** The runner's or the server's own address: nothing of the internet stands behind it, so its pages are not counted. */
export const own = (address: string) => address === "unknown" || /^(?:::1$|(?:::ffff:)?(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.))/.test(address);

/** What a person sees past the budget. The wait is in whole minutes or hours. */
export function tooMany(seconds: number): string {
  const wait = seconds > 3600 ? `${Math.ceil(seconds / 3600)} ч` : `${Math.max(1, Math.ceil(seconds / 60))} мин`;
  return `<!doctype html><html lang="bg"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>Твърде много страници · koigonapisa.bg</title><body style="font:1rem/1.6 system-ui,sans-serif;max-width:36em;margin:15vh auto;padding:0 1.25rem"><h1 style="font-size:1.5rem">Твърде много страници</h1><p>От вашия адрес бяха отворени необичайно много страници. Опитайте отново след ${wait}.</p><p>Ако ви трябват повече, пишете ни: <a href="mailto:inquiry@koigonapisa.bg">inquiry@koigonapisa.bg</a>.</p></body></html>`;
}
