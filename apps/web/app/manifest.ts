// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { MetadataRoute } from "next";
import { SITE_NAME } from "@/lib/meta";

/** What a phone needs to keep the site on its home screen: the name and the icons. It still opens in the browser. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: SITE_NAME,
    short_name: SITE_NAME,
    lang: "bg",
    start_url: "/",
    display: "browser",
    background_color: "#fafaf8",
    theme_color: "#fafaf8",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
