// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { LIMITS, type Limit } from "./rate-limit";

/**
 * The budget of an act's pages, counted in proxy.ts: an act's front page holds its text (also on a day,
 * or a part of it), every other page under it one provision or one change. Undefined for the rest of the site.
 */
export function pageBudget(pathname: string): Limit | undefined {
  const m = /^(?:\/(?:bg|en))?\/akt\/[^/]+(\/.*)?$/.exec(pathname.replace(/\/+$/, ""));
  if (!m || /\/(?:opengraph|twitter)-image/.test(m[1] ?? "")) return undefined;
  return !m[1] || /^\/(?:den\/[^/]+(?:\/chast\/.*)?|chast\/.*)$/.test(m[1]) ? LIMITS.actPage : LIMITS.provisionPage;
}

/** The runner's or the server's own address: nothing of the internet stands behind it, so its pages are not counted. */
export const own = (address: string) => address === "unknown" || /^(?:::1$|(?:::ffff:)?(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.))/.test(address);

/** What a person sees past the budget. The wait is in whole minutes or hours. */
export function tooMany(seconds: number): string {
  const wait = seconds > 3600 ? `${Math.ceil(seconds / 3600)} ч` : `${Math.max(1, Math.ceil(seconds / 60))} мин`;
  return `<!doctype html><html lang="bg"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>Твърде много страници · koigonapisa.bg</title><body style="font:1rem/1.6 system-ui,sans-serif;max-width:36em;margin:15vh auto;padding:0 1.25rem"><h1 style="font-size:1.5rem">Твърде много страници</h1><p>От вашия адрес бяха отворени необичайно много страници. Опитайте отново след ${wait}.</p><p>Ако ви трябват повече, пишете ни: <a href="mailto:inquiry@koigonapisa.bg">inquiry@koigonapisa.bg</a>.</p></body></html>`;
}
