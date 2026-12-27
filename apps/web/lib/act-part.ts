// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Pages of a long page, each cached as a path of its own (docs/RENDERING.md „The page cache“): the
 * public address keeps its query, proxy.ts rewrites it.
 *
 * | Public | Internal |
 * |---|---|
 * | `/akt/{act}[?den=…]&chast=3` (a part of the text; `vsichki` is all of it) | `/akt/{act}[/den/…]/chast/3` |
 * | `/akt/{act}/izmenenia/{issue}?str=2` | `/akt/{act}/izmenenia/{issue}/str/2` |
 *
 * The first page has no number. What is not a number is left out: the page opens at its beginning.
 */
const PART = /^(\/akt\/[^/.]+(?:\/den\/[^/]+)?)\/chast\/([^/]+)$/;
const PAGE = /^(\/akt\/[^/.]+\/izmenenia\/[^/]+)\/str\/([^/]+)$/;

/** The whole text on one page, for printing. */
export const ALL = "vsichki";

/** A page number from the address: 2 and up, or undefined. */
export function pageParam(v: string | null | undefined): number | undefined {
  return v && /^\d{1,3}$/.test(v) && Number(v) > 1 ? Number(v) : undefined;
}

/** The part of the text an address asks for. */
export function partParam(v: string | null | undefined): number | typeof ALL | undefined {
  return v === ALL ? ALL : pageParam(v);
}

/** `day`: the internal path when the address also asks for a day (lib/act-day.ts). */
export function actPartRewrite(pathname: string, params: URLSearchParams, day: string | null): string | null {
  if (/^\/akt\/[^/.]+$/.test(pathname)) {
    const part = partParam(params.get("chast"));
    return part ? `${day ?? pathname}/chast/${part}` : null;
  }
  if (/^\/akt\/[^/.]+\/izmenenia\/\d[^/.]*$/.test(pathname)) {
    const page = pageParam(params.get("str"));
    return page ? `${pathname}/str/${page}` : null;
  }
  return null;
}

/** The public address of an internal path asked for directly, or null. */
export function actPartRedirect(pathname: string): string | null {
  const page = PAGE.exec(pathname);
  if (page) return pageParam(page[2]) ? `${page[1]}?str=${page[2]}` : page[1]!;
  const m = PART.exec(pathname);
  if (!m) return null;
  const [, act, day] = /^(\/akt\/[^/]+)(?:\/den\/([^/]+))?$/.exec(m[1]!)!;
  const q = [...(day ? [`den=${day}`] : []), ...(partParam(m[2]) ? [`chast=${m[2]}`] : [])].join("&");
  return `${act}${q ? `?${q}` : ""}`;
}

/** `/akt/{act}/tekst`, the page the act's text had of its own until it became a part of the act's page. */
export function readerRedirect(pathname: string, params: URLSearchParams): string | null {
  const m = /^(\/akt\/[^/.]+)\/tekst\/?$/.exec(pathname);
  if (!m) return null;
  const den = params.get("den") || params.get("day");
  const part = partParam(params.get("chast"));
  // No #tekst here: it would take the place of the „#chl-45“ the old address may carry.
  const q = new URLSearchParams([...(den ? [["den", den]] : []), ...(part ? [["chast", String(part)]] : [])]).toString();
  return `${m[1]}${q ? `?${q}` : ""}`;
}
