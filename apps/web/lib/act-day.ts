// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { isIsoDate } from "./legal/timeline";

/**
 * An act's or a provision's page on a chosen day (`/akt/{slug}[/{unit…}]?den={day}`, or `?day=`)
 * is served by the route `/akt/{slug}/den/{day}[/{unit…}]`: a path, so Next keeps each day's page
 * in its page cache like any other page (docs/RENDERING.md „The page cache“) instead of drawing it
 * on every request. proxy.ts rewrites the public URL to it; whatever is not a calendar date
 * („2026-02-31“, „вчера“) is the one day {@link BAD_DAY}, which draws the export's day and says so:
 * one page in the cache, however many such addresses there are. The act's other pages (tekst,
 * izmenenia, the share images, Markdown twins) read the day themselves.
 */
const PAGE = /^\/akt\/([^/.]+)((?:\/[^/.]+)*)$/;
const OWN = /^\/(tekst|izmenenia|den|chast|opengraph-image|twitter-image)(\/|$)/;
const DAY_ROUTE = /^\/akt\/([^/.]+)\/den\/([^/]+)((?:\/[^/]+)*)$/;

/** The day of the day route when `?den=` is not a calendar date. */
export const BAD_DAY = "nevaliden";

/** What the day route's `{day}` asks for: a day, a day that is not one, or nothing we ever wrote. */
export function routeDay(segment: string): { day?: string; bad?: boolean } | null {
  if (segment === BAD_DAY) return { bad: true };
  return isIsoDate(segment) ? { day: segment } : null;
}

/** The internal path for an act or provision page asked for on a day, or null. */
export function actDayRewrite(pathname: string, params: URLSearchParams): string | null {
  const m = PAGE.exec(pathname);
  if (!m || OWN.test(m[2]!)) return null;
  const day = params.get("den") || params.get("day");
  return day ? `/akt/${m[1]}/den/${isIsoDate(day) ? day : BAD_DAY}${m[2]}` : null;
}

/** The public URL for the internal day route asked for directly, or null. */
export function actDayRedirect(pathname: string): string | null {
  const m = DAY_ROUTE.exec(pathname);
  return m ? `/akt/${m[1]}${m[3]}?den=${m[2]}` : null;
}
