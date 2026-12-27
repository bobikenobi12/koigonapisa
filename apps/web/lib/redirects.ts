// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Pages removed or merged in the overhaul (#146, docs/DESIGN.md „Redirects“). Each old URL goes
 * permanently (308) to the page that now answers the same question; the chosen day (`?den=`, or
 * the English `?day=`) comes along.
 */

const SLUG = /^[a-z0-9][a-z0-9-]*$/;
const UNIT = /^[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9.-]*)+$/;

/**
 * Pages merged into another (docs/DESIGN.md „Redirects“): in the site redo, then in the 26.12
 * navigation cut (fewer pages to travel). The profile is a dialog in the top bar now: its old
 * URLs land on the home page with `#profil`, which opens it (lib/account-view.ts).
 */
export const MERGED: Record<string, string> = {
  "/prinos": "/za-proekta#zadachi",
  "/vklyuchete-se": "/za-proekta#zadachi",
  "/za-ai": "/danni#ai",
  "/profil": "/#profil",
  "/vhod": "/#profil",
  "/forum/novi": "/forum?podredba=novi",
};

/**
 * `/pregled`, the open review form (27.12): `?target=` a problem → its question for lawyers, a
 * provision or an act → its own page; `?akt=` → that act's problems on /za-yuristi; else the list.
 */
function oldReview(search: URLSearchParams): string {
  const target = (search.get("target") ?? "").trim().replace(/^\/+|\/+$/g, "");
  if (target.includes("/") && UNIT.test(target)) return `/akt/${target}`;
  if (target.includes("--") && SLUG.test(target)) return `/za-yuristi/proverka/${target}`;
  if (SLUG.test(target)) return `/akt/${target}`;
  const act = search.get("akt") ?? "";
  return SLUG.test(act) ? `/za-yuristi?akt=${act}` : "/za-yuristi";
}

/**
 * `/labirint?from=…` → the act (`zzd`), the provision (`zzd/chl-45`) or the finding
 * (`zzd-chl-45--r1`) it started from; anything else → /aktove. Null for other paths.
 */
export function removedPageRedirect(pathname: string, search: URLSearchParams): string | null {
  const path = pathname.replace(/\/+$/, "");
  if (path === "/pregled") return oldReview(search);
  const merged = MERGED[path];
  if (merged) return merged;
  if (pathname !== "/labirint" && pathname !== "/labirint/") return null;
  const from = (search.get("from") ?? "").trim().replace(/^\/+|\/+$/g, "");
  const target =
    from.includes("/") && UNIT.test(from) ? `/akt/${from}`
    : from.includes("--") && SLUG.test(from) ? `/nahodka/${from}`
    : SLUG.test(from) ? `/akt/${from}`
    : "/aktove";
  const den = search.get("den") ?? search.get("day");
  return den && /^\d{4}-\d{2}-\d{2}$/.test(den) && target !== "/aktove" ? `${target}?den=${den}` : target;
}

/**
 * One canonical form for data URLs (docs/SEO.md): slugs and problem ids are lowercase ASCII, so
 * `/akt/ZZD/Chl-45` goes (308) to `/akt/zzd/chl-45` instead of a 404. Null when already canonical.
 */
export function lowercaseRedirect(pathname: string): string | null {
  if (!/^\/(akt|nahodka)\//.test(pathname)) return null;
  // percent-escapes (`%D0%B0`) keep their case: they are not part of a slug
  const lower = pathname.replace(/%[0-9A-Fa-f]{2}|[A-Z]+/g, (m) => (m.startsWith("%") ? m : m.toLowerCase()));
  return lower === pathname ? null : lower;
}
