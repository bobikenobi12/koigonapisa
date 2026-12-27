// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import localFont from "next/font/local";

/**
 * The faces of the site, from our own address (assets/fonts/README.md: sources, licences, names).
 * All have Bulgarian Cyrillic; its letter shapes switch on through `locl` under lang="bg". The two
 * that draw the first screen are preloaded (117 KB together); the other two load where used.
 */
const serif = localFont({
  src: "../assets/fonts/vestnik-serif.woff2",
  weight: "400 700",
  variable: "--face-serif",
  display: "swap",
  adjustFontFallback: "Times New Roman",
});

const sans = localFont({
  src: "../assets/fonts/sofia-sans.woff2",
  weight: "400 700",
  variable: "--face-sans",
  display: "swap",
  adjustFontFallback: "Arial",
});

const mono = localFont({
  src: "../assets/fonts/vestnik-mono.woff2",
  weight: "400",
  variable: "--face-mono",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
});

/** Only the letters of the partner's lockup in the footer. */
const lockup = localFont({
  src: "../assets/fonts/space-grotesk-lockup.woff2",
  weight: "600",
  variable: "--face-lockup",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
});

export const fontVariables = `${serif.variable} ${sans.variable} ${mono.variable} ${lockup.variable}`;
