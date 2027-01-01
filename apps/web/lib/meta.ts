// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import bg from "../messages/bg.json";

/** The site's name, as in the bar: titles, og:site_name, JSON-LD, share cards. */
export const SITE_NAME = bg.meta.title;
/** Its address, for where a question mark would read as one: citations, the second name in JSON-LD. */
export const SITE_HOST = "koigonapisa.bg";

/**
 * The share image Next serves for a route segment that has an opengraph-image file. Next names it
 * with the internal locale segment (`/bg/akt/zzd/opengraph-image`), which proxy.ts serves as it is
 * (lib/locale-image.ts). `""` is the site's card (app/[locale]/opengraph-image.tsx).
 */
export function cardImage(segment: "" | `/${string}` = ""): { og: string; twitter: string } {
  return { og: `/bg${segment}/opengraph-image`, twitter: `/bg${segment}/twitter-image` };
}

const CARD = { width: 1200, height: 630 };

/**
 * A page's own title, description and URL for search engines and share cards (docs/SEO.md,
 * docs/DESIGN.md „Shareability“): og: and twitter: carry the page's, never the site's, with
 * og:locale bg_BG. Setting `openGraph` drops the parent's image, so every page names one: the
 * route's own card when its segment has an opengraph-image file (that file wins over this), else
 * `image` (an act's sub-pages pass the act's card), else the site's card.
 *
 * No hreflang: the site is Bulgarian only (#100) and /en/* redirects (lib/single-locale.ts).
 */
export function pageMeta({
  title,
  description,
  path,
  type = "website",
  alternates,
  image = cardImage(),
  imageAlt = SITE_NAME,
}: {
  title: string;
  description: string;
  path: string;
  type?: "website" | "article";
  alternates?: NonNullable<Metadata["alternates"]>["types"];
  image?: { og: string; twitter: string };
  imageAlt?: string;
}): Metadata {
  const full = `${title} · ${SITE_NAME}`;
  return {
    title,
    description,
    alternates: { canonical: path, ...(alternates ? { types: alternates } : {}) },
    openGraph: { title: full, description, url: path, type, siteName: SITE_NAME, locale: "bg_BG", images: [{ url: image.og, ...CARD, alt: imageAlt }] },
    twitter: { card: "summary_large_image", title: full, description, images: [{ url: image.twitter, ...CARD, alt: imageAlt }] },
  };
}

/** The static pages whose title and description live in messages/bg.json `seo`, apart from the page copy. */
export const STATIC_SEO = {
  metodologia: "/metodologia",
  rechnik: "/rechnik",
  danni: "/danni",
  pokritie: "/pokritie",
  problemi: "/problemi",
  komisii: "/komisii",
  proveri: "/proveri",
  proveriNp: "/proveri/np",
  dobavki: "/dobavki",
  zaProekta: "/za-proekta",
  zaYuristi: "/za-yuristi",
  podkrepa: "/podkrepa",
  usloviya: "/usloviya",
  poveritelnost: "/poveritelnost",
} as const;

/**
 * A static page's metadata from the `seo` messages, so a redesign or a copy cut of the page body
 * leaves search titles and descriptions alone. Bulgarian only (#100), so read from bg.json directly. `path` overrides the canonical (list pages keep
 * their canonical filters, lib/list-query.ts).
 */
export function staticPageMeta(key: keyof typeof STATIC_SEO, path: string = STATIC_SEO[key]): Metadata {
  return pageMeta({ title: bg.seo[key].title, description: bg.seo[key].description, path });
}
